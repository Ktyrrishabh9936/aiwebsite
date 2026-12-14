"""Read-only CRM reporting and human review of existing qualification results."""
import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from crm import db_from, lead_query, require_workspace_access
from models import now_iso
from plivo_calls import is_junk_lead, lead_phone_from_doc, parse_iso_datetime, session_counts_as_call_attempt

router = APIRouter(prefix="/workspaces/{ws_id}/crm", tags=["CRM performance"])


def oid(value):
    if not ObjectId.is_valid(value):
        raise HTTPException(422, "Invalid identifier")
    return ObjectId(value)


def qualification_source(lead):
    q = lead.get("qualification_call") or {}
    return {"call_uuid": q.get("call_uuid"), "session_id": q.get("session_id"),
            "engine_result": q.get("engine_result") or {},
            "structured_qualification": q.get("structured_qualification") or {},
            "qualification_status": q.get("qualification_status"),
            "qualification_data": lead.get("qualification_data") or {}}


def has_qualification(source):
    return bool(source["engine_result"] or source["structured_qualification"] or source["qualification_data"])


def source_version(source):
    return hashlib.sha256(json.dumps(source, sort_keys=True, default=str, separators=(",", ":")).encode()).hexdigest()


def review_state(lead):
    source = qualification_source(lead)
    saved = lead.get("qualification_review") or {}
    current = saved.get("source_version") == source_version(source)
    review = {k: saved.get(k) for k in ("status", "reviewed_by", "reviewed_by_name", "reviewed_at", "note", "incorrect_fields")} if current else {}
    return {"has_qualification": has_qualification(source), "source_version": source_version(source),
            "source": source, "stale": bool(saved) and not current,
            "review": {"status": "not_reviewed", "note": "", "incorrect_fields": [], **review}}


class ReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["not_reviewed", "correct", "incorrect"]
    source_version: str = Field(min_length=64, max_length=64)
    note: str = Field(default="", max_length=4000)
    incorrect_fields: list[str] = Field(default_factory=list, max_length=50)


async def owned_lead(ws_id, lead_id, request):
    oid(ws_id)
    user, _ = await require_workspace_access(request, ws_id)
    lead = await db_from(request).crm_leads.find_one({"workspace_id": ws_id, "_id": oid(lead_id)})
    if not lead:
        raise HTTPException(404, "Lead not found")
    return user, lead


@router.get("/leads/{lead_id}/qualification-review")
async def get_review(ws_id: str, lead_id: str, request: Request):
    _, lead = await owned_lead(ws_id, lead_id, request)
    return review_state(lead)


@router.put("/leads/{lead_id}/qualification-review")
async def save_review(ws_id: str, lead_id: str, request: Request, body: ReviewInput):
    user, lead = await owned_lead(ws_id, lead_id, request)
    state = review_state(lead)
    if not state["has_qualification"]:
        raise HTTPException(409, "This lead has no AI qualification to review")
    if body.source_version != state["source_version"]:
        raise HTTPException(409, "The AI qualification changed. Reload the review before saving.")
    source = state["source"]
    facts = source["engine_result"].get("qualification_data") or source["structured_qualification"] or source["qualification_data"]
    fields = sorted(set(body.incorrect_fields))
    if any(field not in facts for field in fields):
        raise HTTPException(422, "Incorrect fields must belong to the displayed qualification facts")
    if fields and body.status != "incorrect":
        raise HTTPException(422, "Only an Incorrect review can mark incorrect fields")
    now = now_iso()
    review = {"status": body.status, "note": body.note.strip(), "incorrect_fields": fields,
              "reviewed_by": str(user["_id"]), "reviewed_by_name": user.get("name") or "Workspace user",
              "reviewed_at": now, "source_version": state["source_version"]}
    # Both writes are atomic on the lead. A concurrent webhook or review cannot be overwritten.
    query = {"_id": lead["_id"], "workspace_id": ws_id,
             "qualification_call": lead.get("qualification_call"),
             "qualification_data": lead.get("qualification_data"),
             "qualification_review": lead.get("qualification_review")}
    audit = {**review, "type": "qualification_review", "created_at": now,
             "label": f"AI qualification review: {state['review']['status']} → {body.status}",
             "previous_status": state["review"]["status"], "new_status": body.status,
             "previous_review": lead.get("qualification_review"), "source": source}
    result = await db_from(request).crm_leads.update_one(query, {
        "$set": {"qualification_review": review, "updated_at": now},
        "$push": {"timeline": audit}})
    if not result.matched_count:
        raise HTTPException(409, "The lead changed while saving. Reload the review and try again.")
    return review_state({**lead, "qualification_review": review})


