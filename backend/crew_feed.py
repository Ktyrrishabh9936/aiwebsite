"""The AI crew's truth: which agent does each piece of work, one feed of done / running / upcoming steps, and the
flow the AI crew page draws (lead sources -> first call -> qualified? -> meeting / follow-up).

Everything here is read from what the app stores and runs:
- first calls, retries and callbacks: ``crm_leads.qualification_call`` (scheduled) and ``plivo_call_sessions`` (placed)
- automation steps: ``automations`` and ``automation_runs``
- daily-plan and lead-plan steps: ``ai_ops_actions``
- meetings: ``ai_ops_meetings``
Nothing is invented: a box or a row exists only when the data behind it exists.
"""
import asyncio
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from fastapi import APIRouter, Body, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field

router = APIRouter(prefix="/workspaces/{ws_id}/ai-crew", tags=["AI crew"])

AGENT_FIELDS = ("agent_id", "agent_name", "agent_role")
ACTION_PLANNED = ("scheduled", "awaiting_approval", "suggested")
ACTION_RUNNING = ("running", "in_progress")
ACTION_ASKS = ("awaiting_admin",)   # a lead asked for something on a call: it waits for the owner's answer, it is not running
STUCK_MINUTES = 40                  # an active call or step with no news for this long is shown as "no result", not as running
STUCK_TEXT = "No result came back"
ACTION_FINISHED = ("done", "failed", "skipped", "cancelled")
RUN_WAITING = ("scheduled",)
RUN_RUNNING = ("running", "calling")
RUN_FINISHED = ("done", "failed", "skipped", "cancelled")
MEETING_OPEN = ("confirmed", "link_sent", "booking", "proposed", "needs_time")
STEP_KIND_TEXT = {"call": "AI call", "email": "Email", "whatsapp": "WhatsApp", "notify": "Note for you", "task": "Task for you",
                  "lead_request": "Lead question", "meeting": "Meeting"}
OUTCOME_TEXT = {"CONNECTED": "Talked", "CALLBACK_REQUESTED": "Asked for a call back", "NO_ANSWER": "No answer", "BUSY": "Busy",
                "SWITCHED_OFF": "Phone off", "UNREACHABLE": "Not reachable", "TECHNICAL_ISSUE": "Call failed", "DROPPED_CALL": "Call dropped",
                "DND_REQUESTED": "Asked not to be called", "WRONG_NUMBER": "Wrong number"}


def iso(moment):
    return moment.astimezone(timezone.utc).isoformat()


def parse(value):
    if not value:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def agent_ref(doc):
    """The three agent fields every action stores."""
    if not doc:
        return {"agent_id": "", "agent_name": "", "agent_role": ""}
    return {"agent_id": str(doc.get("_id") or ""), "agent_name": doc.get("name") or "", "agent_role": doc.get("role") or "custom"}


async def calling_agent(db, ws_id):
    """The crew agent that places first calls, retries and callbacks (the first-call role, Rova). Never raises."""
    try:
        doc = await db.ai_agents.find_one({"workspace_id": str(ws_id), "role": "first_call"})
        if not doc:
            from ai_agents import ensure_agents
            doc = next((agent for agent in await ensure_agents(db, str(ws_id)) if agent.get("role") == "first_call"), None)
        return agent_ref(doc) if doc else {"agent_id": "", "agent_name": "", "agent_role": "first_call"}
    except Exception:
        return {"agent_id": "", "agent_name": "", "agent_role": "first_call"}


async def automation_agent(db, ws_id, automation, lead, agents=None, settings=None):
    """The crew agent that owns an automation's steps for this lead: the enabled agent covering the lead's stage (as the
    daily plan picks), else the follow-up agent. Never raises; returns empty fields when the crew has no such agent."""
    try:
        from ai_agents import ensure_agents, pick_agent
        from ai_ops import stage_category
        from crm import ensure_crm_settings
        if agents is None or settings is None:
            agents, settings = await asyncio.gather(ensure_agents(db, str(ws_id)), ensure_crm_settings(db, str(ws_id)))
        kinds = [row.get("kind") for row in automation.get("steps") or []]
        kind = "call" if "call" in kinds else "email"
        stage = lead.get("status") or "new"
        category = stage_category(lead, settings.get("states") or [])
        if category == "new":
            category = "contacted"   # an automation follows up; first contact itself is the calling agent's job
        role = {"qualified": "proposal", "customer": "customer_care"}.get(category, "follow_up")
        # An agent the owner gave this stage by name comes first; then the role that fits the stage.
        chosen = next((row for row in agents if row.get("enabled") and kind in (row.get("actions") or []) and stage in (row.get("stages") or [])), None)
        agent = chosen or pick_agent(agents, stage, category, kind, role=role) or next(
            (row for row in agents if row.get("role") == "follow_up" and row.get("enabled")), None)
        return agent_ref(agent) if agent else {}
    except Exception:
        return {}


def lead_name(doc):
    values = (doc or {}).get("field_values") or {}
    return str(values.get("full_name") or (doc or {}).get("full_name") or "").strip() or "Lead"


async def lead_names(db, ws_id, ids):
    wanted = [ObjectId(value) for value in {str(value) for value in ids if value} if ObjectId.is_valid(value)]
    if not wanted:
        return {}
    rows = await db.crm_leads.find({"workspace_id": ws_id, "_id": {"$in": wanted}}, {"field_values.full_name": 1, "full_name": 1}).to_list(len(wanted))
    return {str(row["_id"]): lead_name(row) for row in rows}


async def day_start_of(db, ws):
    from ai_ops import settings_of, zone_of, utcnow
    now = utcnow()
    zone = zone_of(settings_of(ws))
    return now, now.astimezone(zone).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc), zone


def call_state(row, now):
    """'live' while a call is really on, 'stuck' when its status still says active but nothing came back for
    STUCK_MINUTES (the result never reached us), '' when it has finished."""
    from plivo_calls import ACTIVE_CALL_SESSION_STATUSES
    if row.get("status") not in ACTIVE_CALL_SESSION_STATUSES:
        return ""
    seen = parse(row.get("updated_at") or row.get("created_at"))
    return "live" if not seen or now - seen < timedelta(minutes=STUCK_MINUTES) else "stuck"


def action_state(row, now):
    status = row.get("status")
    if status in ACTION_PLANNED:
        return "needs_you" if status in ("awaiting_approval", "suggested") else "upcoming"
    if status in ACTION_ASKS:
        return "needs_you"
    if status in ACTION_RUNNING:
        seen = parse(row.get("updated_at") or row.get("started_at") or row.get("scheduled_for"))
        return "failed" if seen and now - seen > timedelta(minutes=STUCK_MINUTES) else "running"
    return "done" if status == "done" else "failed" if status == "failed" else "skipped"


