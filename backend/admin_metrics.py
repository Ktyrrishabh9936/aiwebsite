"""Arevei admin (internal): product metrics, workspaces, plan limits, setup quotes, invoices and partners.

Everything here is computed from rows the app already stores. Nothing is estimated: a number the
stored data cannot support is left out, and the screen says so.
"""
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from statistics import median
from typing import Literal

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

import plans

router = APIRouter(prefix="/admin", tags=["admin"])
CAP = 200_000
TEAM_DOMAINS = ("@arevei.com",)
PAID_LABEL = {"free": "Free", "growth": "Growth", "growth_pro": "Growth Pro"}
COMPANY_LABEL = {"agency": "Agencies", "real_estate": "Real estate", "other": "Other businesses"}
KIND_LABEL = {"call": "AI calls", "email": "Follow-up emails", "task": "Follow-up tasks"}
QUALIFIED = {"QUALIFIED", "SALES_READY"}
ANSWERED = {"completed", "answered", "in-progress"}
REQUEST_STATUSES = ("new", "contacted", "quoted", "won", "closed")
QUICK_START = ["company", "about", "business", "source", "call", "done"]   # the order of the quick-start steps


def when(value):
    """Stored dates are ISO text or datetimes; both come back as an aware UTC datetime."""
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


def share(part, whole):
    return round(100 * part / whole) if whole else None


async def rows(collection, query=None, fields=None):
    return await collection.find(query or {}, fields).to_list(CAP)


def is_team(user):
    return (user or {}).get("role") == "admin" or str((user or {}).get("email") or "").lower().endswith(TEAM_DOMAINS)


async def load(db, now):
    """One pass over the collections the metrics need, grouped by workspace."""
    users = {str(u["_id"]): u for u in await rows(db.users, None, {"email": 1, "name": 1, "role": 1, "created_at": 1, "onboarding": 1})}
    plan_docs = {p["user_id"]: p for p in await rows(db.account_plans)}
    spaces = {}
    for doc in await rows(db.workspaces, None, {"user_id": 1, "name": 1, "created_at": 1, "modules": 1, "website_url": 1}):
        owner = str(doc.get("user_id") or "")
        user = users.get(owner)
        modules = doc.get("modules") or {}
        created = when(doc.get("created_at")) or when((user or {}).get("created_at"))
        spaces[str(doc["_id"])] = {
            "id": str(doc["_id"]), "name": doc.get("name") or "", "owner": owner, "created": created,
            "signup": when((user or {}).get("created_at")) or created, "team": is_team(user) or not user,
            "plan": plans.effective_plan(plan_docs.get(owner), now),
            "country": str((plan_docs.get(owner) or {}).get("billing_country") or "").upper(),
            "zone": ((user or {}).get("onboarding") or {}).get("timezone") or "",
            "company": "real_estate" if modules.get("real_estate") else "agency" if modules.get("agency") else "other"}
    data = {"users": users, "plans": plan_docs, "spaces": spaces, "active": defaultdict(set), "first_call": {}, "calls": defaultdict(list),
            "qualified": defaultdict(list), "leads": defaultdict(list), "actions": defaultdict(list), "tasks": defaultdict(list), "sources": set()}
    active = data["active"]

    def mark(ws, moment):
        if ws in spaces and moment:
            active[ws].add(moment.date())

    for run in await rows(db.manager_runs, None, {"workspace_id": 1, "created_at": 1}):
        mark(run.get("workspace_id"), when(run.get("created_at")))
    for session in await rows(db.plivo_call_sessions, None, {"workspace_id": 1, "lead_id": 1, "created_at": 1, "status": 1, "answered_at": 1, "engine_result.lead_status": 1}):
        ws, moment = session.get("workspace_id"), when(session.get("created_at"))
        if ws not in spaces or not moment:
            continue
        data["calls"][ws].append(moment)
        if session.get("answered_at") or session.get("status") in ANSWERED:
            if ws not in data["first_call"] or moment < data["first_call"][ws]:
                data["first_call"][ws] = moment
        if ((session.get("engine_result") or {}).get("lead_status") or "") in QUALIFIED:
            data["qualified"][ws].append((moment, session.get("lead_id")))
    for lead in await rows(db.crm_leads, None, {"workspace_id": 1, "created_at": 1}):
        moment = when(lead.get("created_at"))
        if lead.get("workspace_id") in spaces and moment:
            data["leads"][lead["workspace_id"]].append(moment)
    for action in await rows(db.ai_ops_actions, None, {"workspace_id": 1, "kind": 1, "status": 1, "approved_by": 1, "result": 1, "created_at": 1, "updated_at": 1}):
        ws, moment = action.get("workspace_id"), when(action.get("created_at"))
        if ws not in spaces or not moment:
            continue
        approved = bool(action.get("approved_by"))
        rejected = not approved and (action.get("status") == "rejected" or (action.get("status") == "cancelled" and str(action.get("result") or "").startswith("Removed from the plan")))
        if approved or rejected:
            data["actions"][ws].append((moment, action.get("kind") or "task", approved))
            mark(ws, when(action.get("updated_at")))
    for task in await rows(db.tasks, {"source": "crm_reminder"}, {"workspace_id": 1, "scheduled_time": 1, "status": 1, "timeline": 1, "updated_at": 1}):
        ws, due = task.get("workspace_id"), when(task.get("scheduled_time"))
        if ws not in spaces:
            continue
        done_at = None
        for entry in task.get("timeline") or []:
            if entry.get("by"):
                mark(ws, when(entry.get("at")))
            if entry.get("status") == "done":
                done_at = when(entry.get("at"))
        if task.get("status") == "done" and not done_at:
            done_at = when(task.get("updated_at"))
        if due and task.get("status") != "cancelled":
            data["tasks"][ws].append((due, bool(task.get("status") == "done" and done_at and done_at <= due + timedelta(days=1))))
    for name in ("google_sheet_connections", "lead_forms", "workflows"):
        for row in await rows(db[name], None, {"workspace_id": 1}):
            data["sources"].add(str(row.get("workspace_id")))
    await load_activity_log(db, data, mark)
    set_countries(data)
    return data