def date_bounds(start, end, zone_name="UTC"):
    try:
        zone = ZoneInfo(zone_name)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, "Choose a valid application timezone")
    end = end or datetime.now(zone).date()
    start = start or end - timedelta(days=29)
    if start > end:
        raise HTTPException(422, "Start date must be on or before end date")
    if end == date.max:
        raise HTTPException(422, "End date is out of range")
    return (datetime.combine(start, datetime.min.time(), zone).astimezone(timezone.utc),
            datetime.combine(end + timedelta(days=1), datetime.min.time(), zone).astimezone(timezone.utc))


def performance_pipeline(ws_id, start, end, status=None, sales_agent_id=None):
    match = lead_query(ws_id, exclude_test=True)
    match["created_at"] = {"$gte": start.isoformat(), "$lt": end.isoformat()}
    if status:
        match["status"] = status
    if sales_agent_id:
        match["sales_assignment.sales_agent_id"] = sales_agent_id
    pipeline = [{"$match": match}, {"$project": {key: 1 for key in (
        "created_at", "status", "lead_status", "customer_status", "converted_at", "do_not_call", "phone", "field_values.phone", "is_test_lead",
        "qualification_call.call_uuid", "qualification_call.session_id", "qualification_call.engine_result",
        "qualification_call.structured_qualification", "qualification_call.qualification_status",
        "qualification_call.qualification_category", "qualification_call.qualification_profile_id",
        "qualification_call.call_timestamp", "qualification_call.created_at", "qualification_call.status",
        "qualification_call.duration", "qualification_data", "qualification_review", "qualification_profile_id",
        "next_action", "source", "stage_history", "opportunity.total_minor", "opportunity.currency")}}]
    # Existing workspace/lead indexes support these joins. No provider payloads or transcripts leave Mongo.
    projections = {
        "plivo_call_sessions": ("provider", "provider_identifiers", "provider_call_id", "call_uuid", "started_at", "created_at", "status", "call_status", "duration", "answered_at", "engine_result", "profile_id"),
        "crm_call_logs": ("provider", "provider_call_id", "created_at", "profile_id", "result", "call_result.duration_seconds", "call_result.call_status", "call_result.answered_at", "call_result.terminal"),
        "tasks": ("action_type", "status"),
    }
    for collection, fields in projections.items():
        extra = {"kind": "qualification_engine"} if collection == "crm_call_logs" else {"source": "qualification_engine", "status": {"$in": ["pending", "running"]}} if collection == "tasks" else {}
        pipeline.append({"$lookup": {"from": collection, "let": {"lead": {"$toString": "$_id"}},
            "pipeline": [{"$match": {"workspace_id": ws_id, **extra, "$expr": {"$eq": ["$lead_id", "$$lead"]}}},
                         {"$project": {key: 1 for key in fields}}], "as": collection}})
    return pipeline


def in_period(value, start, end):
    parsed = parse_iso_datetime(value)
    return parsed is not None and start <= parsed < end