def item(source, item_id, kind, state, at, lead_id="", name="", agent=None, title="", detail="", extra=None):
    agent = agent or {}
    return {"id": f"{source}:{item_id}", "source": source, "kind": kind, "state": state, "at": at, "lead_id": str(lead_id or ""), "lead_name": name,
            "agent": {"id": agent.get("agent_id") or "", "name": agent.get("agent_name") or "", "role": agent.get("agent_role") or ""},
            "title": title or STEP_KIND_TEXT.get(kind, kind.title()), "detail": detail, **(extra or {})}


def first_call_text(call):
    mode = call.get("trigger_mode")
    if mode == "callback":
        return "They asked to be called back"
    if mode == "retry":
        attempt, limit = call.get("retry_attempt"), call.get("retry_limit")
        why = str(call.get("retry_reason") or "").strip()
        return " · ".join(part for part in (f"Try {attempt} of {limit}" if attempt and limit else "Next try", why) if part)
    return "First call to a new lead"


async def feed(db, ws_id, ws, days_ahead=7):
    """Done, running and upcoming work of the whole crew: today's past steps plus everything waiting for the next days."""
    now, day_start, _ = await day_start_of(db, ws)
    start, horizon = iso(day_start), iso(now + timedelta(days=days_ahead))
    sessions, scheduled_calls, runs, actions, meetings, automations, rova = await asyncio.gather(
        db.plivo_call_sessions.find({"workspace_id": ws_id, "created_at": {"$gte": start}},
                                    {"lead_id": 1, "status": 1, "answered_at": 1, "created_at": 1, "updated_at": 1, "crew_agent": 1, "call_brief": 1,
                                     "auto_triggered": 1, "engine_result.call_outcome": 1, "duration": 1}).sort("created_at", -1).to_list(300),
        db.crm_leads.find({"workspace_id": ws_id, "qualification_call.status": "scheduled", "deleted_at": {"$in": [None, ""]}},
                          {"field_values.full_name": 1, "full_name": 1, "qualification_call": 1}).to_list(300),
        db.automation_runs.find({"workspace_id": ws_id, "$or": [
            {"status": {"$in": [*RUN_WAITING, "needs_you"]}, "run_at": {"$lte": horizon}},
            {"status": {"$in": list(RUN_RUNNING)}},
            {"status": {"$in": list(RUN_FINISHED)}, "run_at": {"$gte": start, "$lte": iso(now)}}]}).to_list(500),
        db.ai_ops_actions.find({"workspace_id": ws_id, "$or": [
            {"status": {"$in": [*ACTION_PLANNED, *ACTION_RUNNING, *ACTION_ASKS]}, "scheduled_for": {"$lte": horizon}},
            {"status": {"$in": list(ACTION_FINISHED)}, "updated_at": {"$gte": start}}]},
            {"lead_id": 1, "lead_name": 1, "kind": 1, "status": 1, "scheduled_for": 1, "completed_at": 1, "updated_at": 1, "agent_id": 1,
             "agent_name": 1, "agent_role": 1, "purpose_label": 1, "reason": 1, "skip_reason": 1, "call_outcome": 1, "started_at": 1}).to_list(500),
        db.ai_ops_meetings.find({"workspace_id": ws_id, "status": {"$in": list(MEETING_OPEN)}, "$or": [{"start": {"$gte": start, "$lte": horizon}}, {"start": None}]},
                                {"lead_id": 1, "lead_name": 1, "status": 1, "start": 1, "source": 1, "created_at": 1}).to_list(200),
        db.automations.find({"workspace_id": ws_id}, {"name": 1, "steps": 1}).to_list(100),
        calling_agent(db, ws_id))
    names = await lead_names(db, ws_id, [row.get("lead_id") for row in (*sessions, *runs)])
    items = []
    for row in sessions:
        brief = row.get("call_brief") or {}
        agent = row.get("crew_agent") or (rova if row.get("auto_triggered") or not brief.get("agent_name") else {"agent_name": brief.get("agent_name")})
        outcome = (row.get("engine_result") or {}).get("call_outcome")
        live = call_state(row, now)
        running = live == "live"
        state = "running" if running else "failed" if live == "stuck" else "done" if row.get("answered_at") or outcome else "failed" if row.get("status") == "failed" else "done"
        detail = "On the call now" if running else STUCK_TEXT if live == "stuck" else OUTCOME_TEXT.get(outcome) or ("Talked" if row.get("answered_at") else str(row.get("status") or "").replace("_", " ").capitalize())
        items.append(item("call", row["_id"], "call", state, row.get("created_at"), row.get("lead_id"), names.get(str(row.get("lead_id")), "Lead"), agent,
                          "AI call", detail))
    for row in scheduled_calls:
        call = row.get("qualification_call") or {}
        items.append(item("first_call", row["_id"], "call", "upcoming", call.get("scheduled_for"), row["_id"], lead_name(row), rova,
                          "Call back" if call.get("trigger_mode") == "callback" else "Call again" if call.get("trigger_mode") == "retry" else "First call",
                          first_call_text(call), {"editable": True}))
    labels = {}
    for automation in automations:
        for step in automation.get("steps") or []:
            labels[(str(automation["_id"]), step.get("id"))] = (automation.get("name") or "Automation", step.get("label") or "")
    for row in runs:
        name, label = labels.get((row.get("automation_id"), row.get("step_id")), ("Automation", ""))
        status = row.get("status")
        state = {"scheduled": "upcoming", "needs_you": "needs_you", "running": "running", "calling": "running", "done": "done",
                 "failed": "failed", "skipped": "skipped", "cancelled": "skipped"}.get(status, "upcoming")
        detail = " · ".join(part for part in (name, label, row.get("detail") if state in {"failed", "skipped", "done"} else "") if part)
        items.append(item("automation", row["_id"], row.get("kind") or "email", state,
                          row.get("finished_at") if state in {"done", "failed", "skipped"} and row.get("finished_at") else row.get("run_at"),
                          row.get("lead_id"), row.get("lead_name") or names.get(str(row.get("lead_id")), "Lead"), row, "", detail,
                          {"editable": state == "upcoming", "automation_id": row.get("automation_id")}))
    for row in actions:
        status = row.get("status")
        state = action_state(row, now)
        detail = row.get("purpose_label") or row.get("reason") or ""
        if status in ACTION_ASKS:
            detail = "The lead asked for something on a call: answer them"
        elif status in ACTION_RUNNING and state == "failed":
            detail = f"{detail} · {STUCK_TEXT}" if detail else STUCK_TEXT
        if state == "skipped" and row.get("skip_reason"):
            detail = f"{detail} · {row['skip_reason']}" if detail else row["skip_reason"]
        if state == "done" and row.get("call_outcome"):
            detail = f"{detail} · {OUTCOME_TEXT.get(row['call_outcome'], row['call_outcome'])}" if detail else OUTCOME_TEXT.get(row["call_outcome"], "")
        items.append(item("action", row["_id"], row.get("kind") or "task", state,
                          row.get("completed_at") if state in {"done", "failed", "skipped"} and row.get("completed_at") else row.get("scheduled_for") or row.get("updated_at"),
                          row.get("lead_id"), row.get("lead_name") or "Lead", row, "", str(detail)[:200],
                          {"editable": state in {"upcoming", "needs_you"} and status in ACTION_PLANNED}))
    for row in meetings:
        needs = row.get("status") in ("proposed", "needs_time")
        items.append(item("meeting", row["_id"], "meeting", "needs_you" if needs else "upcoming", row.get("start") or row.get("created_at"),
                          row.get("lead_id"), row.get("lead_name") or "Lead", None, "Meeting",
                          "Waiting for your yes" if row.get("status") == "proposed" else "Needs a time" if row.get("status") == "needs_time" else "Booked"))
    # Questions the crew asked the owner (how a meeting went, what a visitor wanted to know) wait for them too.
    for row in await db.agent_questions.find({"workspace_id": ws_id, "status": "open"}).sort("created_at", -1).to_list(40):
        items.append(item("question", row["_id"], "lead_request", "needs_you", row.get("updated_at") or row.get("created_at"), row.get("lead_id") or "",
                          row.get("lead_name") or "", row, "Meeting outcome" if row.get("meeting_id") else "Question for you", row.get("question") or "",
                          {"answerable": True}))
    order = {"running": 0, "needs_you": 1}
    items.sort(key=lambda row: (order.get(row["state"], 2), str(row.get("at") or "")))
    counts = {state: sum(row["state"] == state for row in items) for state in ("done", "running", "upcoming", "needs_you", "failed", "skipped")}
    return {"now": iso(now), "day_start": start, "items": items, "counts": counts}


