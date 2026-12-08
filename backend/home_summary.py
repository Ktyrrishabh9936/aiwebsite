"""What the Home page shows about today that no other endpoint already returns.

Read-only. Every number is counted from stored leads, reminders, AI actions, lead plans and call sessions;
"today" is the workspace's own calendar day (its daily-run timezone).
"""
import asyncio
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from fastapi import APIRouter, Request

router = APIRouter(prefix="/workspaces/{ws_id}/home-summary", tags=["Home"])

STOPPED_LIMIT = 6


def lead_source(lead):
    """The name a lead's source is stored under, in the order the Leads filter reads it."""
    values = lead.get("field_values") or {}
    utm = lead.get("utm") or {}
    for value in (lead.get("source"), values.get("source"), utm.get("utm_source"), lead.get("form_name"), values.get("lead_source")):
        if str(value or "").strip():
            return str(value).strip()
    return "manual"


def day_bounds(now, zone):
    """Start and end of the workspace's day, and the start of the 7-day window that ends today, as UTC ISO text."""
    start = now.astimezone(zone).replace(hour=0, minute=0, second=0, microsecond=0)
    utc = lambda value: value.astimezone(timezone.utc).isoformat()
    return utc(start), utc(start + timedelta(days=1)), utc(start - timedelta(days=6))