def canonical_calls(lead):
    """Count a session once, merging its decision log; callbacks are never additional calls."""
    calls, aliases = [], {}
    for session in lead.get("plivo_call_sessions", []):
        if not session_counts_as_call_attempt(session):
            continue
        provider = session.get("provider") or "plivo"
        item = {"created_at": session.get("created_at"), "status": session.get("call_status") or session.get("status"),
                "duration": session.get("duration"), "answered_at": session.get("answered_at"),
                "result": session.get("engine_result") or {},
                "profile_id": session.get("profile_id")}
        calls.append(item)
        for ident in [str(session["_id"]), session.get("provider_call_id"), session.get("call_uuid"), *(session.get("provider_identifiers") or {}).values()]:
            if ident and isinstance(ident, str):
                aliases[(provider, ident)] = item
    for log in lead.get("crm_call_logs", []):
        key = (log.get("provider") or "plivo", log.get("provider_call_id") or str(log["_id"]))
        item = aliases.get(key)
        if item is None:
            item = {"created_at": log.get("created_at")}
            calls.append(item)
            aliases[key] = item
        call = log.get("call_result") or {}
        for field, value in {"status": call.get("call_status"), "duration": call.get("duration_seconds"),
                             "answered_at": call.get("answered_at"), "result": log.get("result"),
                             "terminal": call.get("terminal"), "profile_id": log.get("profile_id")}.items():
            if value is not None:
                item[field] = value
    # Legacy leads may predate sessions/history. Use only their latest recorded call, never invent past attempts.
    q = lead.get("qualification_call") or {}
    if not calls and q.get("call_uuid"):
        calls.append({"created_at": q.get("call_timestamp") or q.get("created_at"), "status": q.get("status"),
                      "duration": q.get("duration"), "result": q.get("engine_result") or {},
                      "profile_id": q.get("qualification_profile_id")})
    return calls


ANSWERED_OUTCOMES = {"CONNECTED", "CALLBACK_REQUESTED", "DND_REQUESTED", "DROPPED_CALL", "WRONG_NUMBER"}
ANSWERED_STATUSES = {"answered", "in-progress", "completed"}


def call_answered(outcome, status, answered_at=None):
    """One rule for "the lead picked up", shared by the calls tile and the role table so the two never disagree."""
    if outcome:
        return outcome in ANSWERED_OUTCOMES
    return bool(answered_at) or str(status or "").lower().replace("_", "-") in ANSWERED_STATUSES


def rate(numerator, denominator):
    return round(100 * numerator / denominator, 1) if denominator else None


SALES_STAGE_KEYS = {
    "demo_meeting": {"demo", "demo_meeting", "demo_scheduled", "meeting", "meeting_scheduled", "site_visit", "visit_scheduled"},
    "proposal": {"proposal", "proposal_sent", "quote", "quote_sent", "quotation", "quotation_sent"},
    "payment_issues": {"payment_issue", "payment_issues", "payment_pending", "payment_failed", "payment_overdue", "payment_problem"},
}