# ---------------------------------------------------------------- the flow
def automation_branch(automation, states):
    """Where an automation sits in the flow: after a new lead, after qualified (yes), after not qualified (no), around a
    meeting, or for customers. Read from its real trigger."""
    trigger = automation.get("trigger") or {}
    kind = trigger.get("type")
    if kind == "lead_added":
        return "new"
    if kind == "meeting":
        return "meeting"
    if kind == "flow_ended":
        return "no"
    stage = trigger.get("stage") or ""
    from ai_ops import stage_category
    category = stage_category({"status": stage}, states)
    return {"qualified": "yes", "customer": "customer"}.get(category, "no")


async def source_rows(db, ws_id, start):
    """Where leads come from: each source that is set up (or that brought leads today), with today's count."""
    created = {"workspace_id": ws_id, "created_at": {"$gte": start}, "deleted_at": {"$in": [None, ""]}, "is_test_lead": {"$ne": True}}
    sheet, sheet_flow, forms, pages, widgets, today, inbound_ever = await asyncio.gather(
        db.google_sheet_connections.find_one({"workspace_id": ws_id}, {"spreadsheet_id": 1, "sheet_name": 1, "last_sheet_import_at": 1, "last_sheet_error": 1}),
        db.workflows.find_one({"workspace_id": ws_id, "kind": "ads_to_crm"}, {"status": 1}),
        db.lead_forms.count_documents({"workspace_id": ws_id}),
        db.booking_pages.count_documents({"workspace_id": ws_id}),
        db.website_chat_widgets.count_documents({"workspace_id": ws_id}),
        db.crm_leads.find(created, {"workflow_kind": 1, "source": 1, "meta_lead_id": 1}).to_list(5000),
        db.crm_leads.find_one({"workspace_id": ws_id, "source": "sarvam_inbound"}, {"_id": 1}))
    counts = {"meta": 0, "sheet": 0, "website_chat": 0, "booking": 0, "landing_form": 0, "inbound": 0, "manual": 0}
    for lead in today:
        kind, source = lead.get("workflow_kind"), lead.get("source")
        if lead.get("meta_lead_id"):
            counts["meta"] += 1
        elif kind == "ads_to_crm" or source == "google_sheet":
            counts["sheet"] += 1
        elif kind == "website_chat" or source == "website_chat":
            counts["website_chat"] += 1
        elif kind == "booking_page" or source == "booking":
            counts["booking"] += 1
        elif kind == "landing_form" or source == "landing_form":
            counts["landing_form"] += 1
        elif source == "sarvam_inbound":
            counts["inbound"] += 1
        else:
            counts["manual"] += 1
    sheet_ready = bool(sheet and sheet.get("spreadsheet_id"))
    sheet_live = sheet_ready and (sheet_flow or {}).get("status") == "published"
    rows = [
        {"key": "meta", "label": "Meta ads", "how": "Through your Google Sheet", "connected": sheet_live, "leads_today": counts["meta"]},
        {"key": "sheet", "label": "Google Sheet", "how": (sheet or {}).get("sheet_name") or "", "connected": sheet_live,
         "error": (sheet or {}).get("last_sheet_error") or "", "leads_today": counts["sheet"]},
        {"key": "website_chat", "label": "Website chat", "how": "", "connected": widgets > 0, "leads_today": counts["website_chat"]},
        {"key": "booking", "label": "Booking page", "how": "", "connected": pages > 0, "leads_today": counts["booking"]},
        {"key": "landing_form", "label": "Website form", "how": "", "connected": forms > 0, "leads_today": counts["landing_form"]},
    ]
    if inbound_ever or counts["inbound"]:
        rows.append({"key": "inbound", "label": "Calls to your number", "how": "", "connected": True, "leads_today": counts["inbound"]})
    if counts["manual"]:
        rows.append({"key": "manual", "label": "Added by you", "how": "", "connected": True, "leads_today": counts["manual"]})
    return rows, len(today)


# How a lead's stage changes, as the code does it (lead_progress.call_stage / progress_updates, ai_ops_meetings, crm junk switch).
STAGE_RULES = {
    "new": ("Every new lead starts here.", "start"),
    "uncontacted": ("New leads nobody has reached yet.", "start"),
    "contacted": ("Moves here when the lead talks to the calling agent or asks for a call back.", "ai"),
    "interested": ("Moves here when the lead talks to the calling agent and shows interest.", "ai"),
    "ai_qualified": ("Moves here when a call scores the lead at or above your pass mark (qualified or sales-ready).", "ai"),
    "qualified": ("Moves here when a call scores the lead at or above your pass mark (qualified or sales-ready).", "ai"),
    "meeting": ("Moves here when a meeting is booked: on a call, on your booking page or in the website chat.", "ai"),
    "lost": ("Moves here when you mark the lead as junk, or when you move it. The crew stops working Lost leads, junk and anyone who asked not to be called.", "you"),
    "won": ("Only you mark a deal Won (the AI Manager asks you first).", "you"),
    "customer": ("Only you mark a customer (the AI Manager asks you first). The follow-up agent then checks in with them.", "you"),
}
STAGE_NOTE = "The AI only moves a lead forward (New → Contacted → Qualified → Meeting → Proposal), never back, and never to Won, Lost or Customer."