async def summary(db, ws, now):
    from ai_agents import ROLE_LABELS, blank_activity, count_action
    from ai_ops import OPEN, PLANNED, settings_of, zone_of
    ws_id = str(ws["_id"])
    day_start, day_end, week_start = day_bounds(now, zone_of(settings_of(ws)))
    real = {"workspace_id": ws_id, "deleted_at": None, "is_test_lead": {"$ne": True}}
    leads, actions, plans, waiting, sessions, next_reminders, due_today, overdue, calls_waiting = await asyncio.gather(
        db.crm_leads.find({**real, "created_at": {"$gte": week_start}},
                          {"created_at": 1, "source": 1, "form_name": 1, "utm.utm_source": 1, "field_values.source": 1, "field_values.lead_source": 1, "last_call_at": 1}).to_list(5000),
        # Work that was planned for today or that changed today.
        db.ai_ops_actions.find({"workspace_id": ws_id, "$or": [{"updated_at": {"$gte": day_start}}, {"scheduled_for": {"$gte": day_start, "$lt": day_end}}]},
                               {"agent_id": 1, "agent_role": 1, "agent_name": 1, "kind": 1, "status": 1, "updated_at": 1, "scheduled_for": 1, "skip_reason": 1,
                                "call_outcome": 1, "call_session_id": 1, "lead_id": 1, "lead_name": 1, "result": 1}).to_list(2000),
        db.lead_plans.find({"workspace_id": ws_id, "created_at": {"$gte": day_start}}, {"status": 1, "lead_id": 1, "lead_name": 1, "created_at": 1, "source": 1}).to_list(1000),
        db.lead_plans.count_documents({"workspace_id": ws_id, "status": "pending"}),
        db.plivo_call_sessions.find({"workspace_id": ws_id, "created_at": {"$gte": day_start}}, {"answered_at": 1, "created_at": 1}).to_list(2000),
        db.tasks.find({"workspace_id": ws_id, "source": "crm_reminder", "status": "pending", "scheduled_time": {"$gte": now.isoformat()}},
                      {"lead_id": 1, "title": 1, "scheduled_time": 1}).sort("scheduled_time", 1).limit(3).to_list(3),
        db.tasks.count_documents({"workspace_id": ws_id, "source": "crm_reminder", "status": "pending", "scheduled_time": {"$gte": now.isoformat(), "$lt": day_end}}),
        db.tasks.count_documents({"workspace_id": ws_id, "source": "crm_reminder", "status": "pending", "scheduled_time": {"$lt": now.isoformat()}}),
        # First calls that are still queued for today (they are stored on the lead, not as actions).
        db.crm_leads.count_documents({**real, "qualification_call.status": "scheduled", "qualification_call.scheduled_for": {"$lt": day_end}}),
    )

    reminder_leads = [ObjectId(item["lead_id"]) for item in next_reminders if ObjectId.is_valid(str(item.get("lead_id")))]
    names = {str(lead["_id"]): lead for lead in await db.crm_leads.find({"workspace_id": ws_id, "_id": {"$in": reminder_leads}, "deleted_at": None},
                                                                        {"full_name": 1, "phone": 1, "field_values.full_name": 1, "field_values.phone": 1}).to_list(3)} if reminder_leads else {}

    def reminder_name(lead):
        values = lead.get("field_values") or {}
        return values.get("full_name") or lead.get("full_name") or values.get("phone") or lead.get("phone") or "Lead"

    sources = {}
    for lead in leads:
        entry = sources.setdefault(lead_source(lead), {"today": 0, "week": 0})
        entry["week"] += 1
        entry["today"] += str(lead.get("created_at") or "") >= day_start
    today_leads = [lead for lead in leads if str(lead.get("created_at") or "") >= day_start]

    roles, stopped = {}, []
    for action in actions:
        touched_today = str(action.get("updated_at") or "") >= day_start
        if action.get("agent_id") and (touched_today or action.get("status") in OPEN):
            count_action(roles.setdefault(action.get("agent_role") or "custom", blank_activity()), action, OPEN)
        # Stopped by the system, with its reason. A step the owner cancelled carries no reason code and is not listed.
        if touched_today and (action.get("status") == "failed" or (action.get("status") in {"skipped", "cancelled"} and action.get("skip_reason"))):
            stopped.append({"id": str(action["_id"]), "lead_id": action.get("lead_id"), "lead_name": action.get("lead_name") or "", "kind": action.get("kind"),
                            "role": action.get("agent_role") or "", "role_label": ROLE_LABELS.get(action.get("agent_role"), ""), "agent_name": action.get("agent_name") or "",
                            "status": action.get("status"), "skip_reason": action.get("skip_reason"), "text": action.get("result") or "", "at": action.get("updated_at")})
    stopped.sort(key=lambda item: str(item["at"] or ""), reverse=True)
    planned_calls = sum(1 for action in actions if action.get("kind") == "call" and action.get("status") in PLANNED)
    latest_plan = max(plans, key=lambda plan: str(plan.get("created_at") or ""), default=None)

    return {
        "day_start": day_start, "day_end": day_end, "week_start": week_start, "generated_at": now.isoformat(),
        "new_leads": {"today": len(today_leads), "week": len(leads), "called_today": sum(bool(lead.get("last_call_at")) for lead in today_leads),
                      "sources": sorted(({"source": name, **count} for name, count in sources.items()), key=lambda row: (-row["week"], row["source"]))},
        "followups": {"due_today": due_today, "overdue": overdue,
                      # The next three reminders from now on, whatever day they fall on; a reminder whose lead was deleted is left out.
                      "next": [{"id": str(item["_id"]), "lead_id": item["lead_id"], "lead_name": reminder_name(names[item["lead_id"]]), "title": item.get("title") or "",
                                "due_at": item.get("scheduled_time")} for item in next_reminders if item.get("lead_id") in names]},
        "calls": {"placed": len(sessions), "answered": sum(bool(session.get("answered_at")) for session in sessions),
                  "to_place": planned_calls + calls_waiting, "last_at": max((session.get("created_at") for session in sessions if session.get("created_at")), default=None)},
        "strategist": {"plans_written": len(plans), "from_template": sum(plan.get("source") == "rules" for plan in plans),
                       "approved": sum(plan.get("status") == "approved" for plan in plans), "waiting": waiting,
                       "last": {"lead_id": latest_plan.get("lead_id"), "lead_name": latest_plan.get("lead_name") or "", "at": latest_plan.get("created_at")} if latest_plan else None},
        "roles": [{"role": role, "label": ROLE_LABELS.get(role, "Custom role"), **activity} for role, activity in roles.items()],
        "stopped": stopped[:STOPPED_LIMIT], "stopped_total": len(stopped),
    }


@router.get("")
async def home_summary(ws_id: str, request: Request):
    from ai_ops import access
    db, _, ws = await access(request, ws_id)
    return await summary(db, ws, datetime.now(timezone.utc))