class PerformanceTotals:
    def __init__(self):
        self.funnel = {k: 0 for k in ("total_leads", "eligible_leads", "leads_attempted")}
        self.calling = {k: 0 for k in ("calls_attempted", "connected", "no_answer", "busy", "failed", "completed_conversations")}
        self.qualification = {k: 0 for k in ("qualified", "disqualified", "follow_up_required", "completed", "ai_results")}
        self.reviews = {k: 0 for k in ("reviewed", "correct", "incorrect", "not_reviewed")}
        self.sales = {k: 0 for k in ("total_leads", "junk", "not_qualified", "converted", "demo_meeting", "proposal", "payment_issues")}
        self.sales_trend = {}
        self.sales_stages = {}
        self.duration_sum = 0
        self.duration_count = 0
        self.sources = {}                 # lead source -> leads and how many of them qualified
        self.first_response = []          # seconds from the lead arriving to the first call
        self.won_value_minor = 0
        self.stage_seconds = {}           # stage -> time leads spent in it before moving on (needs stage_history)
        # One bucket per lead, so the shares add up to 100%: junk, qualified, not a fit, asked for a follow-up, no result yet.
        self.outcomes = {k: 0 for k in ("qualified", "not_fit", "follow_up", "junk", "no_result")}

    def add(self, lead, start, end, profile_id=None, zone_name="UTC"):
        if lead.get("is_test_lead") is True:
            return
        q = lead.get("qualification_call") or {}
        calls = [call for call in canonical_calls(lead) if in_period(call.get("created_at"), start, end)]
        current_profile = q.get("qualification_profile_id") or lead.get("qualification_profile_id")
        if profile_id and current_profile != profile_id and not any(c.get("profile_id") == profile_id for c in calls):
            return
        calls = [c for c in calls if not profile_id or c.get("profile_id") == profile_id]
        self.funnel["total_leads"] += 1
        self.sales["total_leads"] += 1
        lead_status = str(lead.get("lead_status") or "").upper()
        qualification = q.get("engine_result") or {}
        junk = lead_status == "JUNK" or qualification.get("lead_status") == "JUNK" or is_junk_lead(lead)
        self.sales["junk"] += junk
        self.sales["not_qualified"] += not junk and (
            lead_status == "UNQUALIFIED" or qualification.get("lead_status") == "UNQUALIFIED"
            or q.get("qualification_status") == "not_qualified"
        )
        converted = lead.get("status") == "won" or lead.get("customer_status") == "customer" or bool(lead.get("converted_at"))
        self.sales["converted"] += converted
        if converted:
            try:
                self.won_value_minor += max(0, int((lead.get("opportunity") or {}).get("total_minor") or 0))
            except (TypeError, ValueError):
                pass
        good = lead_status in {"QUALIFIED", "SALES_READY"} or qualification.get("lead_status") in {"QUALIFIED", "SALES_READY"} or q.get("qualification_status") == "qualified"
        bucket = self.sources.setdefault(str(lead.get("source") or "manual"), {"leads": 0, "qualified": 0, "won": 0})
        bucket["leads"] += 1
        bucket["qualified"] += bool(good) and not junk   # the same rule as the Qualified row of the outcome table
        bucket["won"] += bool(converted)
        not_fit = lead_status == "UNQUALIFIED" or qualification.get("lead_status") == "UNQUALIFIED" or q.get("qualification_status") == "not_qualified"
        wants_follow_up = qualification.get("next_action") in {"FOLLOW_UP", "CALLBACK", "RETRY_CALL"} or qualification.get("lead_status") == "PARTIALLY_QUALIFIED"
        self.outcomes["junk" if junk else "qualified" if good else "not_fit" if not_fit else "follow_up" if wants_follow_up else "no_result"] += 1
        arrived = parse_iso_datetime(lead.get("created_at"))
        first = min((moment for moment in (parse_iso_datetime(call.get("created_at")) for call in canonical_calls(lead)) if moment), default=None)
        if arrived and first and first >= arrived:
            self.first_response.append((first - arrived).total_seconds())
        entered = arrived
        for move in lead.get("stage_history") or []:
            moved = parse_iso_datetime((move or {}).get("at")) if isinstance(move, dict) else None
            if moved and entered and moved >= entered and move.get("from"):
                spent = self.stage_seconds.setdefault(str(move["from"]), [0, 0])
                spent[0] += (moved - entered).total_seconds()
                spent[1] += 1
            entered = moved or entered
        stage = str(lead.get("status") or "new")
        self.sales_stages[stage] = self.sales_stages.get(stage, 0) + 1
        for metric, keys in SALES_STAGE_KEYS.items():
            self.sales[metric] += stage in keys
        created = parse_iso_datetime(lead.get("created_at"))
        day = created.astimezone(ZoneInfo(zone_name)).date().isoformat() if created else ""
        if day:
            bucket = self.sales_trend.setdefault(day, {"date": day, "leads": 0, "converted": 0})
            bucket["leads"] += 1
            bucket["converted"] += converted
        if lead_phone_from_doc(lead) and not lead.get("do_not_call") and lead.get("lead_status") != "JUNK" and not is_junk_lead(lead):
            self.funnel["eligible_leads"] += 1
        self.funnel["leads_attempted"] += bool(calls)
        for call in calls:
            self.calling["calls_attempted"] += 1
            outcome = (call.get("result") or {}).get("call_outcome", "")
            status = str(call.get("status") or "").lower().replace("_", "-")
            connected = call_answered(outcome, status, call.get("answered_at"))
            self.calling["connected"] += connected
            self.calling["no_answer"] += outcome in {"NO_ANSWER", "SWITCHED_OFF", "UNREACHABLE"} if outcome else status in {"no-answer", "unanswered", "timeout"}
            self.calling["busy"] += outcome == "BUSY" if outcome else status == "busy"
            self.calling["failed"] += outcome in {"TECHNICAL_ISSUE", "INVALID_NUMBER"} if outcome else status in {"failed", "error", "cancelled", "canceled"}
            completed = connected and outcome != "DROPPED_CALL" and call.get("terminal", True) and (status == "completed" or outcome in {"CONNECTED", "CALLBACK_REQUESTED", "DND_REQUESTED"})
            self.calling["completed_conversations"] += completed
            try:
                duration = float(call.get("duration"))
                if completed and 0 <= duration < float("inf"):
                    self.duration_sum += duration
                    self.duration_count += 1
            except (TypeError, ValueError):
                pass
        # Qualification/review describe the latest saved result, not old results from another profile.
        if profile_id and current_profile != profile_id:
            return
        source = qualification_source(lead)
        if not has_qualification(source):
            return
        self.qualification["ai_results"] += 1
        result = source["engine_result"]
        status = result.get("lead_status")
        qualified = status in {"QUALIFIED", "SALES_READY"} or not status and q.get("qualification_status") == "qualified"
        disqualified = status in {"UNQUALIFIED", "JUNK"} or not status and q.get("qualification_status") == "not_qualified"
        self.qualification["qualified"] += qualified
        self.qualification["disqualified"] += disqualified
        self.qualification["completed"] += qualified or disqualified
        follow_up = result.get("next_action") in {"FOLLOW_UP", "CALLBACK", "RETRY_CALL"} or status == "PARTIALLY_QUALIFIED" or any(t.get("action_type") in {"FOLLOW_UP", "CALLBACK", "RETRY_CALL"} for t in lead.get("tasks", []))
        self.qualification["follow_up_required"] += follow_up
        review = review_state(lead)["review"]["status"]
        self.reviews[review if review in {"correct", "incorrect"} else "not_reviewed"] += 1

    def output(self):
        self.reviews["reviewed"] = self.reviews["correct"] + self.reviews["incorrect"]
        self.reviews["accuracy"] = rate(self.reviews["correct"], self.reviews["reviewed"])
        self.calling["connection_rate"] = rate(self.calling["connected"], self.calling["calls_attempted"])
        self.calling["average_duration_seconds"] = round(self.duration_sum / self.duration_count, 1) if self.duration_count else None
        self.qualification["completion_rate"] = rate(self.qualification["completed"], self.qualification["ai_results"])
        self.sales["junk_rate"] = rate(self.sales["junk"], self.sales["total_leads"])
        self.sales["not_qualified_rate"] = rate(self.sales["not_qualified"], self.sales["total_leads"])
        self.sales["conversion_rate"] = rate(self.sales["converted"], self.sales["total_leads"])
        self.sales["trend"] = [self.sales_trend[day] for day in sorted(self.sales_trend)]
        self.sales["stages"] = [{"key": key, "count": count} for key, count in sorted(self.sales_stages.items())]
        self.sales["won_value_minor"] = self.won_value_minor
        self.sales["first_response_seconds"] = round(sum(self.first_response) / len(self.first_response)) if self.first_response else None
        self.sales["first_response_sample"] = len(self.first_response)
        sources = [{"source": key, "leads": row["leads"], "qualified": row["qualified"], "won": row["won"], "qualified_rate": rate(row["qualified"], row["leads"])}
                   for key, row in sorted(self.sources.items(), key=lambda item: -item[1]["leads"])]
        stage_days = [{"key": key, "days": round(total / count / 86400, 1), "moves": count} for key, (total, count) in self.stage_seconds.items() if count]
        return {"funnel": self.funnel, "calling": self.calling, "qualification": self.qualification, "reviews": self.reviews, "sales": self.sales,
                "sources": sources, "outcomes": self.outcomes, "stage_days": sorted(stage_days, key=lambda row: -row["days"])}