async def stage_rows(db, ws_id, states):
    """Every pipeline stage with how many leads sit in it now, how many ever reached it (now or in their stage history),
    how many of those later went to Lost, and the rule that moves leads into it."""
    alive = {"workspace_id": ws_id, "deleted_at": {"$in": [None, ""]}}
    keys = [state["key"] for state in states]
    now_in = db.crm_leads.count_documents
    counts = await asyncio.gather(*(now_in({**alive, "status": key}) for key in keys))
    reached = await asyncio.gather(*(now_in({**alive, "$or": [{"status": key}, {"stage_history.to": key}]}) for key in keys))
    dropped = await asyncio.gather(*(now_in({**alive, "status": "lost", "stage_history.to": key}) if key != "lost" else asyncio.sleep(0, 0) for key in keys))
    total = await now_in(alive)
    rows = []
    for state, count, ever, lost in zip(states, counts, reached, dropped):
        rule, by = STAGE_RULES.get(state["key"], ("You move leads here (or the AI Manager, when you ask it to).", "you"))
        if by == "start":
            ever = total   # every lead starts here
        rows.append({"key": state["key"], "label": state.get("label") or state["key"], "count": count, "reached": max(ever, count), "dropped": lost or 0,
                     "rule": rule, "by": by})
    return rows


async def flow(db, ws_id, ws):
    from ai_agents import ensure_agents
    from ai_ops import settings_of
    from call_retry import LADDER_HOURS
    from connectors import connector_status
    from crm import ensure_crm_settings
    from managed_voice import voice_agent_state
    from plivo_calls import ensure_calling_workflow_config
    now, day_start, _ = await day_start_of(db, ws)
    start = iso(day_start)
    (agents, workflow, voice, channels, crm_settings, (sources, leads_today), sessions, waiting, next_call, qualified_rows,
     meetings, automations, run_stats, rova) = await asyncio.gather(
        ensure_agents(db, ws_id), ensure_calling_workflow_config(db, ws_id), voice_agent_state(db, ws_id), connector_status(db, ws_id),
        ensure_crm_settings(db, ws_id), source_rows(db, ws_id, start),
        db.plivo_call_sessions.find({"workspace_id": ws_id, "created_at": {"$gte": start}}, {"status": 1, "answered_at": 1, "updated_at": 1, "crew_agent": 1,
                                                                                          "auto_triggered": 1, "call_brief.purpose": 1}).to_list(5000),
        db.crm_leads.count_documents({"workspace_id": ws_id, "qualification_call.status": "scheduled", "deleted_at": {"$in": [None, ""]}}),
        db.crm_leads.find_one({"workspace_id": ws_id, "qualification_call.status": "scheduled", "deleted_at": {"$in": [None, ""]}},
                              {"field_values.full_name": 1, "full_name": 1, "qualification_call": 1}, sort=[("qualification_call.scheduled_for", 1)]),
        db.crm_leads.find({"workspace_id": ws_id, "qualification_call.call_timestamp": {"$gte": start}}, {"qualification_status": 1}).to_list(5000),
        db.ai_ops_meetings.find({"workspace_id": ws_id, "status": {"$in": list(MEETING_OPEN)}, "$or": [{"start": {"$gte": iso(now)}}, {"start": None}]},
                                {"status": 1, "start": 1, "lead_name": 1}).sort("start", 1).to_list(200),
        db.automations.find({"workspace_id": ws_id}).sort("created_at", 1).to_list(100),
        db.automation_runs.find({"workspace_id": ws_id, "$or": [{"status": {"$in": ["scheduled", "needs_you", "running", "calling"]}},
                                                                {"status": {"$in": ["done", "failed", "skipped"]}, "run_at": {"$gte": start}}]},
                                {"automation_id": 1, "step_id": 1, "status": 1, "run_at": 1}).to_list(10000),
        calling_agent(db, ws_id))
    states = crm_settings.get("states") or []
    settings = settings_of(ws)
    stages = await stage_rows(db, ws_id, states)
    # Calls: everything the voice agent placed today, and the first-call agent's share of it.
    placed = len(sessions)
    answered = sum(bool(row.get("answered_at")) for row in sessions)
    running = sum(call_state(row, now) == "live" for row in sessions)
    qualified = {"qualified": 0, "not_qualified": 0, "other": 0}
    for row in qualified_rows:
        key = row.get("qualification_status")
        qualified[key if key in ("qualified", "not_qualified") else "other"] += 1
    per = {}
    for row in run_stats:
        entry = per.setdefault(row.get("automation_id"), {"waiting": 0, "done_today": 0, "needs_you": 0, "running": 0, "next_at": None, "steps": {}})
        step = entry["steps"].setdefault(row.get("step_id"), {"waiting": 0, "done_today": 0, "needs_you": 0, "running": 0, "next_at": None})
        for target in (entry, step):
            status = row.get("status")
            if status == "scheduled":
                target["waiting"] += 1
                if row.get("run_at") and (not target["next_at"] or row["run_at"] < target["next_at"]):
                    target["next_at"] = row["run_at"]
            elif status == "needs_you":
                target["needs_you"] += 1
            elif status in ("running", "calling"):
                target["running"] += 1
            else:
                target["done_today"] += 1
    proposed = [row for row in meetings if row.get("status") in ("proposed", "needs_time")]
    booked = [row for row in meetings if row.get("status") not in ("proposed", "needs_time") and row.get("start")]
    window = workflow.get("calling_window") or {}
    active_type = voice.get("active_type")
    return {
        "now": iso(now), "day_start": start, "leads_today": leads_today,
        "agents": [{"id": str(row["_id"]), "name": row.get("name") or "", "role": row.get("role") or "custom", "kind": row.get("kind") or "custom",
                    "character": row.get("character") or "custom", "enabled": bool(row.get("enabled")), "description": row.get("description") or ""}
                   for row in agents if not row.get("retired")],
        "sources": sources,
        "calling": {
            "agent": rova, "enabled": bool(workflow.get("enabled", True)), "mode": workflow.get("call_mode") or "automatic",
            "delay_seconds": int(workflow.get("initial_delay_seconds") or 0), "window": {"start": window.get("start") or "09:30", "end": window.get("end") or "19:00"},
            "timezone": workflow.get("timezone") or "Asia/Kolkata", "max_attempts": workflow.get("max_attempts"), "retry_hours": list(LADDER_HOURS),
            "voice": {"ready": bool(active_type) and bool(voice.get("calling_enabled")), "type": active_type,
                      "agent_name": (voice.get("profile") or {}).get("agent_name") or (voice.get("dedicated") or {}).get("agent_name") or "",
                      "trial_calls_left": (voice.get("trial") or {}).get("calls_left")},
            "today": {"placed": placed, "answered": answered}, "running": running, "waiting": waiting,
            "next": {"at": (next_call.get("qualification_call") or {}).get("scheduled_for"), "lead_name": lead_name(next_call),
                     "why": first_call_text(next_call.get("qualification_call") or {})} if next_call else None,
        },
        "qualify": {"today": qualified},
        # ready: a calendar or booking link is connected; without one no agent offers or pushes a meeting
        "meeting": {"mode": settings.get("meeting_mode"), "calendar": channels.get("calendar") or {}, "upcoming": len(booked), "ready": await meetings_ready(db, ws_id),
                    "next": {"at": booked[0].get("start"), "lead_name": booked[0].get("lead_name") or "Lead"} if booked else None,
                    "needs_you": len(proposed), "reminder_hours": 24},
        "automations": [{"id": str(row["_id"]), "name": row.get("name") or "Automation", "enabled": bool(row.get("enabled")), "template": row.get("template") or "",
                         "trigger": row.get("trigger") or {}, "branch": automation_branch(row, states), "steps": row.get("steps") or [],
                         # Who works this automation's steps for a lead in its trigger stage (the same pick its runs record).
                         "agent": await automation_agent(db, ws_id, row, {"status": (row.get("trigger") or {}).get("stage") or "new"}, agents, crm_settings),
                         "stats": per.get(str(row["_id"]), {"waiting": 0, "done_today": 0, "needs_you": 0, "running": 0, "next_at": None, "steps": {}})}
                        for row in automations],
        "stages": [{"key": state["key"], "label": state.get("label") or state["key"]} for state in states],
        "stage_flow": {"rows": stages, "note": STAGE_NOTE},
        "email": {"mode": (channels.get("email") or {}).get("mode"), "sending_from": (channels.get("email") or {}).get("sending_from") or "",
                  "own": (channels.get("email") or {}).get("mode") in ("gmail", "smtp")},
    }