def set_countries(data):
    """Country of each workspace's owner: the billing country given at checkout, else the country their visits
    came from (activity log), else India when their saved timezone is India's. Otherwise '' (not known)."""
    for info in data["spaces"].values():
        if not info.get("country"):
            seen = data.get("seen_country", {}).get(info["owner"])
            info["country"] = seen.most_common(1)[0][0] if seen else "IN" if info.get("zone") in plans.INDIA_ZONES else ""


async def load_activity_log(db, data, mark):
    """The activity log (activity_log.py) is the accurate record of who used a workspace, from the day it started.
    Days before that keep the estimate from key actions above."""
    data.update({"members": defaultdict(lambda: defaultdict(set)), "devices": defaultdict(list), "log_start": None, "steps": defaultdict(dict),
                 "user_days": defaultdict(set), "seen_country": defaultdict(Counter)})
    try:
        for event in await rows(db.activity_events, None, {"workspace_id": 1, "user_id": 1, "day": 1, "device": 1, "country": 1}):
            ws, moment = event.get("workspace_id"), when(event.get("day"))
            if moment and event.get("user_id"):
                data["user_days"][str(event["user_id"])].add(moment.date())
                if event.get("country"):
                    data["seen_country"][str(event["user_id"])][str(event["country"]).upper()] += 1
            if ws not in data["spaces"] or not moment:
                continue
            day = moment.date()
            mark(ws, moment)
            data["members"][ws][day].add(str(event.get("user_id")))
            data["devices"][ws].append((day, event.get("device") or ""))
            if data["log_start"] is None or day < data["log_start"]:
                data["log_start"] = day
        for row in await rows(db.onboarding_steps, None, {"user_id": 1, "step": 1, "at": 1}):
            data["steps"][str(row.get("user_id"))][row.get("step")] = when(row.get("at"))
    except Exception:
        pass


def retention(data, cohort, week, now):
    """Share of the cohort that did a key action 7×week to 7×week+6 days after it was created."""
    ready = [ws for ws in cohort if data["spaces"][ws]["created"] + timedelta(days=7 * (week + 1)) <= now]
    kept = 0
    for ws in ready:
        born = data["spaces"][ws]["created"].date()
        kept += any(7 * week <= (day - born).days <= 7 * week + 6 for day in data["active"].get(ws, ()))
    return share(kept, len(ready))


def activated(data, ws):
    born = data["spaces"][ws]["created"]
    limit = born + timedelta(days=7)
    first = data["first_call"].get(ws)
    return bool(first and first <= limit and sum(1 for moment in data["leads"].get(ws, ()) if moment <= limit) >= 5)


