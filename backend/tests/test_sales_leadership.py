import asyncio
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from bson import ObjectId
from fastapi import HTTPException
from pydantic import ValidationError
import pytest
import sales_leadership as sales

NOW = datetime(2026, 10, 9, 9, tzinfo=timezone.utc)
WS, LEAD = ObjectId(), ObjectId()
PROFILE = {"organisation": "Studio", "offerings": "Consulting", "ideal_customer": "Agencies",
           "team_capacity": "Two salespeople", "monthly_revenue_target": 200000,
           "business_stage": "existing", "offer_confidence": "validated", "timezone": "UTC"}


def test_conversation_resumes_and_preserves_existing_sales_context():
    ws = {"_id": WS, "name": "Studio", "sales_profile": PROFILE,
          "sales_conversation": {"draft": {"monthly_sales_budget": 5000}, "messages": [{"role": "user", "content": "5000"}], "revision": 3}}
    state = sales.conversation_state(ws)
    assert state["draft"]["offerings"] == "Consulting"
    assert state["draft"]["monthly_sales_budget"] == 5000
    assert state["question"]["field"] == "lead_sources"
    assert state["revision"] == 3
    assert not state["ready"]


def test_polishing_keeps_numbers_and_never_refuses_an_answer(monkeypatch):
    import llm_service
    generated = AsyncMock(return_value={"value": 200000})
    monkeypatch.setattr(llm_service, "generate_json", generated)
    ws = {"_id": WS, "currency": "INR"}
    assert asyncio.run(sales.polish_sales_answer(ws, "monthly_revenue_target", "2 lakh", {})) == {"monthly_revenue_target": 200000}
    # A target that is not one number is kept in the owner's words, not refused.
    generated.return_value = {"value": None}
    loose = asyncio.run(sales.polish_sales_answer(ws, "monthly_revenue_target", "grow steadily every month", {}))
    assert loose == {"monthly_revenue_target": None, "revenue_target_note": "grow steadily every month"}
    # The model failing still saves the answer as typed.
    generated.side_effect = TimeoutError()
    assert asyncio.run(sales.polish_sales_answer(ws, "offerings", "Websites and SEO", {})) == {"offerings": "Websites and SEO"}
    assert asyncio.run(sales.polish_sales_answer(ws, "monthly_sales_budget", "about 50k", {})) == {"monthly_sales_budget": 50000}
    generated.side_effect = None
    # Extra details are added to the notes.
    generated.return_value = {"value": "Small agencies", "extra_context": "They also run a podcast"}
    more = asyncio.run(sales.polish_sales_answer(ws, "ideal_customer", "agencies, btw we run a podcast", {"notes": "Earlier note"}))
    assert more == {"ideal_customer": "Small agencies", "notes": "Earlier note\n\nThey also run a podcast"}


def test_free_words_for_stage_and_offer_are_kept():
    assert sales.SalesProfile(business_stage="We already have sales activity").business_stage == "existing"
    assert sales.SalesProfile(business_stage="Starting from scratch").business_stage == "starting"
    assert sales.SalesProfile(business_stage="Franchise of a parent brand").business_stage == "Franchise of a parent brand"
    assert sales.SalesProfile(offer_confidence="We are still testing whether people buy").offer_confidence == "testing"
    assert sales.SalesProfile(offer_confidence="Customers buy consistently").offer_confidence == "validated"
    assert sales.SalesProfile().monthly_revenue_target is None


def test_number_answered_in_words_is_not_asked_again():
    ws = {"_id": WS, "name": "Studio", "sales_profile": PROFILE,
          "sales_conversation": {"draft": {"monthly_revenue_target": None, "revenue_target_note": "Double last year"}, "answered": ["monthly_revenue_target"], "revision": 1}}
    assert sales.conversation_state(ws)["question"]["field"] != "monthly_revenue_target"


def test_owner_can_edit_strategy_sections(monkeypatch):
    async def run():
        ws = {"_id": WS, "sales_strategy": {"strategy_summary": "Old", "months": [{"month_number": 1}]}}
        db = SimpleNamespace(workspaces=AsyncMock())
        monkeypatch.setattr(sales, "access", AsyncMock(return_value=(db, ws)))
        body = sales.StrategyEdit(strategy_summary="Focus on referrals", sections=[{"title": "Pricing rules", "body": "Never discount over 10%"}, {"title": "", "body": ""}])
        result = await sales.edit_strategy(str(WS), None, body)
        assert result["months"] == [{"month_number": 1}]
        assert result["sections"] == [{"title": "Pricing rules", "body": "Never discount over 10%"}]
        update = db.workspaces.update_one.call_args.args[1]["$set"]
        assert update["strategy_summary"] == "Focus on referrals"
    asyncio.run(run())


