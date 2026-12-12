"""Business brain version history: every change is kept so the owner can compare, restore and keep the best one."""
import copy
import logging
from datetime import datetime, timedelta, timezone
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from sales_leadership import access

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/workspaces/{ws_id}/brain/versions", tags=["Brain versions"])
SOURCES = {"start": "Starting point", "edit": "Your edit", "website": "Re-trained from website", "conversation": "Brain conversation",
           "manager": "AI Manager update", "restore": "Restored", "pipeline": "Pipeline update", "suggestion": "Accepted suggestion"}
KEEP = 50        # versions returned to the screen
MIN_CALLS = 30   # calls a version needs before its results are compared
JUDGES = {"won": "won_rate", "qualified": "qualified_rate"}
TRIALS = (7, 15, 30)


def content(brain):
    """The knowledge the owner sees and edits; crawl details and working context are left out."""
    return {key: value for key, value in (brain or {}).items() if not key.startswith("_") and key != "sales_context"}


async def record(db, ws_id, brain, source, author="", previous=None, note="", meta=None):
    """Save the brain as a new version when it differs from the last one. Never blocks the save that called it."""
    try:
        ws_id, new = str(ws_id), content(brain)
        latest = await db.brain_versions.find_one({"workspace_id": ws_id}, sort=[("number", -1)])
        now = datetime.now(timezone.utc)
        number = (latest or {}).get("number", 0)
        if not latest and content(previous):
            number = 1
            await db.brain_versions.insert_one({"workspace_id": ws_id, "number": 1, "brain": content(previous), "source": "start",
                                                "author": "", "note": "", "created_at": now})
            if content(previous) == new: return 1
        elif latest and latest.get("brain") == new:
            return number
        elif not new:
            return number
        await db.brain_versions.insert_one({"workspace_id": ws_id, "number": number + 1, "brain": new, "source": source,
                                            "author": author or "", "note": note, "created_at": now, **({"meta": meta} if meta else {})})
        return number + 1
    except Exception:
        logger.exception("brain version was not recorded")
        return None


def aware(value):
    return value.replace(tzinfo=timezone.utc) if value and value.tzinfo is None else value


def out(doc, result=None):
    created = aware(doc.get("created_at"))
    return {"id": str(doc["_id"]), "number": doc["number"], "source": doc.get("source", "edit"),
            "source_label": SOURCES.get(doc.get("source"), "Update"), "author": doc.get("author", ""), "note": doc.get("note", ""),
            "created_at": created.isoformat() if created else None, "brain": doc.get("brain") or {}, "meta": doc.get("meta") or {}, "results": result}


# ---------------- results of each version ----------------
def windows(rows, now):
    """Each version is "live" from the moment it was saved until the next one replaced it."""
    ordered = sorted((row for row in rows if row.get("created_at")), key=lambda row: row["number"])
    return [(row, aware(row["created_at"]), aware(ordered[index + 1]["created_at"]) if index + 1 < len(ordered) else now) for index, row in enumerate(ordered)]


def score(rows, leads, now):
    """Qualified rate and proposal → won rate of the leads that arrived while each version was live."""
    from crm_performance import PerformanceTotals, rate
    from plivo_calls import parse_iso_datetime
    spans = windows(rows, now)
    totals = {str(row["_id"]): PerformanceTotals() for row, _, _ in spans}
    for lead in leads:
        created = parse_iso_datetime(lead.get("created_at"))
        span = next(((row, start, end) for row, start, end in spans if created and start <= created < end), None)
        if not span: continue
        try: totals[str(span[0]["_id"])].add(lead, span[1], span[2])
        except Exception: logger.exception("a lead could not be counted in brain version results")
    results = {}
    for row, start, end in spans:
        figures = totals[str(row["_id"])].output()
        sales, won = figures["sales"], figures["sales"]["converted"]
        results[str(row["_id"])] = {"leads": sales["total_leads"], "calls": figures["calling"]["calls_attempted"],
                                    "qualified_rate": rate(figures["qualification"]["qualified"], sales["total_leads"]),
                                    "won_rate": rate(won, won + sales["proposal"]), "days": max(0, (end - start).days)}
    return results