# ---------------------------------------------------------------- changing one upcoming step
async def move_step(db, ws_id, source, item_id, at=None, skip=False):
    """Move one upcoming step to another time, or skip it. Covers first calls / retries and automation steps;
    daily-plan steps keep their own PATCH /ai-ops/actions/{id}."""
    from ai_ops import utcnow
    now = utcnow()
    when = parse(at) if at else None
    if not skip:
        if not when:
            raise HTTPException(422, "Choose a time")
        if when < now - timedelta(minutes=1) or when > now + timedelta(days=30):
            raise HTTPException(422, "Choose a time in the next 30 days")
    if source == "first_call":
        if not ObjectId.is_valid(item_id):
            raise HTTPException(404, "Step not found")
        lead = await db.crm_leads.find_one({"_id": ObjectId(item_id), "workspace_id": ws_id, "qualification_call.status": "scheduled"})
        if not lead:
            raise HTTPException(404, "This call is no longer waiting")
        if skip:
            from plivo_calls import cancel_scheduled_qualification_call
            await cancel_scheduled_qualification_call(db, ws_id, item_id, cancelled_by="owner")
            return {"ok": True, "skipped": True}
        await db.crm_leads.update_one({"_id": lead["_id"], "qualification_call.status": "scheduled"},
                                      {"$set": {"qualification_call.scheduled_for": iso(when), "qualification_call.moved_by_owner": True, "updated_at": iso(now)}})
        return {"ok": True, "at": iso(when)}
    if source == "automation":
        run = await db.automation_runs.find_one({"_id": item_id, "workspace_id": ws_id, "status": "scheduled"})
        if not run:
            raise HTTPException(404, "This step is no longer waiting")
        update = {"status": "skipped", "detail": "Skipped by you.", "skip_reason": "owner", "finished_at": iso(now)} if skip else \
            {"run_at": iso(when), "moved_by_owner": True}
        await db.automation_runs.update_one({"_id": item_id, "status": "scheduled"}, {"$set": update})
        return {"ok": True, **({"skipped": True} if skip else {"at": iso(when)})}
    raise HTTPException(422, "This step cannot be changed here")


# ---------------------------------------------------------------- what passed through one box of the flow
RUN_STATE = {"scheduled": "upcoming", "needs_you": "needs_you", "running": "running", "calling": "running", "done": "done",
             "failed": "failed", "skipped": "skipped", "cancelled": "skipped"}


def session_row(row, names, rova, now=None):
    outcome = (row.get("engine_result") or {}).get("call_outcome")
    live = call_state(row, now or datetime.now(timezone.utc))
    running = live == "live"
    return {"lead_id": str(row.get("lead_id") or ""), "lead_name": names.get(str(row.get("lead_id")), "Lead"), "at": row.get("created_at"),
            "state": "running" if running else "failed" if live == "stuck" or row.get("status") == "failed" else "done",
            "text": "On the call now" if running else STUCK_TEXT if live == "stuck" else OUTCOME_TEXT.get(outcome) or ("Talked" if row.get("answered_at") else str(row.get("status") or "").replace("_", " ").capitalize()),
            "agent": (row.get("crew_agent") or rova or {}).get("agent_name") or ""}