def test_chat_persists_draft_without_changing_profile_and_rejects_stale_answers(monkeypatch):
    async def run():
        ws = {"_id": WS, "name": "Studio"}
        db = SimpleNamespace(workspaces=AsyncMock())
        db.workspaces.update_one.return_value = SimpleNamespace(matched_count=1)
        monkeypatch.setattr(sales, "access", AsyncMock(return_value=(db, ws)))
        monkeypatch.setattr(sales, "polish_sales_answer", AsyncMock(return_value={"offerings": "Website design for local businesses"}))
        body = sales.SalesAnswer(answer="we build websites", field="offerings", revision=0)
        result = await sales.answer_sales_conversation(str(WS), None, body)
        assert result["draft"]["offerings"] == "Website design for local businesses"
        assert result["question"]["field"] == "ideal_customer"
        query, update = db.workspaces.update_one.call_args.args
        assert query["sales_conversation"] == {"$exists": False}
        assert "sales_profile" not in update["$set"]
        ws["sales_conversation"] = {"draft": result["draft"], "messages": result["messages"], "revision": 1}
        with pytest.raises(HTTPException) as stale:
            await sales.answer_sales_conversation(str(WS), None, body)
        assert stale.value.status_code == 409
    asyncio.run(run())


def lead(**updates):
    return {"_id": LEAD, "workspace_id": str(WS), "field_values": {"full_name": "Sarah"}, "status": "proposal",
            "updated_at": (NOW-timedelta(days=9)).isoformat(), "sales_assignment": {"sales_agent_id": "owner", "sales_agent_name": "Priya"}, **updates}


def matches(row, query):
    for key, expected in query.items():
        value = row.get(key)
        if isinstance(expected, dict):
            if "$in" in expected and value not in expected["$in"]: return False
            if "$ne" in expected and value == expected["$ne"]: return False
            if "$exists" in expected and (key in row) != expected["$exists"]: return False
        elif value != expected: return False
    return True


class Cursor:
    def __init__(self, rows): self.rows = rows
    def sort(self, *args): return self
    async def to_list(self, limit): return deepcopy(self.rows[:limit])


class Collection:
    def __init__(self, rows=()): self.rows = deepcopy(list(rows)); self.writes = 0
    def find(self, query, projection=None): return Cursor([row for row in self.rows if matches(row, query)])
    async def count_documents(self, query): return len([row for row in self.rows if matches(row, query)])
    async def find_one(self, query): return next((deepcopy(row) for row in self.rows if matches(row, query)), None)
    async def update_one(self, query, update, upsert=False):
        self.writes += 1
        row = next((r for r in self.rows if matches(r, query)), None)
        if row is None and upsert:
            self.rows.append({**query, **update.get("$setOnInsert", {})}); return SimpleNamespace(matched_count=0)
        if row is not None: row.update(update.get("$set", {}))
        return SimpleNamespace(matched_count=int(row is not None))


def database(leads=(), tasks=()):
    return SimpleNamespace(crm_leads=Collection(leads), tasks=Collection(tasks), crm_sales_people=Collection(),
                           catalog_items=Collection(), workspaces=Collection([{"_id": WS}]), notifications=Collection())


def test_stage_thresholds_and_future_commitments():
    row = lead()
    assert any(s["code"] == "stale" for s in sales.lead_insight(row, [], {}, NOW)["signals"])
    profile = {"stage_stale_days": {"proposal": 12}}
    assert not sales.lead_insight(row, [], profile, NOW)["signals"]
    task = {"_id": ObjectId(), "lead_id": str(LEAD), "status": "pending", "scheduled_time": (NOW+timedelta(days=2)).isoformat(), "source": "crm_reminder"}
    assert not sales.lead_insight(row, [task], {}, NOW)["signals"]


def test_overdue_work_is_surfaced_without_duplicate_qualification():
    row = lead(qualification_call={"status": "scheduled"})
    task = {"_id": ObjectId(), "lead_id": str(LEAD), "status": "pending", "scheduled_time": (NOW-timedelta(days=1)).isoformat()}
    codes = [s["code"] for s in sales.lead_insight(row, [task], {}, NOW)["signals"]]
    assert codes == ["overdue_followup", "qualification_pending"]


@pytest.mark.parametrize("updates", [{"status": "won"}, {"customer_status": "customer"}, {"deleted_at": NOW.isoformat()}, {"qualification_call": {"qualification_category": "junk"}}])
def test_closed_and_junk_leads_are_not_sales_risks(updates):
    insight = sales.lead_insight(lead(**updates), [], {}, NOW)
    assert insight["closed"] and not insight["signals"]