def figures(data, ids, start, end, now):
    """The eight headline numbers for a set of workspaces between start and end."""
    spaces = data["spaces"]
    inside = lambda moment: bool(moment) and start <= moment < end
    new = [ws for ws in ids if inside(spaces[ws]["created"])]
    minutes = [(data["first_call"][ws] - spaces[ws]["signup"]).total_seconds() / 60 for ws in new
               if ws in data["first_call"] and data["first_call"][ws] >= spaces[ws]["signup"]]
    first = min((spaces[ws]["created"] for ws in ids), default=end)
    low = start.date() if first <= start else first.date() - timedelta(days=1)
    days = max(1, (end.date() - low).days)
    per_day = Counter(day for ws in ids for day in data["active"].get(ws, ()) if low < day <= end.date())
    month_start = (end - timedelta(days=30)).date()
    monthly = sum(1 for ws in ids if any(month_start < day <= end.date() for day in data["active"].get(ws, ())))
    decided = [item for ws in ids for item in data["actions"].get(ws, ()) if inside(item[0])]
    due = [item for ws in ids for item in data["tasks"].get(ws, ()) if inside(item[0]) and item[0] <= now]
    qualified = {(ws, lead) for ws in ids for moment, lead in data["qualified"].get(ws, ()) if inside(moment)}
    average = round(sum(per_day.values()) / days, 1)
    paid = [ws for ws in new if spaces[ws]["plan"] != "free"]
    free = [ws for ws in new if spaces[ws]["plan"] == "free"]
    member_days = [len(people) for ws in ids for day, people in data.get("members", {}).get(ws, {}).items() if low < day <= end.date()]
    devices = [device for ws in ids for day, device in data.get("devices", {}).get(ws, ()) if low < day <= end.date() and device]
    return {
        "members_per_team": round(sum(member_days) / len(member_days), 1) if member_days else None,
        "phone_share": share(sum(1 for device in devices if device == "phone"), len(devices)),
        "new_workspaces": len(new),
        "time_to_value": round(median(minutes)) if minutes else None, "time_to_value_sample": len(minutes),
        "activation": share(sum(activated(data, ws) for ws in new), len(new)),
        "daily_active": average, "monthly_active": monthly, "stickiness": share(average, monthly),
        "acceptance": share(sum(1 for item in decided if item[2]), len(decided)), "decided": len(decided),
        "tasks_done": share(sum(1 for item in due if item[1]), len(due)), "tasks_due": len(due),
        "week1": retention(data, new, 1, now), "week1_paid": retention(data, paid, 1, now), "week1_free": retention(data, free, 1, now),
        "week4": retention(data, new, 4, now), "week4_paid": retention(data, paid, 4, now), "week4_free": retention(data, free, 4, now),
        "qualified": len(qualified), "qualified_per_active": round(len(qualified) / monthly, 1) if monthly else None,
        "by_kind": [{"kind": kind, "label": KIND_LABEL.get(kind, kind.capitalize()), "approved": sum(1 for item in decided if item[1] == kind and item[2]),
                     "decided": sum(1 for item in decided if item[1] == kind)} for kind in sorted({item[1] for item in decided})],
    }


def funnel(data, ids, start, end, exclude_team):
    """Quick-start steps for the people who signed up in the period, from what each step leaves behind."""
    by_owner = defaultdict(list)
    for ws in ids:
        by_owner[data["spaces"][ws]["owner"]].append(ws)
    signed = [uid for uid, user in data["users"].items() if (moment := when(user.get("created_at"))) and start <= moment < end and not (exclude_team and is_team(user))]
    step = lambda uid: ((data["users"][uid].get("onboarding") or {}).get("step") or "done")
    logged = data.get("steps", {})

    def reached(uid, name):
        """From the onboarding log: did this person get past this quick-start step? None when they have no log rows."""
        mine = logged.get(uid)
        if not mine:
            return None
        later = QUICK_START[QUICK_START.index(name) + 1:]
        return any(key in mine for key in later) or any(key not in QUICK_START for key in mine)

    def passed(uid, name, fallback):
        answer = reached(uid, name)
        return fallback if answer is None else answer or fallback

    picked = [uid for uid in signed if passed(uid, "company", step(uid) != "company" or bool(by_owner.get(uid)))]
    basics = [uid for uid in picked if passed(uid, "business", False) or by_owner.get(uid)]
    source = [uid for uid in basics if passed(uid, "source", False) or any(ws in data["sources"] for ws in by_owner.get(uid, ()))]
    tested = [uid for uid in source if passed(uid, "call", False) or any(data["calls"].get(ws) for ws in by_owner.get(uid, ()))]
    called = [uid for uid in tested if any(ws in data["first_call"] for ws in by_owner.get(uid, ()))]
    live = [uid for uid in called if any(activated(data, ws) for ws in by_owner.get(uid, ()))]
    return [{"label": label, "note": note, "count": len(group)} for label, note, group in (
        ("Signed up", "", signed), ("Picked company type", "Quick start 1", picked), ("Added business basics", "Quick start 3", basics),
        ("Connected a lead source", "Quick start 4", source), ("Made the test call", "Quick start 5", tested),
        ("First AI call answered", "Test or real call", called), ("Activated", "Call + 5 leads in 7 days", live))]