@router.get("/performance")
async def performance(ws_id: str, request: Request, start: date | None = None, end: date | None = None,
                      profile_id: str | None = None, status: str | None = Query(default=None, max_length=100),
                      sales_agent_id: str | None = Query(default=None, max_length=40)):
    oid(ws_id)
    await require_workspace_access(request, ws_id)
    db = db_from(request)
    if profile_id and not await db.qualification_profiles.find_one({"workspace_id": ws_id, "_id": oid(profile_id)}):
        raise HTTPException(404, "Qualification profile not found")
    zone_name = request.headers.get("X-App-Timezone", "UTC")
    lower, upper = date_bounds(start, end, zone_name)
    totals = PerformanceTotals()
    if sales_agent_id and not ObjectId.is_valid(sales_agent_id):
        raise HTTPException(422, "Choose a valid sales agent")
    async for lead in db.crm_leads.aggregate(performance_pipeline(ws_id, lower, upper, status, sales_agent_id)):
        totals.add(lead, lower, upper, profile_id, zone_name)
    zone = ZoneInfo(zone_name)
    return {**totals.output(), "filters": {"start": lower.astimezone(zone).date().isoformat(), "end": (upper.astimezone(zone) - timedelta(days=1)).date().isoformat(),
            "profile_id": profile_id, "status": status, "sales_agent_id": sales_agent_id}, "timezone": zone_name, "date_basis": "lead_cohort_utc" if zone_name == "UTC" else "lead_cohort_application_timezone"}