async def results(db, ws_id, rows, now=None):
    """One read of the workspace's leads, bucketed by the version that was live when each lead arrived."""
    now = now or datetime.now(timezone.utc)
    spans = windows(rows, now)
    if not spans: return {}
    try:
        from crm_performance import performance_pipeline
        leads = [lead async for lead in db.crm_leads.aggregate(performance_pipeline(str(ws_id), spans[0][1], now))]
        return score(rows, leads, now)
    except Exception:
        logger.exception("brain version results could not be counted workspace=%s", ws_id)
        return {}


def best_settings(ws):
    saved = ws.get("brain_best") or {}
    return {"trial_days": saved.get("trial_days") if saved.get("trial_days") in TRIALS else 15,
            "judge": saved.get("judge") if saved.get("judge") in JUDGES else "won",
            "mode": "auto" if saved.get("mode") == "auto" else "suggest", "wait_until": saved.get("wait_until")}


def best_version(rows, figures, judge):
    """The version with the best result among those with enough calls. None until two versions can be compared."""
    key = JUDGES[judge]
    eligible = [row for row in rows if (figures.get(str(row["_id"])) or {}).get("calls", 0) >= MIN_CALLS and figures[str(row["_id"])].get(key) is not None]
    if len(eligible) < 2: return None
    return max(eligible, key=lambda row: (figures[str(row["_id"])][key], row["number"]))


def suggestion(rows, figures, current_settings, now):
    """Going back is suggested only when the live version has enough calls and still does worse than the best one."""
    if not rows: return None
    current = max(rows, key=lambda row: row["number"])
    best = best_version(rows, figures, current_settings["judge"])
    key = JUDGES[current_settings["judge"]]
    mine, theirs = figures.get(str(current["_id"])) or {}, figures.get(str(best["_id"])) if best else None
    if not best or best["_id"] == current["_id"] or mine.get("calls", 0) < MIN_CALLS or mine.get(key) is None or mine[key] >= theirs[key]: return None
    wait = current_settings.get("wait_until")
    try:
        if wait and aware(datetime.fromisoformat(wait)) > now: return None
    except ValueError: pass
    days = max(0, (now - aware(current["created_at"])).days)
    return {"best_id": str(best["_id"]), "best_number": best["number"], "current_number": current["number"], "days": days,
            "best": {"qualified_rate": theirs.get("qualified_rate"), "won_rate": theirs.get("won_rate")},
            "current": {"qualified_rate": mine.get("qualified_rate"), "won_rate": mine.get("won_rate")},
            "wait_days": max(1, current_settings["trial_days"] - days) if days < current_settings["trial_days"] else 7,
            "trial_over": days >= current_settings["trial_days"]}


@router.get("")
async def list_versions(ws_id: str, request: Request):
    db, ws = await access(request, ws_id)
    rows = await db.brain_versions.find({"workspace_id": str(ws["_id"])}).sort("number", -1).to_list(KEEP)
    total = await db.brain_versions.count_documents({"workspace_id": str(ws["_id"])})
    now = datetime.now(timezone.utc)
    figures = await results(db, ws["_id"], rows, now) if getattr(db, "crm_leads", None) is not None else {}
    settings = best_settings(ws)
    best = best_version(rows, figures, settings["judge"])
    return {"versions": [out(row, figures.get(str(row["_id"]))) for row in rows], "total": total, "current": content(ws.get("brain")),
            "keep_best": {**settings, "min_calls": MIN_CALLS, "best_id": str(best["_id"]) if best else None,
                          "suggestion": suggestion(rows, figures, settings, now), "can_edit": ws.get("access_role") in (None, "owner")}}


class KeepBest(BaseModel):
    trial_days: int = Field(default=15)
    judge: str = Field(default="won", pattern="^(won|qualified)$")
    mode: str = Field(default="suggest", pattern="^(suggest|auto)$")


def require_owner(ws, action="change this"):
    if ws.get("access_role") not in (None, "owner"): raise HTTPException(403, f"Only the workspace owner can {action}")


@router.put("/keep-best")
async def save_keep_best(ws_id: str, request: Request, body: KeepBest):
    db, ws = await access(request, ws_id)
    require_owner(ws, "change how versions are kept")
    if body.trial_days not in TRIALS: raise HTTPException(422, "Choose a trial period of 7, 15 or 30 days")
    await db.workspaces.update_one({"_id": ws["_id"]}, {"$set": {"brain_best.trial_days": body.trial_days, "brain_best.judge": body.judge, "brain_best.mode": body.mode}})
    return {"ok": True, **body.model_dump()}