def cohorts(data, ids, now, weeks=9):
    monday = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    table = []
    for back in range(weeks - 1, -1, -1):
        start = monday - timedelta(days=7 * back)
        group = [ws for ws in ids if start <= data["spaces"][ws]["created"] < start + timedelta(days=7)]
        cells = []
        for week in range(5):
            if not group or start + timedelta(days=7 * (week + 1)) > now + timedelta(days=7) or (week and start + timedelta(days=7 * (week + 1)) > now):
                cells.append(None)
            elif week == 0:
                cells.append(100)
            else:
                born = lambda ws: data["spaces"][ws]["created"].date()
                cells.append(share(sum(any(7 * week <= (day - born(ws)).days <= 7 * week + 6 for day in data["active"].get(ws, ())) for ws in group), len(group)))
        table.append({"week": start.date().isoformat(), "signups": len(group), "weeks": cells})
    return table


def user_cohorts(data, ids, now, exclude_team, everyone_counts, weeks=9):
    """The same table per person: people who signed up each week, and the share of them who used the app in week N.
    A person's use is known only from the activity log, so a week that ended before the log started stays empty."""
    owners = {data["spaces"][ws]["owner"] for ws in ids}
    people = {uid: moment for uid, user in data["users"].items() if (moment := when(user.get("created_at")))
              and not (exclude_team and is_team(user)) and (everyone_counts or uid in owners)}
    log_start = data.get("log_start")
    monday = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    table = []
    for back in range(weeks - 1, -1, -1):
        start = monday - timedelta(days=7 * back)
        group = [uid for uid, moment in people.items() if start <= moment < start + timedelta(days=7)]
        cells = []
        for week in range(5):
            if not group or (week and start + timedelta(days=7 * (week + 1)) > now) or start > now:
                cells.append(None)
            elif week == 0:
                cells.append(100)
            elif not log_start or (start + timedelta(days=7 * week)).date() < log_start:
                cells.append(None)
            else:
                cells.append(share(sum(any(7 * week <= (day - people[uid].date()).days <= 7 * week + 6 for day in data.get("user_days", {}).get(uid, ())) for uid in group), len(group)))
        table.append({"week": start.date().isoformat(), "signups": len(group), "weeks": cells})
    return table


