"""What is not set up yet in a workspace, for the strip at the top of the app.

One list, worst first, each item with a plain "how to fix it" line and the page that fixes it.
Levels: ``blocking`` (AI calls cannot run; the app never lets the owner hide these), ``warning``
(something is running out), ``setup`` (a step that is still open) and ``optional``.
"""
import asyncio
from datetime import datetime

from bson import ObjectId
from fastapi import APIRouter, Request

router = APIRouter(tags=["Setup status"])
LEVELS = ("blocking", "warning", "setup", "optional")


def item(key, level, title, how, action, href):
    return {"key": key, "level": level, "title": title, "how": how, "action": action, "href": href, "dismissible": level != "blocking"}


def build_items(facts, ws_id):
    """The open items for these facts. Pure, so the wording and the order can be tested without a database."""
    base = f"/app/w/{ws_id}"
    plans_page = f"/app/plans?ws={ws_id}"
    voice, plan, credits = facts.get("voice") or {}, facts.get("plan") or {}, facts.get("credits") or {}
    trial = voice.get("trial") or {}
    agent, free, exempt = voice.get("active_type"), plan.get("plan", "free") == "free", bool(plan.get("exempt"))
    items = []

    # ---- AI calls cannot run
    if not agent:
        can_try = trial.get("status") == "available"
        items.append(item("voice", "blocking", "No voice agent is connected, so the AI cannot call your leads.",
                          "Start the free trial (5 calls on the SalesMars agent) or connect your own Sarvam agent." if can_try
                          else "Connect your own Sarvam agent. It takes about five minutes.",
                          "Set up voice agent", f"{base}/agents/voice"))
    elif agent == "master" and trial.get("status") == "expired":
        used_up = trial.get("ended_by") == "calls"
        items.append(item("trial_ended", "blocking",
                          f"Your free trial has ended: {'all ' + str(trial.get('calls_total', 5)) + ' free AI calls are used' if used_up else 'the 14 days are over'}. AI calls are off.",
                          "Choose a plan, then connect your own voice agent to keep calling.", "See plans", plans_page))
    elif free and agent != "master" and not exempt:
        items.append(item("free_plan", "blocking", "AI calls are not part of the Free plan, so your voice agent is not calling.",
                          "Choose Growth or Growth Pro to switch AI calls back on.", "See plans", plans_page))
    elif not voice.get("calling_enabled", True):
        items.append(item("calling_paused", "blocking", "AI calling is paused, so new leads are not being called.",
                          "Resume calling on the voice agent page.", "Open voice agent", f"{base}/agents/voice"))
    grace = plan.get("grace")
    if grace and not grace.get("active") and not exempt:
        items.append(item("lead_limit", "blocking", "This month's lead limit is reached and the grace period is over. New leads are saved but not called.",
                          "Add more leads to your plan or upgrade.", "Add leads", plans_page))

    # ---- running out
    if grace and grace.get("active") and not exempt:
        days = max(0, (datetime.fromisoformat(grace["until"]) - facts["now"]).days) if facts.get("now") else None
        items.append(item("lead_limit_grace", "warning", "You have reached this month's lead limit." + (f" New leads are still called for {days} more day{'' if days == 1 else 's'}." if days is not None else ""),
                          "Add more leads or upgrade before the grace period ends.", "Add leads", plans_page))
    if agent == "master" and trial.get("status") == "active" and int(trial.get("calls_left") or 0) <= 2:
        left = int(trial.get("calls_left") or 0)
        items.append(item("trial_low", "warning", f"{left} free AI call{'' if left == 1 else 's'} left in your trial.",
                          "Choose a plan now so calling does not stop.", "See plans", plans_page))
    if credits.get("state") == "out":
        items.append(item("ai_credits_out", "warning", f"This month's {credits.get('limit', 0):,} AI credits are used up.",
                          "Your AI keeps working: extra use is not charged yet. A bigger plan has more credits.", "See usage", f"{base}/settings/usage"))
    elif credits.get("state") == "low":
        items.append(item("ai_credits_low", "warning", f"{credits.get('percent', 0)}% of this month's AI credits are used.",
                          "Nothing stops when they run out: extra use is not charged yet.", "See usage", f"{base}/settings/usage"))

    # ---- setup still open
    brain = facts.get("brain_status")
    if brain not in ("ready", "building"):
        items.append(item("brain", "setup", "Your business brain is not trained, so the AI does not know your business yet." if brain != "error"
                          else "Your AI Manager could not read your website, so the business brain is empty.",
                          "Add your website or fill in the basics yourself.", "Open business brain", f"{base}/brain"))
    if not facts.get("lead_source"):
        items.append(item("lead_source", "setup", "No lead source is connected, so leads have to be added by hand.",
                          "Connect a Google Sheet (Meta lead ads or any sheet) or a website form.", "Connect a source", f"{base}/settings"))
    if not facts.get("daily_run"):
        items.append(item("daily_run", "setup", "The daily AI run is off, so there is no plan for the AI each morning.",
                          "Choose a run time and what the AI may do on its own.", "Set daily run", f"{base}/agents/autonomy"))
    # The AI Manager phone line is a private test: it is offered only where Arevei has switched it on.
    if facts.get("manager_line_enabled") and not facts.get("manager_line"):
        items.append(item("manager_line", "optional", "Your phone is not linked to the AI Manager line.",
                          "Add your number to call your AI Manager for a report.", "Add number", f"{base}/settings/voice"))
    return sorted(items, key=lambda row: LEVELS.index(row["level"]))