ROLE_ORDER = ("first_call", "follow_up", "proposal", "customer_care", "custom")


def role_rows(actions, sessions):
    """Work per agent role from stored AI actions, plus the calls placed outside the daily plan (the automatic first call)."""
    from ai_ops import OPEN   # the action states that still wait to run
    rows = {}

    def row(role):
        return rows.setdefault(role, {"role": role, "planned": 0, "done": 0, "failed": 0, "skipped": 0, "waiting": 0,
                                      "calls_placed": 0, "calls_answered": 0, "emails_sent": 0})

    def picked_up(session):
        return call_answered((session.get("engine_result") or {}).get("call_outcome"), session.get("call_status") or session.get("status"), session.get("answered_at"))

    answered_sessions = {str(session.get("_id")) for session in sessions if picked_up(session)}
    linked = set()
    for action in actions:
        if not action.get("agent_id"):
            continue   # a task for the owner, not an agent's work
        entry = row(action.get("agent_role") or "custom")
        status = action.get("status")
        entry["planned"] += 1
        entry["done"] += status == "done"
        entry["failed"] += status == "failed"
        entry["skipped"] += status in {"skipped", "cancelled"}
        entry["waiting"] += status in OPEN
        if action.get("call_session_id"):
            linked.add(str(action["call_session_id"]))
        if action.get("kind") == "call" and (status in {"done", "in_progress"} or action.get("call_session_id")):
            entry["calls_placed"] += 1
            outcome = action.get("call_outcome")
            entry["calls_answered"] += outcome in ANSWERED_OUTCOMES if outcome else str(action.get("call_session_id") or "") in answered_sessions
        entry["emails_sent"] += action.get("kind") == "email" and status == "done"
    for session in sessions:
        if str(session.get("_id")) in linked or not session_counts_as_call_attempt(session):
            continue
        entry = row("first_call")
        entry["planned"] += 1
        entry["done"] += 1
        entry["calls_placed"] += 1
        entry["calls_answered"] += picked_up(session)
    return [rows[role] for role in ROLE_ORDER if role in rows] + [value for key, value in rows.items() if key not in ROLE_ORDER]


@router.get("/performance/roles")
async def performance_roles(ws_id: str, request: Request, start: date | None = None, end: date | None = None):
    """What each AI role did in a period, by the day the work was planned or the call was placed. Read-only."""
    oid(ws_id)
    await require_workspace_access(request, ws_id)
    db = db_from(request)
    zone_name = request.headers.get("X-App-Timezone", "UTC")
    lower, upper = date_bounds(start, end, zone_name)
    window = {"$gte": lower.isoformat(), "$lt": upper.isoformat()}
    actions = await db.ai_ops_actions.find({"workspace_id": ws_id, "created_at": window, "agent_id": {"$exists": True}},
                                           {"agent_id": 1, "agent_role": 1, "kind": 1, "status": 1, "call_outcome": 1, "call_session_id": 1}).to_list(20000)
    sessions = await db.plivo_call_sessions.find({"workspace_id": ws_id, "created_at": window},
                                                 {"answered_at": 1, "status": 1, "call_status": 1, "engine_result.call_outcome": 1, "provider_identifiers": 1, "provider_call_id": 1, "call_uuid": 1,
                                                  "started_at": 1, "created_at": 1}).to_list(20000)
    zone = ZoneInfo(zone_name)
    return {"roles": role_rows(actions, sessions),
            "filters": {"start": lower.astimezone(zone).date().isoformat(), "end": (upper.astimezone(zone) - timedelta(days=1)).date().isoformat()}}