def test_snapshot_does_not_invent_pipeline_value_or_modify_crm():
    async def run():
        db = database([lead(field_values={"full_name": "Sarah", "budget": 500000})])
        ws = {"_id": WS, "sales_profile": PROFILE}
        report = await sales.snapshot(db, ws, NOW)
        assert report["known_pipeline_value"] is None
        assert report["unpriced_opportunities"] == 1
        ws["sales_profile"] = {**PROFILE, "opportunity_value_field": "deal_value"}
        db.crm_leads.rows[0]["field_values"]["deal_value"] = "150000"
        report = await sales.snapshot(db, ws, NOW)
        assert report["known_pipeline_value"] == "150000"
        assert db.crm_leads.writes == 0
    asyncio.run(run())


def test_test_leads_do_not_inflate_the_sales_briefing():
    async def run():
        db = database([lead(is_test_lead=True)])
        report = await sales.snapshot(db, {"_id": WS, "sales_profile": PROFILE}, NOW)
        assert report["total_leads"] == 0
        assert not report["priorities"]
    asyncio.run(run())


def test_sales_task_creation_is_idempotent_and_preserves_existing_followups():
    async def run():
        db = database([lead()])
        ws = {"_id": WS, "sales_profile": PROFILE}
        report = await sales.snapshot(db, ws, NOW)
        await sales.synchronise_tasks(db, ws, report)
        await sales.synchronise_tasks(db, ws, report)
        assert len(db.tasks.rows) == 1
        task = db.tasks.rows[0]
        assert task["source"] == "sales_manager" and task["requires_approval"]
        assert db.crm_leads.writes == 0
        reminder = {"_id": ObjectId(), "workspace_id": str(WS), "lead_id": str(LEAD), "status": "pending", "source": "qualification_engine"}
        db = database([lead()], [reminder])
        await sales.synchronise_tasks(db, ws, report)
        assert db.tasks.rows == [reminder]
    asyncio.run(run())


def test_completed_evidence_is_not_recreated_and_closed_lead_tasks_are_cancelled():
    async def run():
        db = database([lead()]); ws = {"_id": WS, "sales_profile": PROFILE}
        report = await sales.snapshot(db, ws, NOW)
        await sales.synchronise_tasks(db, ws, report)
        db.tasks.rows[0]["status"] = "done"
        await sales.synchronise_tasks(db, ws, report)
        assert len(db.tasks.rows) == 1 and db.tasks.rows[0]["status"] == "done"
        db.tasks.rows[0]["status"] = "pending"; db.crm_leads.rows[0]["status"] = "won"
        await sales.synchronise_tasks(db, ws, await sales.snapshot(db, ws, NOW))
        assert db.tasks.rows[0]["status"] == "cancelled"
    asyncio.run(run())


def test_morning_review_is_once_per_local_day():
    async def run():
        db = database([lead()]); ws = {"_id": WS, "sales_profile": {**PROFILE, "timezone": "Asia/Kolkata", "morning_hour": 8}}
        await sales.morning_review(db, ws, datetime(2026,10,9,1,tzinfo=timezone.utc))
        assert not db.notifications.rows
        await sales.morning_review(db, ws, NOW)
        await sales.morning_review(db, ws, NOW)
        assert len(db.notifications.rows) == 1
        assert len(db.tasks.rows) == 1
    asyncio.run(run())


def test_profile_and_outcome_validation():
    assert "voice_setup" not in sales.SalesProfile(**PROFILE).model_dump()
    with pytest.raises(ValidationError): sales.SalesProfile(**{**PROFILE, "timezone": "invalid"})
    with pytest.raises(ValidationError): sales.SalesProfile(**{**PROFILE, "stage_stale_days": {"proposal": 0}})
    with pytest.raises(ValidationError): sales.Outcome(outcome="   ")


def test_strategy_requires_setup_and_never_deletes_tasks(monkeypatch):
    import agents
    model = AsyncMock(return_value={"strategy_summary": "Improve proposal conversion", "months": [{"month_number": 1, "goal": "Recover stalled proposals"}]})
    monkeypatch.setattr(agents, "build_roadmap", model)
    monkeypatch.setattr(sales, "plan_numbers", AsyncMock(return_value={}))
    async def run():
        db = database([lead()]); ws = {"_id": WS, "brain_status": "ready", "model_id": "test"}
        with pytest.raises(HTTPException): await sales.sales_strategy(db, ws)
        ws["sales_profile"] = PROFILE
        await sales.sales_strategy(db, ws)
        context = model.call_args.args[1]["sales_context"]
        assert context["organisation"]["monthly_revenue_target"] == 200000
        assert context["live_sales"]["total_leads"] == 1
        assert not hasattr(db.tasks, "delete_many")
    asyncio.run(run())


def test_endpoints_reject_non_owner_before_reading_sales_data(monkeypatch):
    async def denied(*args): raise HTTPException(403, "Forbidden")
    monkeypatch.setattr(sales, "get_current_user_and_workspace", denied)
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=database())))
    with pytest.raises(HTTPException) as exc: asyncio.run(sales.briefing(str(WS), request))
    assert exc.value.status_code == 403