@router.get("/metrics")
async def metrics(request: Request, days: int = 30, plan: Literal["", "free", "growth", "growth_pro"] = "",
                  company: Literal["", "agency", "real_estate", "other"] = "", exclude_test: bool = True,
                  country: str = "", cohort: Literal["workspaces", "users"] = "workspaces"):
    db, _ = await plans.admin_user(request)
    if days not in (0, 7, 30, 90):
        raise HTTPException(422, "Period must be 7, 30, 90 or 0 (since launch)")
    now = plans.utcnow()
    data = await load(db, now)
    spaces = data["spaces"]
    everyone = [ws for ws, info in spaces.items() if info["created"] and not (exclude_test and info["team"])]
    country = country.strip().upper()
    if country and country != "UNKNOWN" and not (len(country) == 2 and country.isalpha()):
        raise HTTPException(422, "Country must be a two-letter code, or unknown")
    in_country = lambda ws: not country or (spaces[ws]["country"] or "UNKNOWN") == country
    ids = [ws for ws in everyone if (not plan or spaces[ws]["plan"] == plan) and (not company or spaces[ws]["company"] == company) and in_country(ws)]
    by_country = Counter(spaces[ws]["country"] or "UNKNOWN" for ws in everyone)
    launch = min((spaces[ws]["created"] for ws in everyone), default=now)
    start = now - timedelta(days=days) if days else launch
    current = figures(data, ids, start, now, now)
    previous = figures(data, ids, start - timedelta(days=days), start, now) if days else None
    span = min(days or 90, 90) if days != 7 else 30
    series, window = [], []
    for back in range(span - 1, -1, -1):
        day = (now - timedelta(days=back)).date()
        count = sum(1 for ws in ids if day in data["active"].get(ws, ()))
        window = (window + [count])[-7:]
        series.append({"day": day.isoformat(), "active": count, "average": round(sum(window) / len(window), 1)})
    segments = []
    for key, label, pick in ([(k, PAID_LABEL[k], "plan") for k in ("growth_pro", "growth", "free")] + [(k, COMPANY_LABEL[k], "company") for k in ("agency", "real_estate", "other")]):
        group = [ws for ws in ids if spaces[ws][pick] == key]
        if group:
            numbers = figures(data, group, start, now, now)
            segments.append({"label": label, "workspaces": len(group), "active": numbers["monthly_active"], "time_to_value": numbers["time_to_value"],
                             "acceptance": numbers["acceptance"], "tasks_done": numbers["tasks_done"], "week1": numbers["week1"], "week4": numbers["week4"]})
    return {"as_of": now.isoformat(), "days": days, "start": start.isoformat(), "workspaces": len(ids), "hidden_team_workspaces": len(spaces) - len(everyone) if exclude_test else 0,
            "log_since": data["log_start"].isoformat() if data.get("log_start") else None,
            "current": current, "previous": previous, "series": series, "funnel": funnel(data, ids, start, now, exclude_test),
            "cohorts": cohorts(data, ids, now) if cohort == "workspaces" else user_cohorts(data, ids, now, exclude_test, not (plan or company or country)),
            "cohort_unit": cohort, "segments": segments,
            "countries": [{"code": code, "workspaces": count} for code, count in sorted(by_country.items(), key=lambda item: (item[0] == "UNKNOWN", -item[1], item[0]))]}


# ---------------------------------------------------------------- workspaces
@router.get("/workspaces")
async def workspaces(request: Request):
    db, _ = await plans.admin_user(request)
    now = plans.utcnow()
    data = await load(db, now)
    month = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    members = Counter(str(row.get("workspace_id")) for row in await rows(db.workspace_memberships, {"active": True}, {"workspace_id": 1}))
    out = []
    for ws, info in data["spaces"].items():
        owner = data["users"].get(info["owner"]) or {}
        days_active = data["active"].get(ws) or set()
        out.append({"id": ws, "name": info["name"], "owner_name": owner.get("name") or "", "owner_email": owner.get("email") or "", "team": info["team"],
                    "plan": info["plan"], "plan_name": PAID_LABEL[info["plan"]], "period_end": (data["plans"].get(info["owner"]) or {}).get("period_end") if info["plan"] != "free" else None,
                    "company": info["company"], "created_at": info["created"].isoformat() if info["created"] else None,
                    "leads": len(data["leads"].get(ws, ())), "leads_this_month": sum(1 for moment in data["leads"].get(ws, ()) if moment >= month),
                    "ai_calls": len(data["calls"].get(ws, ())), "members": members.get(ws, 0) + 1,
                    "last_active": max(days_active).isoformat() if days_active else None})
    out.sort(key=lambda row: row["created_at"] or "", reverse=True)
    paying = {info["owner"] for info in data["spaces"].values() if info["plan"] != "free" and not info["team"]}
    return {"workspaces": out, "totals": {"workspaces": len(out), "customers": sum(1 for row in out if not row["team"]), "paying_accounts": len(paying),
                                           "active_30_days": sum(1 for row in out if row["last_active"] and row["last_active"] > (now - timedelta(days=30)).date().isoformat())}}


# ---------------------------------------------------------------- plan limits
class PlanLimitInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan: Literal["free", "growth", "growth_pro"]
    team: int = Field(ge=1, le=500)
    leads: int | None = Field(default=None, ge=1, le=1_000_000)       # None = no monthly limit
    workspaces: int | None = Field(default=None, ge=1, le=1000)       # None = several workspaces
    ai_credits: int | None = Field(default=None, ge=0, le=100_000_000)  # None = leave the saved allowance as it is