async def node_runs(db, ws_id, ws, node, limit=40):
    """The real leads that went through one box of the flow, newest first: which lead, when, what happened, who did it."""
    rova = await calling_agent(db, ws_id)
    rows = []
    if node == "sources":
        leads = await db.crm_leads.find({"workspace_id": ws_id, "deleted_at": {"$in": [None, ""]}},
                                        {"field_values.full_name": 1, "full_name": 1, "created_at": 1, "source": 1, "workflow_kind": 1, "meta_lead_id": 1}
                                        ).sort("created_at", -1).to_list(limit)
        label = {"google_sheet": "Google Sheet", "website_chat": "Website chat", "booking": "Booking page", "landing_form": "Website form", "sarvam_inbound": "Called your number"}
        for lead in leads:
            where = "Meta ads" if lead.get("meta_lead_id") else label.get(lead.get("source")) or label.get(lead.get("workflow_kind")) or "Added by you"
            rows.append({"lead_id": str(lead["_id"]), "lead_name": lead_name(lead), "at": lead.get("created_at"), "state": "done", "text": f"New lead · {where}", "agent": ""})
    elif node == "calling":
        waiting = await db.crm_leads.find({"workspace_id": ws_id, "qualification_call.status": "scheduled", "deleted_at": {"$in": [None, ""]}},
                                          {"field_values.full_name": 1, "full_name": 1, "qualification_call": 1}).sort("qualification_call.scheduled_for", 1).to_list(limit)
        for lead in waiting:
            call = lead.get("qualification_call") or {}
            rows.append({"lead_id": str(lead["_id"]), "lead_name": lead_name(lead), "at": call.get("scheduled_for"), "state": "upcoming",
                         "text": first_call_text(call), "agent": rova.get("agent_name") or "", "source": "first_call", "id": str(lead["_id"])})
        sessions = await db.plivo_call_sessions.find({"workspace_id": ws_id}, {"lead_id": 1, "status": 1, "answered_at": 1, "created_at": 1, "updated_at": 1, "crew_agent": 1,
                                                                             "engine_result.call_outcome": 1}).sort("created_at", -1).to_list(limit)
        names = await lead_names(db, ws_id, [row.get("lead_id") for row in sessions])
        rows += [session_row(row, names, rova) for row in sessions]
    elif node == "qualify":
        leads = await db.crm_leads.find({"workspace_id": ws_id, "qualification_call.call_timestamp": {"$exists": True}, "deleted_at": {"$in": [None, ""]}},
                                        {"field_values.full_name": 1, "full_name": 1, "qualification_status": 1, "qualification_call.call_timestamp": 1,
                                         "qualification_call.engine_result.qualification_score": 1, "qualification_call.engine_result.qualification_reason": 1,
                                         "qualification_call.engine_result.disqualification_reason": 1}).sort("qualification_call.call_timestamp", -1).to_list(limit)
        for lead in leads:
            call = lead.get("qualification_call") or {}
            result = call.get("engine_result") or {}
            status = lead.get("qualification_status")
            score = result.get("qualification_score")
            why = result.get("qualification_reason") if status == "qualified" else result.get("disqualification_reason")
            rows.append({"lead_id": str(lead["_id"]), "lead_name": lead_name(lead), "at": call.get("call_timestamp"), "state": "done",
                         "text": " · ".join(part for part in ({"qualified": "Yes", "not_qualified": "No"}.get(status, "Not sure yet"),
                                                              f"score {score}" if score is not None else "", str(why or "")[:120]) if part),
                         "tone": {"qualified": "good", "not_qualified": "bad"}.get(status, ""), "agent": rova.get("agent_name") or ""})
    elif node == "meeting":
        meetings = await db.ai_ops_meetings.find({"workspace_id": ws_id}, {"lead_id": 1, "lead_name": 1, "status": 1, "start": 1, "created_at": 1}
                                                 ).sort("created_at", -1).to_list(limit)
        text = {"confirmed": "Booked", "link_sent": "Booking link sent", "booking": "Booking", "proposed": "Waiting for your yes", "needs_time": "Needs a time",
                "done": "Held", "no_show": "No-show", "cancelled": "Cancelled"}
        for row in meetings:
            status = row.get("status")
            rows.append({"lead_id": str(row.get("lead_id") or ""), "lead_name": row.get("lead_name") or "Lead", "at": row.get("start") or row.get("created_at"),
                         "state": "needs_you" if status in ("proposed", "needs_time") else "upcoming" if status in MEETING_OPEN else "done",
                         "text": text.get(status, str(status or "").replace("_", " ").capitalize()), "agent": ""})
    elif node.startswith("automation:") or node.startswith("step:"):
        parts = node.split(":")
        query = {"workspace_id": ws_id, "automation_id": parts[1]}
        if node.startswith("step:") and len(parts) > 2:
            query["step_id"] = parts[2]
        runs = await db.automation_runs.find(query).sort("run_at", -1).to_list(limit)
        names = await lead_names(db, ws_id, [row.get("lead_id") for row in runs])
        for row in runs:
            state = RUN_STATE.get(row.get("status"), "upcoming")
            rows.append({"lead_id": str(row.get("lead_id") or ""), "lead_name": row.get("lead_name") or names.get(str(row.get("lead_id")), "Lead"),
                         "at": row.get("finished_at") if state in ("done", "failed", "skipped") and row.get("finished_at") else row.get("run_at"),
                         "state": state, "text": " · ".join(part for part in (STEP_KIND_TEXT.get(row.get("kind"), "Step"), str(row.get("detail") or "")[:140]) if part),
                         "agent": row.get("agent_name") or "", "source": "automation", "id": str(row["_id"]), "editable": state == "upcoming"})
    else:
        raise HTTPException(404, "Unknown box")
    order = {"running": 0, "needs_you": 1, "upcoming": 2}
    upcoming = sorted((row for row in rows if row["state"] in order), key=lambda row: (order[row["state"]], str(row.get("at") or "")))
    past = sorted((row for row in rows if row["state"] not in order), key=lambda row: str(row.get("at") or ""), reverse=True)
    return {"node": node, "items": (upcoming + past)[:limit * 2]}


# ---------------------------------------------------------------- one lead's whole story
STAGE_SOURCE = {"ai_call": "after an AI call", "ai": "after an AI call", "ai_meeting": "after a meeting", "junk": "marked as junk",
                "ai_manager": "by the AI manager", "manual": "by hand", "kanban": "by hand on the board", "import": "on import"}


def stage_story(lead, sessions, meetings, labels):
    """Each stage move of one lead: from, to, when, who and why (newest last).

    The why comes from what happened at that moment: the call's result for a move after a call, the meeting for a
    move after a meeting, and the owner's lost reason for the latest move to Lost.
    """
    rows, history = [], [row for row in lead.get("stage_history") or [] if isinstance(row, dict) and row.get("to")]
    last_lost = max((index for index, row in enumerate(history) if row.get("to") == "lost"), default=-1)
    for index, row in enumerate(history):
        at, source, by = parse(row.get("at")), str(row.get("source") or ""), str(row.get("by") or "")
        why = ""
        if at and (source.startswith("ai_call") or source == "ai"):
            near = [s for s in sessions if parse(s.get("created_at")) and timedelta(0) <= at - parse(s.get("created_at")) <= timedelta(hours=6)]
            if near:
                result = near[-1].get("engine_result") or {}
                why = result.get("qualification_reason") or result.get("disqualification_reason") or result.get("summary") or \
                    OUTCOME_TEXT.get(result.get("call_outcome"), "")
        elif at and source == "ai_meeting":
            met = [m for m in meetings if parse(m.get("start")) and parse(m.get("start")) <= at]
            if met:
                why = "Meeting " + {"done": "held", "no_show": "missed by the lead", "cancelled": "cancelled"}.get(met[-1].get("status"), str(met[-1].get("status") or ""))
        if not why and index == last_lost and lead.get("lost_reason"):
            why = lead["lost_reason"]
        ai = source.startswith("ai") or by in ("AI", "AI Manager")
        rows.append({"at": iso(at) if at else row.get("at"), "from": row.get("from"), "to": row.get("to"),
                     "from_label": labels.get(row.get("from"), str(row.get("from") or "").replace("_", " ").title()) if row.get("from") else "",
                     "to_label": labels.get(row.get("to"), str(row.get("to") or "").replace("_", " ").title()),
                     "by": "AI" if ai else by or "Someone on your team", "how": STAGE_SOURCE.get(source, ""), "why": str(why or "")[:300]})
    return rows