class Wait(BaseModel):
    days: int = Field(default=7, ge=1, le=60)


@router.post("/keep-best/wait")
async def wait_longer(ws_id: str, request: Request, body: Wait):
    db, ws = await access(request, ws_id)
    require_owner(ws, "postpone this")
    until = (datetime.now(timezone.utc) + timedelta(days=body.days)).isoformat()
    await db.workspaces.update_one({"_id": ws["_id"]}, {"$set": {"brain_best.wait_until": until}})
    return {"ok": True, "wait_until": until}


def with_objections(target, current):
    """An older brain plus the objections learned since, matched by ICP name."""
    result = copy.deepcopy(target or {})
    theirs = {str(icp.get("name") or "").strip().casefold(): icp for icp in ((current or {}).get("audience") or {}).get("icps") or [] if isinstance(icp, dict)}
    for icp in (result.get("audience") or {}).get("icps") or []:
        if not isinstance(icp, dict): continue
        newer = theirs.get(str(icp.get("name") or "").strip().casefold())
        if not newer: continue
        mine = [value for value in (icp.get("objections") or []) if str(value).strip()]
        known = {str(value).strip().casefold() for value in mine}
        extra = [value for value in (newer.get("objections") or []) if str(value).strip() and str(value).strip().casefold() not in known]
        if mine or extra: icp["objections"] = mine + extra
    return result


async def restore(db, ws, version, keep_objections=False):
    current = ws.get("brain") or {}
    chosen = with_objections(version.get("brain"), current) if keep_objections else (version.get("brain") or {})
    brain = {**{key: value for key, value in current.items() if key.startswith("_") or key == "sales_context"}, **chosen}
    await db.workspaces.update_one({"_id": ws["_id"]}, {"$set": {"brain": brain, "brain_status": "ready"}})
    return await record(db, ws["_id"], brain, "restore", previous=current, note=f"v{version['number']}")


class Restore(BaseModel):
    keep_objections: bool = False


@router.post("/{version_id}/restore")
async def restore_version(ws_id: str, version_id: str, request: Request, body: Restore | None = None):
    db, ws = await access(request, ws_id)
    require_owner(ws, "restore the brain")
    if ws.get("brain_status") == "building": raise HTTPException(409, "Website training is running. Wait for it to finish, then restore.")
    try: version = await db.brain_versions.find_one({"_id": ObjectId(version_id), "workspace_id": str(ws["_id"])})
    except Exception: version = None
    if not version: raise HTTPException(404, "Version not found")
    number = await restore(db, ws, version, bool(body and body.keep_objections))
    return {"ok": True, "number": number, "restored": version["number"]}


async def switch_tick(db, now=None, scope=None, limit=2):
    """Once a day, for workspaces whose owner chose "switch automatically": go back to the best version after the trial period."""
    now = now or datetime.now(timezone.utc)
    today = now.date().isoformat()
    due = await db.workspaces.find({**(scope or {}), "brain_best.mode": "auto", "brain_best.checked_day": {"$ne": today}}).to_list(limit)
    switched = 0
    for ws in due:
        claimed = await db.workspaces.update_one({"_id": ws["_id"], "brain_best.checked_day": {"$ne": today}}, {"$set": {"brain_best.checked_day": today}})
        if not claimed.matched_count or ws.get("brain_status") == "building": continue
        try:
            rows = await db.brain_versions.find({"workspace_id": str(ws["_id"])}).sort("number", -1).to_list(KEEP)
            settings = best_settings(ws)
            idea = suggestion(rows, await results(db, ws["_id"], rows, now), settings, now)
            if not idea or not idea["trial_over"]: continue
            best = next(row for row in rows if str(row["_id"]) == idea["best_id"])
            number = await restore(db, ws, best, keep_objections=True)
            from notifications_store import add_notification; await add_notification(db, {"workspace_id": str(ws["_id"]), "kind": "info", "title": f"Business brain went back to v{best['number']}",
                "body": f"v{idea['current_number']} did worse than v{best['number']} after {idea['days']} days, so the best version is live again with the newer objections kept"
                        f"{f' (saved as v{number})' if number else ''}. You can undo this in version history.", "read": False, "created_at": now.isoformat()})
            switched += 1
        except Exception:
            logger.exception("automatic brain version switch failed workspace=%s", ws["_id"])
    return switched