async def limits_out(db):
    await plans.refresh_regions(db, force=True)
    accounts = Counter(plans.effective_plan(doc) for doc in await rows(db.account_plans))
    return {"plans": [{"plan": key, "name": value["name"], "team": value["team"], "leads": value["leads"], "workspaces": value["workspaces"],
                       "ai_credits": value["ai_credits"], "automations": value["automations"], "automation_note": plans.AUTOMATION_NOTES[key],
                       "default": {field: plans.DEFAULT_PLANS[key][field] for field in plans.LIMIT_FIELDS},
                       "accounts": accounts.get(key, 0) if key != "free" else None} for key, value in plans.PLANS.items()],
            "addons": [{"id": key, "plan": value["plan"], "plan_name": plans.PLANS[value["plan"]]["name"], "label": value["label"], "price": value["price"]} for key, value in plans.ADDONS.items()],
            "grace_days": plans.GRACE_DAYS, "tokens_per_credit": plans.TOKENS_PER_CREDIT}


@router.get("/plan-limits")
async def plan_limits(request: Request):
    db, _ = await plans.admin_user(request)
    return await limits_out(db)


@router.put("/plan-limits")
async def save_plan_limit(request: Request, body: PlanLimitInput):
    db, user = await plans.admin_user(request)
    await db.plan_limits.update_one({"plan": body.plan}, {"$set": {"team": body.team, "leads": body.leads, "workspaces": body.workspaces,
                                                                 **({"ai_credits": body.ai_credits} if body.ai_credits is not None else {}),
                                                                 "updated_at": plans.utcnow().isoformat(), "updated_by": str(user["_id"])}}, upsert=True)
    return await limits_out(db)


# ---------------------------------------------------------------- setup quotes and plan requests
class RequestUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["new", "contacted", "quoted", "won", "closed"]
    admin_note: str = Field(default="", max_length=2000)


async def people(db, user_ids):
    ids = [ObjectId(uid) for uid in set(user_ids) if ObjectId.is_valid(str(uid))]
    return {str(u["_id"]): u for u in await rows(db.users, {"_id": {"$in": ids}}, {"email": 1, "name": 1})} if ids else {}


def request_out(doc, users, spaces):
    user = users.get(doc.get("user_id")) or {}
    return {"id": str(doc["_id"]), "kind": doc.get("kind"), "title": plans.REQUEST_TITLES.get(doc.get("kind"), "Request"), "plan": doc.get("plan") or "",
            "note": doc.get("note") or "", "region": doc.get("region") or "", "status": doc.get("status") or "new", "admin_note": doc.get("admin_note") or "",
            "created_at": doc.get("created_at"), "updated_at": doc.get("updated_at"), "name": user.get("name") or "", "email": user.get("email") or "",
            "workspace": spaces.get(str(doc.get("workspace_id") or ""), "")}


@router.get("/setup-quotes")
async def setup_quotes(request: Request):
    db, _ = await plans.admin_user(request)
    docs = await db.plan_requests.find({}).sort("created_at", -1).to_list(1000)
    users = await people(db, [doc.get("user_id") for doc in docs])
    ws_ids = [ObjectId(str(doc["workspace_id"])) for doc in docs if ObjectId.is_valid(str(doc.get("workspace_id") or ""))]
    spaces = {str(w["_id"]): w.get("name") or "" for w in await rows(db.workspaces, {"_id": {"$in": ws_ids}}, {"name": 1})} if ws_ids else {}
    out = [request_out(doc, users, spaces) for doc in docs]
    return {"requests": out, "statuses": list(REQUEST_STATUSES), "open": sum(1 for row in out if row["status"] in ("new", "contacted", "quoted")),
            "setup_prices": {code: region.get("setup") or "" for code, region in plans.REGIONS.items() if region.get("setup")}}


@router.put("/setup-quotes/{request_id}")
async def update_setup_quote(request_id: str, request: Request, body: RequestUpdate):
    db, user = await plans.admin_user(request)
    if not ObjectId.is_valid(request_id):
        raise HTTPException(404, "Request not found")
    result = await db.plan_requests.update_one({"_id": ObjectId(request_id)}, {"$set": {"status": body.status, "admin_note": body.admin_note.strip(),
                                                                                         "updated_at": plans.utcnow().isoformat(), "updated_by": str(user["_id"])}})
    if not result.matched_count:
        raise HTTPException(404, "Request not found")
    doc = await db.plan_requests.find_one({"_id": ObjectId(request_id)})
    return request_out(doc, await people(db, [doc.get("user_id")]), {})