async def lead_journey(db, ws_id, ws, lead_id):
    """Everything that happened to one lead and everything planned for it, oldest first, each with the agent that does it.
    Read from the lead itself (arrival, notes, stage changes, waiting call), its call sessions, automation runs, AI plan steps and meetings."""
    if not ObjectId.is_valid(lead_id):
        raise HTTPException(404, "Lead not found")
    lead = await db.crm_leads.find_one({"_id": ObjectId(lead_id), "workspace_id": ws_id})
    if not lead:
        raise HTTPException(404, "Lead not found")
    from ai_ops import utcnow
    from crm import ensure_crm_settings
    now = utcnow()
    sessions, runs, actions, meetings, automations, rova, crm_settings = await asyncio.gather(
        db.plivo_call_sessions.find({"workspace_id": ws_id, "lead_id": lead_id}).sort("created_at", 1).to_list(200),
        db.automation_runs.find({"workspace_id": ws_id, "lead_id": lead_id}).sort("run_at", 1).to_list(300),
        db.ai_ops_actions.find({"workspace_id": ws_id, "lead_id": lead_id}).sort("scheduled_for", 1).to_list(300),
        db.ai_ops_meetings.find({"workspace_id": ws_id, "lead_id": lead_id}).sort("created_at", 1).to_list(50),
        db.automations.find({"workspace_id": ws_id}, {"name": 1, "steps": 1}).to_list(100),
        calling_agent(db, ws_id), ensure_crm_settings(db, ws_id))
    labels = {state["key"]: state.get("label") or state["key"] for state in crm_settings.get("states") or []}
    steps = {(str(row["_id"]), step.get("id")): (row.get("name") or "Automation", step.get("label") or "") for row in automations for step in row.get("steps") or []}
    events = []

    def add(kind, at, state, title, text="", agent="", **extra):
        moment = parse(at)
        if moment:
            events.append({"kind": kind, "at": iso(moment), "state": state, "title": title, "text": str(text or "")[:400],
                           "agent": agent or "", **extra})

    where = {"google_sheet": "Google Sheet", "website_chat": "Website chat", "booking": "Booking page", "landing_form": "Website form", "sarvam_inbound": "Called your number"}
    add("start", lead.get("created_at"), "done", "Lead arrived",
        "Meta ads" if lead.get("meta_lead_id") else where.get(lead.get("source")) or where.get(lead.get("workflow_kind")) or "Added by hand", stage="new")
    for row in sessions:
        result = row.get("engine_result") or {}
        outcome = result.get("call_outcome")
        live = call_state(row, now)
        summary = result.get("call_summary") or result.get("summary") or ""
        add("call", row.get("created_at"), "running" if live == "live" else "failed" if live == "stuck" or row.get("status") == "failed" else "done",
            "AI call" + (f" · {OUTCOME_TEXT.get(outcome)}" if OUTCOME_TEXT.get(outcome) else " · Talked" if row.get("answered_at") else f" · {STUCK_TEXT}" if live == "stuck" else ""),
            summary, (row.get("crew_agent") or rova).get("agent_name"), duration=row.get("duration"),
            recording=((row.get("callbacks") or {}).get("recording_url") or row.get("recording_url") or ""), node="calling")
    call = lead.get("qualification_call") or {}
    if call.get("status") == "scheduled":
        add("call", call.get("scheduled_for"), "upcoming", "Call back" if call.get("trigger_mode") == "callback" else "Call again" if call.get("trigger_mode") == "retry" else "First call",
            first_call_text(call), rova.get("agent_name"), source="first_call", id=lead_id, editable=True, node="calling")
    if lead.get("qualification_status") in ("qualified", "not_qualified") and call.get("call_timestamp"):
        result = call.get("engine_result") or {}
        yes = lead["qualification_status"] == "qualified"
        add("qualify", call.get("call_timestamp"), "done", "Qualified" if yes else "Not qualified",
            " · ".join(part for part in (f"Score {result.get('qualification_score')}" if result.get("qualification_score") is not None else "",
                                         result.get("qualification_reason") if yes else result.get("disqualification_reason")) if part),
            rova.get("agent_name"), tone="good" if yes else "bad", node="qualify")
    for note in lead.get("lead_notes") or []:
        if note.get("kind") in ("ai_call", "qualification_engine") or note.get("call_key"):
            continue   # calls come from their sessions above
        source = note.get("source") or ""
        kind = "email" if source == "email" or "email" in source else "whatsapp" if "whatsapp" in source else "note"
        add(kind, note.get("created_at"), "done", {"email": "Email", "whatsapp": "WhatsApp", "note": "Note"}[kind] + (f" · {note['author']}" if note.get("author") and kind == "note" else ""),
            note.get("summary") or note.get("body"), note.get("agent_name") or "")
    for row in stage_story(lead, sessions, meetings, labels):
        add("stage", row["at"], "done", f"Moved to {row['to_label']}",
            " · ".join(part for part in (f"From {row['from_label']}" if row["from_label"] else "", f"by {row['by']}" + (f" {row['how']}" if row["how"] else ""), row["why"]) if part),
            stage=row["to"])
    for row in runs:
        state = RUN_STATE.get(row.get("status"), "upcoming")
        name, label = steps.get((row.get("automation_id"), row.get("step_id")), ("Automation", ""))
        add(row.get("kind") or "email", row.get("finished_at") if state in ("done", "failed", "skipped") and row.get("finished_at") else row.get("run_at"), state,
            f"{STEP_KIND_TEXT.get(row.get('kind'), 'Step')}{f' · {label}' if label else ''}", " · ".join(part for part in (name, row.get("detail")) if part),
            row.get("agent_name"), source="automation", id=str(row["_id"]), editable=state == "upcoming", node=f"step:{row.get('automation_id')}:{row.get('step_id')}")
    for row in actions:
        status = row.get("status")
        state = action_state(row, now)
        detail = row.get("purpose_label") or row.get("reason") or ""
        if row.get("call_outcome"):
            detail = " · ".join(part for part in (detail, OUTCOME_TEXT.get(row["call_outcome"], "")) if part)
        add(row.get("kind") or "task", row.get("completed_at") if state in ("done", "failed", "skipped") and row.get("completed_at") else row.get("scheduled_for") or row.get("created_at"),
            state, f"{STEP_KIND_TEXT.get(row.get('kind'), 'Step')} · AI plan", detail, row.get("agent_name"), source="action", id=str(row["_id"]),
            editable=state in ("upcoming", "needs_you") and status in ACTION_PLANNED, approvable=status == "awaiting_approval")
    for row in meetings:
        status = row.get("status")
        add("meeting", row.get("start") or row.get("created_at"), "needs_you" if status in ("proposed", "needs_time") else "upcoming" if status in MEETING_OPEN and parse(row.get("start")) and parse(row.get("start")) > now else "done",
            "Meeting", {"proposed": "Waiting for your yes", "needs_time": "Needs a time", "confirmed": "Booked", "done": "Held", "no_show": "No-show", "cancelled": "Cancelled"}.get(status, str(status or "")),
            "", node="meeting", join=row.get("join_url") or row.get("meet_link") or "")
    events.sort(key=lambda row: str(row["at"]))
    for index, row in enumerate(events):
        row["n"] = index
    return {"lead_id": lead_id, "lead_name": lead_name(lead), "stage": labels.get(lead.get("status"), lead.get("status") or "New"), "now": iso(now), "events": events,
            "stages": stage_story(lead, sessions, meetings, labels),
            "counts": {state: sum(row["state"] == state for row in events) for state in ("done", "running", "upcoming", "needs_you", "failed", "skipped")}}