def sheet_source_query(ws_id):
    """A Google Sheet counts as a lead source once a sheet is chosen: the same rule as the workspace card and Settings."""
    return {"workspace_id": ws_id, "spreadsheet_id": {"$nin": [None, ""]}}


def manager_line_enabled():
    import manager_voice
    return bool(manager_voice.configuration()["enabled"])


async def gather_facts(db, ws_id, workspace, user):
    import plans
    from managed_voice import voice_agent_state

    owner_id = str(workspace.get("user_id") or "")
    now = plans.utcnow()
    voice, form, ads, sheet, line, doc, owner, _, (usage, workspace_ids) = await asyncio.gather(
        voice_agent_state(db, ws_id),
        db.lead_forms.find_one({"workspace_id": ws_id, "status": "active"}, {"_id": 1}),
        db.workflows.find_one({"workspace_id": ws_id, "kind": "ads_to_crm", "status": "published"}, {"_id": 1}),
        # A Google account with no sheet chosen brings in no leads, so it is not a lead source yet.
        db.google_sheet_connections.find_one(sheet_source_query(ws_id), {"_id": 1}),
        db.ai_manager_voice_connections.find_one({"workspace_id": ws_id, "user_id": str(user["_id"]), "enabled": True}, {"_id": 1}),
        db.account_plans.find_one({"user_id": owner_id}),
        db.users.find_one({"_id": ObjectId(owner_id)}, {"role": 1}) if ObjectId.is_valid(owner_id) else asyncio.sleep(0),
        plans.refresh_regions(db),
        plans.account_usage(db, owner_id, now) if owner_id else asyncio.sleep(0, ({"leads": 0}, [])),
    )

    async def grace_of():
        return await plans.grace_state(db, owner_id, doc, usage, plans.limits_for(doc, now), now) if doc else None
    grace, credits = await asyncio.gather(grace_of(), plans.ai_credits(db, doc, workspace_ids, now))
    return {
        "now": now, "voice": voice, "lead_source": bool(form or ads or sheet), "brain_status": workspace.get("brain_status"),
        "daily_run": bool((workspace.get("ai_ops") or {}).get("enabled")), "manager_line": bool(line),
        "manager_line_enabled": manager_line_enabled(),
        "plan": {"plan": plans.effective_plan(doc, now), "grace": grace, "exempt": (owner or {}).get("role") == "admin" or not owner_id},
        "credits": credits,
    }


@router.get("/workspaces/{ws_id}/setup-status")
async def setup_status(ws_id: str, request: Request):
    """Open setup items for the workspace owner. Team members get an empty list: none of this is theirs to fix."""
    from crm import db_from
    from workspace_access import member_context

    db = db_from(request)
    user, workspace, access = await member_context(request, db, ws_id)
    if access["role"] != "owner":
        return {"items": [], "blocking": 0, "ai_credits": None}
    facts = await gather_facts(db, ws_id, workspace, user)
    items = build_items(facts, ws_id)
    return {"items": items, "blocking": sum(1 for row in items if row["level"] == "blocking"), "ai_credits": facts["credits"]}