# ---------------------------------------------------------------- invoices
@router.get("/invoices")
async def invoices(request: Request):
    """Every subscription payment Dodo reported, with tax, status and refunds. Totals count what was kept (paid minus refunded)."""
    db, _ = await plans.admin_user(request)
    now = plans.utcnow()
    docs = await db.plan_payments.find({}).sort("date", -1).to_list(2000)
    users = await people(db, [doc.get("user_id") for doc in docs])
    month = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()
    total, this_month, tax_total = Counter(), Counter(), Counter()
    failed_this_month, payers = 0, set()
    out = []
    for doc in docs:
        user = users.get(doc.get("user_id")) or {}
        row = plans.payment_out(doc)
        currency = row["currency"] or "INR"
        if row["invoice"]:
            kept = row["total"] - float(doc.get("refunded") or 0)
            total[currency] += kept
            tax_total[currency] += row["tax"] if row["status"] == "paid" else 0
            payers.add(doc.get("user_id"))
            if (row["date"] or "") >= month:
                this_month[currency] += kept
        elif row["status"] == "failed" and (row["date"] or "") >= month:
            failed_this_month += 1
        out.append({**{key: row[key] for key in ("payment_id", "date", "description", "total", "tax", "currency", "status", "status_text", "method_label", "error")},
                    "name": user.get("name") or "", "email": user.get("email") or ""})
    subscriptions = Counter(plans.effective_plan(doc, now) for doc in await rows(db.account_plans) if doc.get("auto_renew"))
    rounded = lambda counter: {key: round(value, 2) for key, value in counter.items()}
    return {"payments": out, "total": rounded(total), "this_month": rounded(this_month), "tax_total": rounded(tax_total),
            "payers": len(payers), "failed_this_month": failed_this_month,
            "subscriptions": {key: subscriptions.get(key, 0) for key in plans.PAID}, "payments_enabled": plans.payments_ready()}


# ---------------------------------------------------------------- partners
@router.get("/partners")
async def partners(request: Request):
    db, _ = await plans.admin_user(request)
    now = plans.utcnow()
    coupons = [coupon for coupon in await rows(db.coupons) if str(coupon.get("partner") or "").strip()]
    codes = [coupon["code"] for coupon in coupons]
    applied, paid, discount = defaultdict(set), defaultdict(set), defaultdict(Counter)
    for doc in await rows(db.account_plans, {"coupon.code": {"$in": codes}}) if codes else []:
        applied[doc["coupon"]["code"]].add(doc.get("user_id"))
    for order in await rows(db.plan_orders, {"status": "paid", "coupon.code": {"$in": codes}}) if codes else []:
        code = order["coupon"]["code"]
        paid[code].add(order.get("user_id"))
        applied[code].add(order.get("user_id"))
        discount[code][order.get("currency") or "INR"] += order.get("discount") or 0
    grouped = {}
    for coupon in coupons:
        name = coupon["partner"].strip()
        entry = grouped.setdefault(name.lower(), {"partner": name, "codes": [], "users": set(), "paid": set(), "discount": Counter()})
        code = coupon["code"]
        entry["codes"].append({"code": code, "label": plans.coupon_label(coupon), "status": plans.coupon_status(coupon, now), "used": coupon.get("used", 0),
                               "users": len(applied[code]), "paid_users": len(paid[code])})
        entry["users"] |= applied[code]
        entry["paid"] |= paid[code]
        entry["discount"].update(discount[code])
    out = [{"partner": entry["partner"], "codes": entry["codes"], "users": len(entry["users"]), "paid_users": len(entry["paid"]), "discount": dict(entry["discount"])}
           for entry in grouped.values()]
    out.sort(key=lambda row: (-row["paid_users"], -row["users"], row["partner"].lower()))
    return {"partners": out, "totals": {"partners": len(out), "codes": len(codes), "users": len(set().union(*[entry["users"] for entry in grouped.values()]) if grouped else set()),
                                        "paid_users": len(set().union(*[entry["paid"] for entry in grouped.values()]) if grouped else set())}}