# ---------------------------------------------------------------- API
async def access(request, ws_id):
    from ai_agents import access as owner_access
    return await owner_access(request, ws_id)


@router.get("/flow")
async def get_flow(ws_id: str, request: Request):
    db, _, ws = await access(request, ws_id)
    return await flow(db, ws_id, ws)


@router.get("/feed")
async def get_feed(ws_id: str, request: Request, days: int = Query(default=7, ge=1, le=30)):
    db, _, ws = await access(request, ws_id)
    return await feed(db, ws_id, ws, days)


@router.get("/runs")
async def get_node_runs(ws_id: str, request: Request, node: str = Query(..., max_length=120)):
    db, _, ws = await access(request, ws_id)
    return await node_runs(db, ws_id, ws, node)


@router.get("/leads/{lead_id}/journey")
async def get_lead_journey(ws_id: str, lead_id: str, request: Request):
    db, _, ws = await access(request, ws_id)
    return await lead_journey(db, ws_id, ws, lead_id)


@router.get("/questions")
async def get_questions(ws_id: str, request: Request, status: str = Query(default="open", pattern="^(open|answered|dismissed|all)$")):
    from agent_questions import listing
    db, _, _ = await access(request, ws_id)
    return await listing(db, ws_id, status)


@router.post("/questions/{question_id}/answer")
async def answer_question(ws_id: str, question_id: str, request: Request, body: dict = Body(...)):
    from agent_questions import answer
    db, _, _ = await access(request, ws_id)
    return await answer(db, ws_id, question_id, body.get("answer"))


@router.post("/questions/{question_id}/dismiss")
async def dismiss_question(ws_id: str, question_id: str, request: Request):
    from agent_questions import dismiss
    db, _, _ = await access(request, ws_id)
    return await dismiss(db, ws_id, question_id)


@router.post("/steps/{source}/{item_id}")
async def change_step(ws_id: str, source: str, item_id: str, request: Request, body: dict = Body(...)):
    db, _, _ = await access(request, ws_id)
    return await move_step(db, ws_id, source, item_id, at=body.get("at"), skip=bool(body.get("skip")))


async def meetings_ready(db, ws_id):
    from connectors import meetings_ready as ready
    return await ready(db, ws_id)


# ---------------------------------------------------------------- one agent's page
async def agent_page(db, ws_id, ws, agent_id):
    """Everything one agent's page shows: who it is, its playbook, the jobs it does in the flow, and its work."""
    from agent_playbook import build
    from ai_agents import channel_status, kind_of, one_agent, stage_list, agent_view
    from crm import ensure_crm_settings
    from managed_voice import first_call_questions
    agent = await one_agent(db, ws_id, agent_id)
    the_flow, the_feed, channels, crm_settings = await asyncio.gather(flow(db, ws_id, ws), feed(db, ws_id, ws, 7), channel_status(db, ws_id, ws), ensure_crm_settings(db, ws_id))
    kind = kind_of(agent)
    calling = the_flow["calling"]
    view = agent_view(agent, channels, stage_list(crm_settings.get("states")))
    playbook = build(ws, agent, kind=kind, questions=first_call_questions(ws), max_attempts=calling.get("max_attempts"),
                     meetings=bool(the_flow.get("meeting", {}).get("ready", True)))
    jobs = []
    if agent.get("role") == "first_call":
        jobs.append({"key": "first_call", "title": "Calls every new lead", "kind": "call",
                     "detail": {"manual": "Only when you press Call", "scheduled": f"At {calling['window']['start']} each morning"}.get(calling["mode"])
                     or (f"Within {max(1, round(calling['delay_seconds'] / 60))} min" if calling["delay_seconds"] >= 60 else "Right away")
                     + f", {calling['window']['start']}–{calling['window']['end']}", "waiting": calling["waiting"], "next_at": (calling.get("next") or {}).get("at")})
        jobs.append({"key": "retries", "title": "Calls again when nobody answers", "kind": "call",
                     "detail": f"Up to {calling.get('max_attempts') or 5} tries, after " + ", ".join(f"{h:g} h" for h in calling["retry_hours"][:3]) + "…"})
    for row in the_flow["automations"]:
        if (row.get("agent") or {}).get("agent_id") == str(agent["_id"]):
            stats = row["stats"]
            jobs.append({"key": f"automation:{row['id']}", "title": row["name"], "kind": "automation", "automation_id": row["id"], "enabled": row["enabled"],
                         "detail": f"{len([step for step in row['steps'] if not step.get('parent')])} steps", "waiting": stats["waiting"], "next_at": stats["next_at"]})
    mine = [entry for entry in the_feed["items"] if entry["agent"].get("id") == str(agent["_id"])]
    counts = {}
    for entry in mine:
        counts[entry["state"]] = counts.get(entry["state"], 0) + 1
    voice = calling["voice"] if kind == "calling" else None
    return {"agent": view, "playbook": playbook, "jobs": jobs, "work": {"items": mine[:120], "counts": counts}, "voice": voice}


class PlaybookEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section: str
    text: str | None = Field(default=None, max_length=2000)          # None or "" puts the pre-built text back
    questions: list[str] | None = Field(default=None, max_length=12)  # only with section "questions"


async def save_playbook(db, ws_id, ws, agent_id, body):
    from agent_playbook import EDITABLE
    from ai_agents import one_agent
    from ai_ops import utcnow
    agent = await one_agent(db, ws_id, agent_id)
    if body.section == "questions":
        if agent.get("role") != "first_call":
            raise HTTPException(422, "Only the calling agent asks first-call questions")
        questions = [" ".join(str(item).split())[:200] for item in body.questions or [] if str(item).strip()]
        # The same list the first call reads (managed_voice.first_call_questions) and onboarding writes.
        await db.workspaces.update_one({"_id": ObjectId(ws_id)}, {"$set": {"quick_start.questions": questions}})
    elif body.section in EDITABLE:
        text = str(body.text or "").strip()
        change = {"$set": {f"playbook_edits.{body.section}": text, "updated_at": utcnow()}} if text else {"$unset": {f"playbook_edits.{body.section}": ""}, "$set": {"updated_at": utcnow()}}
        await db.ai_agents.update_one({"_id": agent["_id"], "workspace_id": ws_id}, change)
    else:
        raise HTTPException(422, "This part of the playbook comes from the Business brain; change it there")
    ws = await db.workspaces.find_one({"_id": ObjectId(ws_id)}) or ws
    return await agent_page(db, ws_id, ws, agent_id)


@router.get("/agents/{agent_id}")
async def get_agent_page(ws_id: str, agent_id: str, request: Request):
    db, _, ws = await access(request, ws_id)
    return await agent_page(db, ws_id, ws, agent_id)


@router.put("/agents/{agent_id}/playbook")
async def put_playbook(ws_id: str, agent_id: str, request: Request, body: PlaybookEdit):
    db, _, ws = await access(request, ws_id)
    return await save_playbook(db, ws_id, ws, agent_id, body)
