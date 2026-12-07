"""Lead plans: a plan after each conversation, the owner's approval, and a different brief for every call."""
import asyncio
import time
from datetime import timedelta
from unittest.mock import AsyncMock

import httpx
import pytest
from bson import ObjectId
from fastapi import HTTPException

import ai_agents
import ai_ops
import ai_ops_meetings as meetings
import lead_plans
import llm_service  # noqa: F401  loads backend/.env before fixtures set test keys
import managed_voice as mv
from tests.test_ai_agents import request_for
from tests.test_ai_ops import NOW, finished_call, iso, world  # noqa: F401
from tests.test_managed_voice import OWN, PROFILE, USER, environment  # noqa: F401
from tests.test_qualification_integration import isolated, seed
from voice_config import save_config
from voice_providers import SarvamVoiceProvider

PLAN = {"insight": "Ready to buy once the price is clear.", "signals": ["Asked for a demo"], "risks": ["Comparing two vendors"],
        "learned": ["Needs 20 seats", "Decision by month end"], "goal": "Book the demo",
        "steps": [{"agent": "follow_up", "channel": "email", "after_hours": 2, "purpose": "Send the recap.", "email_subject": "Recap of our call",
                   "email_body": "Hi Asha,\n\nThank you for your time today. Here is a short recap of what we discussed.\n\nStudio"},
                  {"agent": "proposal", "channel": "call", "after_hours": 3, "purpose": "Walk through pricing for 20 seats.",
                   "talking_points": ["Confirm 20 seats", "Explain the annual price", "Ask for a decision date"]}]}
NO_REQUESTS = {"meeting_requested": False, "preferred_time": None, "preferred_time_text": "", "meeting_topic": "", "requests_for_admin": []}


@pytest.fixture
def journey(world, monkeypatch):  # noqa: F811
    """The daily-run world with lead plans on (review mode) and a model that answers by question."""
    answers = {"plan": PLAN, "requests": NO_REQUESTS, "decision": {"decision": "unclear"}}

    async def model(model_id, system, prompt, **kwargs):
        key = "plan" if system.startswith("You are Orbit") else "decision" if "phoned a business owner" in system else "requests"
        if isinstance(answers[key], Exception):
            raise answers[key]
        return answers[key]

    world.model.side_effect = model
    monkeypatch.setattr(lead_plans, "LINK_HOURS", 24 * 3650)  # the tests run on a fixed date
    asyncio.run(world.db.workspaces.update_one({"_id": ObjectId(world.ws_id)}, {
        "$set": {"ai_ops.plan_approval": "review", "ai_ops.plans_since": iso(days=1), "ai_ops.next_run_at": (NOW + timedelta(days=5)).isoformat()},
        "$unset": {"ai_ops.lead_plans": ""}}))
    world.answers = answers
    return world


def isolated_result(run):
    box = {}

    async def keep(db):
        box["value"] = await run(db)
    asyncio.run(isolated(keep))
    return box["value"]


def token_in(mail):
    return mail["html"].split("/approve?t=")[1].split('"')[0]


async def workspace(world):  # noqa: F811
    return await world.db.workspaces.find_one({"_id": ObjectId(world.ws_id)})


# ------------------------------------------------------------ the plan after a call
def test_a_connected_call_gets_an_insight_and_a_plan_that_waits_for_the_owner(journey):
    target = finished_call(journey, next_action="")

    async def scenario():
        summary = await ai_ops.tick(journey.db, now=NOW, budget_seconds=60)
        again = await ai_ops.tick(journey.db, now=NOW + timedelta(minutes=1), budget_seconds=60)
        return (summary, again, await journey.db.lead_plans.find({}).to_list(10), await journey.db.crm_leads.find_one({"_id": target["_id"]}),
                await journey.db.ai_ops_actions.find({}).to_list(10), await journey.db.notifications.find({}).to_list(10))

    summary, again, plans, lead, actions, notes = asyncio.run(scenario())
    assert summary["lead_plans"] == 1 and again["lead_plans"] == 0 and len(plans) == 1  # one plan per call, never twice
    plan = plans[0]
    assert plan["status"] == "pending" and plan["source"] == "ai" and plan["goal"] == "Book the demo"
    email_step, call_step = plan["steps"]
    assert email_step["channel"] == "email" and email_step["agent_name"] == "Follow-up Agent" and email_step["subject"] == "Recap of our call"
    assert call_step["channel"] == "call" and call_step["agent_role"] == "proposal" and call_step["talking_points"][0] == "Confirm 20 seats"
    assert call_step["after_hours"] == lead_plans.MIN_HOURS_AFTER_CALL  # the model asked for 3 hours: never the same day
    # Pulse: the insight is stored on the lead
    assert lead["ai_insights"][-1]["text"] == "Ready to buy once the price is clear." and lead["ai_insights"][-1]["signals"] == ["Asked for a demo"]
    # nothing runs before approval; the owner is asked in the app and by email
    assert actions == [] and journey.calls == []
    assert notes[0]["kind"] == "approval" and "Asha Rao" in notes[0]["title"]
    mail = journey.sent[-1]
    assert mail["to"] == "owner@example.com" and "Approve the plan for Asha Rao" in mail["subject"] and "/approve?t=" in mail["html"]


def test_rules_write_the_plan_when_the_model_is_down_and_lost_leads_get_none(journey):
    journey.answers["plan"] = RuntimeError("model offline")
    target = finished_call(journey, next_action="")

    async def scenario():
        ws = await workspace(journey)
        plan = await lead_plans.write_plan(journey.db, ws, await journey.db.crm_leads.find_one({"_id": target["_id"]}), NOW)
        lost = await lead_plans.write_plan(journey.db, ws, {**journey.leads["lost"], "last_call_at": iso(minutes=2)}, NOW)
        return plan, lost

    plan, lost = asyncio.run(scenario())
    assert plan["source"] == "rules" and plan["status"] == "pending" and [s["channel"] for s in plan["steps"]] == ["email", "call"]
    assert plan["steps"][1]["after_hours"] >= lead_plans.MIN_HOURS_AFTER_CALL and lost is None


def test_approving_from_the_email_link_queues_the_steps_once_and_each_call_gets_its_own_brief(journey):
    target = finished_call(journey, next_action="")

    async def scenario():
        await ai_ops.tick(journey.db, now=NOW, budget_seconds=60)
        token = token_in(journey.sent[-1])
        request = request_for(journey.db)
        shown = await lead_plans.emailed_request(token, request)
        with pytest.raises(HTTPException) as forged:
            await lead_plans.emailed_request(token[:-4] + "abcd", request)
        result = await lead_plans.approve_from_email(token, request, lead_plans.Decision())
        with pytest.raises(HTTPException) as reused:
            await lead_plans.approve_from_email(token, request, lead_plans.Decision())
        queued = await journey.db.ai_ops_actions.find({}).sort("scheduled_for", 1).to_list(10)
        early = await ai_ops.tick(journey.db, now=NOW + timedelta(minutes=30), budget_seconds=60)
        early["calls"] = len(journey.calls)
        # tomorrow's daily plan must not throw the approved steps away
        await ai_ops.start_run(journey.db, await workspace(journey), NOW + timedelta(hours=1))
        await ai_ops.execute_due(journey.db, NOW + timedelta(hours=3), time.monotonic() + 60, [journey.ws_id])
        await ai_ops.execute_due(journey.db, NOW + timedelta(hours=25), time.monotonic() + 60, [journey.ws_id])
        return shown, forged.value.status_code, result, reused.value.status_code, queued, early, await journey.db.ai_ops_actions.find({"source": "lead_plan"}).to_list(10)

    shown, forged, result, reused, queued, early, final = asyncio.run(scenario())
    assert shown["kind"] == "lead_plan" and shown["open"] and shown["lead_name"] == "Asha Rao" and len(shown["steps"]) == 2
    assert forged == 410 and reused == 409 and result["approved"] == 2 and result["status"] == "approved"
    email, call = queued
    assert (email["kind"], email["status"], email["source"], email["run_id"]) == ("email", "scheduled", "lead_plan", None)
    assert ai_ops.parse(email["scheduled_for"]) == NOW + timedelta(hours=2)
    assert (call["kind"], call["purpose"], call["agent_name"]) == ("call", "proposal_call", "Proposal Agent")
    assert ai_ops.parse(call["scheduled_for"]) == NOW + timedelta(hours=23)  # 20 hours later is 06:30: it waits for calling hours (09:30)
    assert early["actions"] == 0 and early["calls"] == 0  # nothing before its time
    by_kind = {a["kind"]: a for a in final}
    assert by_kind["email"]["status"] == "done" and by_kind["call"]["status"] == "in_progress"
    assert journey.calls == [{"lead_id": str(target["_id"]), "request": None, "auto": False, "raise_on_error": False}]
    brief = journey.briefs[-1]
    assert brief["first_call"] is False and brief["purpose"] == "proposal_call" and brief["agent_name"] == "Proposal Agent"
    for expected in ("You are calling as the Proposal Agent", "Walk through pricing for 20 seats.", "- Explain the annual price", "Goal for this lead: Book the demo",
                     "- Needs 20 seats", "Do not repeat questions that are already answered"):
        assert expected in brief["text"]


def test_the_owner_can_remove_a_step_reject_a_plan_and_a_new_call_replaces_the_old_plan(journey, monkeypatch):
    target = finished_call(journey, next_action="")

    async def scenario():
        await ai_ops.tick(journey.db, now=NOW, budget_seconds=60)
        ws = await workspace(journey)
        first = await journey.db.lead_plans.find_one({})
        monkeypatch.setattr(lead_plans, "access", AsyncMock(return_value=(journey.db, {"email": "owner@example.com"}, ws)))
        edited = await lead_plans.edit_plan(journey.ws_id, str(first["_id"]), None, lead_plans.PlanEdit(steps=[lead_plans.StepEdit(id="s2", talking_points=["Offer the pilot"])]))
        approved = await lead_plans.approve_in_app(journey.ws_id, str(first["_id"]), None, lead_plans.Decision(skip=["s1"]))
        with pytest.raises(HTTPException) as twice:
            await lead_plans.approve(journey.db, ws, first, "owner", "app", NOW)
        shown = await lead_plans.lead_journey(journey.ws_id, str(target["_id"]), None)
        # the lead is spoken to again before the planned call: the old plan and its queued call are replaced
        later = NOW + timedelta(hours=5)
        await journey.db.crm_leads.update_one({"_id": target["_id"]}, {"$set": {"last_call_at": later.isoformat(), "last_call_outcome": "CONNECTED"}})
        await ai_ops.tick(journey.db, now=later, budget_seconds=60)
        plans = await journey.db.lead_plans.find({}).sort("created_at", 1).to_list(10)
        old_call = await journey.db.ai_ops_actions.find_one({"payload.plan_id": str(first["_id"])})
        rejected = await lead_plans.reject_in_app(journey.ws_id, str(plans[-1]["_id"]), None, lead_plans.Decision(reason="I will call them myself"))
        return edited, approved, twice.value.status_code, shown, plans, old_call, rejected, await journey.db.ai_ops_actions.find({}).to_list(10)

    edited, approved, twice, shown, plans, old_call, rejected, actions = asyncio.run(scenario())
    assert edited["steps"][1]["talking_points"] == ["Offer the pilot"]
    assert [s["status"] for s in approved["steps"]] == ["removed", "scheduled"] and twice == 409
    assert shown["plan"]["status"] == "approved" and shown["insights"][0]["text"] and shown["mode"] == "review"
    assert [p["status"] for p in plans] == ["superseded", "pending"] and old_call["status"] == "superseded"
    assert rejected["status"] == "rejected" and len(actions) == 1 and journey.calls == []


def test_autonomy_set_to_automatic_releases_the_plan_without_asking(journey):
    finished_call(journey, next_action="")

    async def scenario():
        await journey.db.workspaces.update_one({"_id": ObjectId(journey.ws_id)}, {"$set": {"ai_ops.plan_approval": "auto"}})
        before = len(journey.sent)
        await ai_ops.tick(journey.db, now=NOW, budget_seconds=60)
        return before, await journey.db.lead_plans.find_one({}), await journey.db.ai_ops_actions.find({"source": "lead_plan"}).to_list(10)

    before, plan, actions = asyncio.run(scenario())
    assert lead_plans.plan_settings({"ai_ops": {"enabled": True, "plan_approval": "auto"}})["lead_plans"] == "auto"
    assert lead_plans.plan_settings({"ai_ops": {"enabled": False, "plan_approval": "auto"}})["lead_plans"] == "review"
    assert plan["status"] == "approved" and plan["approval"]["via"] == "auto" and len(actions) == 2 and len(journey.sent) == before


def test_without_the_daily_run_plans_still_work_but_old_calls_and_switched_off_plans_are_left_alone(journey):
    target = finished_call(journey, next_action="")

    async def scenario():
        await journey.db.workspaces.update_one({"_id": ObjectId(journey.ws_id)}, {"$set": {"ai_ops.enabled": False}, "$unset": {"ai_ops.plans_since": ""}})
        # the first tick after the deploy only stamps the workspace: the call made before it gets no plan
        first = await ai_ops.tick(journey.db, now=NOW, budget_seconds=60)
        stamped = (await workspace(journey))["ai_ops"]["plans_since"]
        none_yet = await journey.db.lead_plans.count_documents({})
        later = NOW + timedelta(minutes=30)
        await journey.db.crm_leads.update_one({"_id": target["_id"]}, {"$set": {"last_call_at": (later - timedelta(minutes=2)).isoformat()}})
        await ai_ops.tick(journey.db, now=later, budget_seconds=60)
        plan = await journey.db.lead_plans.find_one({})
        await lead_plans.approve(journey.db, await workspace(journey), plan, "owner@example.com", "app", later)
        await ai_ops.execute_due(journey.db, later + timedelta(hours=26), time.monotonic() + 60, [journey.ws_id])
        placed = len(journey.calls)
        await journey.db.workspaces.update_one({"_id": ObjectId(journey.ws_id)}, {"$set": {"ai_ops.lead_plans": "off"}})
        await journey.db.crm_leads.update_one({"_id": target["_id"]}, {"$set": {"last_call_at": (later + timedelta(hours=30)).isoformat()}})
        off = await ai_ops.tick(journey.db, now=later + timedelta(hours=31), budget_seconds=60)
        return first, stamped, none_yet, plan, placed, off, await journey.db.lead_plans.count_documents({})

    first, stamped, none_yet, plan, placed, off, total = asyncio.run(scenario())
    assert stamped == NOW.isoformat() and none_yet == 0 and first.get("lead_plans", 0) == 0
    assert plan["status"] == "pending" and placed == 1 and journey.briefs[-1]["first_call"] is False
    assert off["calls_processed"] == 0 and total == 1


# ------------------------------------------------------------ meetings
def test_a_meeting_request_reaches_the_owner_at_once_and_one_tap_confirms_it(journey):
    target = finished_call(journey)
    journey.answers["requests"] = {"meeting_requested": True, "preferred_time": "2026-11-19T15:00", "preferred_time_text": "Thursday at 3 pm",
                                   "meeting_topic": "Product demo", "requests_for_admin": []}

    async def scenario():
        await journey.db.workspaces.update_one({"_id": ObjectId(journey.ws_id)}, {"$set": {"ai_ops.meeting_mode": "admin_first"}})
        await ai_ops.process_finished_calls(journey.db, NOW, time.monotonic() + 60, [journey.ws_id])
        proposed = await journey.db.ai_ops_meetings.find_one({})
        mail = next(m for m in journey.sent if m["subject"].startswith("Meeting requested"))
        notes = await journey.db.notifications.find({}).to_list(10)
        request = request_for(journey.db)
        shown = await lead_plans.emailed_request(token_in(mail), request)
        before = len(journey.sent)
        done = await lead_plans.approve_from_email(token_in(mail), request, lead_plans.Decision())
        with pytest.raises(HTTPException) as reused:
            await lead_plans.approve_from_email(token_in(mail), request, lead_plans.Decision())
        return proposed, mail, notes, shown, done, reused.value.status_code, journey.sent[before:], await journey.db.ai_ops_meetings.find_one({})

    proposed, mail, notes, shown, done, reused, after, meeting = asyncio.run(scenario())
    assert proposed["status"] == "proposed" and proposed["link_jti"]
    assert "Confirm this time" in mail["html"] and any("asked for a meeting" in n["title"] for n in notes)
    assert shown["kind"] == "meeting" and shown["open"] and shown["start"] == proposed["start"]
    assert done["confirmed"] and done["status"] == "confirmed" and reused == 409
    assert meeting["status"] == "confirmed" and meeting["link_jti"] is None and meeting["history"][-1]["by"] == "email link"
    assert any(m["to"] == "asha@example.com" for m in after)  # the lead is sent the confirmed time


def test_where_the_daily_run_is_off_a_meeting_is_proposed_and_never_booked_on_its_own(journey):
    finished_call(journey)
    journey.answers["requests"] = {"meeting_requested": True, "preferred_time": "2026-11-19T15:00", "preferred_time_text": "Thursday at 3 pm",
                                   "meeting_topic": "Product demo", "requests_for_admin": []}

    async def scenario():
        await journey.db.workspaces.update_one({"_id": ObjectId(journey.ws_id)}, {"$set": {"ai_ops.enabled": False, "ai_ops.meeting_mode": "auto"}})
        await ai_ops.tick(journey.db, now=NOW, budget_seconds=60)
        return await journey.db.ai_ops_meetings.find_one({})

    meeting = asyncio.run(scenario())
    assert meeting["status"] == "proposed" and not meeting["lead_notified"]
    assert not any(m["to"] == "asha@example.com" for m in journey.sent)


# ------------------------------------------------------------ the approval call to the owner
def test_owner_calls_are_opt_in_and_a_yes_on_the_phone_approves_the_plan(journey):
    target = finished_call(journey, next_action="")
    journey.answers["decision"] = RuntimeError("model offline")  # plain words are the fallback

    async def scenario():
        await ai_ops.tick(journey.db, now=NOW, budget_seconds=60)
        ws, plan = await workspace(journey), await journey.db.lead_plans.find_one({})
        not_placed = await lead_plans.call_owner(journey.db, ws, "lead_plan", plan["_id"], target, "Approve?", NOW)
        record = {"_id": ObjectId(), "workspace_id": journey.ws_id, "kind": "lead_plan", "ref_id": str(plan["_id"]), "status": "calling"}
        await journey.db.owner_calls.insert_one(record)
        missed = {"status": "no_answer", "interaction_transcript": []}
        unanswered = await lead_plans.apply_owner_call(journey.db, record, missed, NOW)
        still = (await journey.db.lead_plans.find_one({}))["status"]
        second = {**record, "_id": ObjectId()}
        await journey.db.owner_calls.insert_one(second)
        spoken = {"status": "connected", "interaction_transcript": [{"role": "agent", "en_text": "Do you approve this plan, yes or no?"},
                                                                     {"role": "user", "en_text": "Yes, go ahead."}]}
        answered = await lead_plans.apply_owner_call(journey.db, second, spoken, NOW)
        replay = await lead_plans.apply_owner_call(journey.db, second, spoken, NOW)
        return not_placed, unanswered, still, answered, replay, await journey.db.lead_plans.find_one({})

    not_placed, unanswered, still, answered, replay, plan = asyncio.run(scenario())
    assert not_placed is None and await_count(journey) == 0  # off by default: no call is ever attempted
    assert unanswered["status"] == "no_answer" and still == "pending"
    assert answered["status"] == "approve" and replay["status"] == "already_processed"
    assert plan["status"] == "approved" and plan["approval"]["via"] == "phone call"


def await_count(world):  # noqa: F811
    return asyncio.run(world.db.owner_calls.count_documents({"status": "calling", "phone": {"$exists": True}}))


def test_owner_decision_needs_a_clear_answer():
    async def scenario(text):
        return await lead_plans.owner_decision({"_id": ObjectId()}, [{"role": "agent", "en_text": "yes or no?"}, {"role": "user", "en_text": text}], timeout=0.01)

    import llm_service as llm
    original, llm.generate_json = llm.generate_json, AsyncMock(side_effect=RuntimeError("offline"))
    try:
        assert asyncio.run(scenario("Haan theek hai, kar do")) == "approve"
        assert asyncio.run(scenario("No, not now")) == "reject"
        assert asyncio.run(scenario("Yes but no, wait")) == "unclear"
        assert asyncio.run(scenario("Who is this?")) == "unclear"
    finally:
        llm.generate_json = original


def test_the_owner_call_goes_to_the_owner_number_with_its_own_brief_and_result_address(monkeypatch):
    async def run(db):
        ws_id, lead_id, _ = await seed(db)
        await mv.activate_trial(db, ws_id, USER, PROFILE)
        await db.workspaces.update_one({"_id": ObjectId(ws_id)}, {"$set": {"name": "Acme Homes", "ai_ops": {"owner_calls": True, "owner_phone": "+919811112222"}}})
        ws = await db.workspaces.find_one({"_id": ObjectId(ws_id)})
        initiate = AsyncMock(return_value=httpx.Response(200, json={"attempt_id": "a"}))
        monkeypatch.setattr(SarvamVoiceProvider, "initiate_call", initiate)
        plan_id = ObjectId()
        record = await lead_plans.call_owner(db, ws, "lead_plan", plan_id, None, "I wrote a plan for Asha. Do you approve, yes or no?", NOW)
        again = await lead_plans.call_owner(db, ws, "lead_plan", plan_id, None, "Again?", NOW)
        night = await lead_plans.call_owner(db, ws, "lead_plan", ObjectId(), None, "Late", NOW + timedelta(hours=14))
        _, _, payload = initiate.await_args.args
        return ws_id, record, again, night, payload, initiate.await_count

    ws_id, record, again, night, payload, count = isolated_result(run)
    assert record["status"] == "calling" and again is None and night is None and count == 1  # one call per decision, only in calling hours
    variables = payload["app_config"]["agent_variables"]
    assert variables["lead_phone"] == "+919811112222" or payload.get("to_number") == "+919811112222" or "+919811112222" in str(payload)
    assert "OWNER of Acme Homes" in variables["agent_brief"] and "Do you approve, yes or no?" in variables["agent_brief"]
    assert "do not qualify them" in variables["lead_context"]
    assert payload["webhook_config"]["url"] == f"https://crm.example/api/ai-ops/owner-calls/{ws_id}/{record['_id']}/result"


# ------------------------------------------------------------ the brief reaches the voice provider
def placed_payload(monkeypatch):
    initiate = AsyncMock(return_value=httpx.Response(200, json={"attempt_id": "attempt-1"}))
    monkeypatch.setattr(SarvamVoiceProvider, "initiate_call", initiate)
    return initiate


FOLLOW_UP = {"name": "Follow-up Agent", "role": "follow_up", "instructions": "Offer a site visit this week."}


def test_trial_agent_first_call_asks_the_owner_questions_and_a_follow_up_call_is_told_something_else(monkeypatch):
    async def run(db, follow_up):
        ws, lead_id, _ = await seed(db)
        await db.workspaces.update_one({"_id": ObjectId(ws)}, {"$set": {"quick_start": {"questions": ["What is your budget?", "When do you want to move in?"]}}})
        await db.crm_leads.update_one({"_id": ObjectId(lead_id)}, {"$set": {"field_values.full_name": "Asha"}})
        await mv.activate_trial(db, ws, USER, PROFILE)
        initiate = placed_payload(monkeypatch)
        if follow_up:
            await db.crm_leads.update_one({"_id": ObjectId(lead_id)}, {"$set": {"communication_summary": {"latest_summary": "Wants a 3BHK, budget 1.2 Cr.", "answers": {"budget": "1.2 Cr"}}}})
            result = await lead_plans.start_agent_call(db, ws, lead_id, purpose="follow_up_call", reason="No next step was agreed.",
                                                       talking_points=["Offer two visit slots"], agent=FOLLOW_UP)
        else:
            from plivo_calls import start_qualification_call
            result = await start_qualification_call(db, ws, lead_id, None)
        session = await db.plivo_call_sessions.find_one({"_id": ObjectId(result["session_id"])})
        return initiate.await_args.args[2]["app_config"]["agent_variables"], session

    first, first_session = isolated_result(lambda db: run(db, False))
    assert "Ask budget first." in first["agent_brief"] and "What is your budget?" in first["agent_brief"] and "When do you want to move in?" in first["lead_context"]
    assert first_session["call_brief"]["questions"] == ["What is your budget?", "When do you want to move in?"] and first_session["call_brief"]["text"] == ""

    later, session = isolated_result(lambda db: run(db, True))
    brief = later["agent_brief"]
    assert "You are calling as the Follow-up Agent" in brief and "No next step was agreed." in brief and "- Offer two visit slots" in brief
    assert "Offer a site visit this week." in brief and "NOT a first qualification call" in brief and "Last conversation: Wants a 3BHK" in brief
    assert "What is your budget?" not in brief and "What is your budget?" not in later["lead_context"]  # never the first-call script again
    assert brief != first["agent_brief"] and "THIS CALL" in later["lead_context"]
    assert session["call_brief"]["purpose"] == "follow_up_call" and session["call_brief"]["agent_name"] == "Follow-up Agent"


def test_own_sarvam_agent_gets_the_brief_inside_the_lead_context(monkeypatch):
    async def run(db):
        ws, lead_id, _ = await seed(db)
        await save_config(db, ws, "sarvam", True, OWN, {"api_key": "own-key"})
        await mv.on_dedicated_connected(db, ws)
        initiate = placed_payload(monkeypatch)
        result = await lead_plans.start_agent_call(db, ws, lead_id, purpose="proposal_call", reason="Take them through the proposal.",
                                                   talking_points=["Handle the price objection"], agent={"name": "Proposal Agent", "role": "proposal"})
        assert result["status"] == "started", result
        return result, initiate.await_args.args[2]["app_config"]["agent_variables"]

    result, variables = isolated_result(run)
    assert result["status"] == "started" and "agent_brief" not in variables  # its prompt is fixed; the brief travels in the context
    context = variables["lead_context"]
    assert context.startswith("THIS CALL") and "You are calling as the Proposal Agent" in context and "- Handle the price objection" in context


def test_start_agent_call_refuses_quietly(monkeypatch):
    async def run(db):
        ws, lead_id, _ = await seed(db)
        missing = await lead_plans.start_agent_call(db, ws, str(ObjectId()), reason="x")
        await db.crm_leads.update_one({"_id": ObjectId(lead_id)}, {"$set": {"do_not_call": True}})
        refused = await lead_plans.start_agent_call(db, ws, lead_id, reason="x", agent=FOLLOW_UP)
        return missing, refused

    missing, refused = isolated_result(run)
    assert missing["status"] == "skipped" and refused["status"] in {"skipped", "failed"}


def test_settings_need_a_valid_owner_number_before_calls_can_be_switched_on(journey, monkeypatch):
    async def scenario():
        ws = await workspace(journey)
        monkeypatch.setattr(lead_plans, "access", AsyncMock(return_value=(journey.db, {"email": "owner@example.com"}, ws)))
        start = await lead_plans.get_plan_settings(journey.ws_id, None)
        with pytest.raises(HTTPException) as no_phone:
            await lead_plans.save_plan_settings(journey.ws_id, None, lead_plans.PlanSettings(owner_calls=True))
        with pytest.raises(HTTPException) as bad_phone:
            await lead_plans.save_plan_settings(journey.ws_id, None, lead_plans.PlanSettings(owner_phone="98765"))
        saved = await lead_plans.save_plan_settings(journey.ws_id, None, lead_plans.PlanSettings(owner_calls=True, owner_phone="+91 98111 12222", lead_plans="auto"))
        return start, no_phone.value.status_code, bad_phone.value.status_code, saved

    start, no_phone, bad_phone, saved = asyncio.run(scenario())
    assert start["owner_calls"] is False and start["lead_plans"] == "review" and start["follows_autonomy"]
    assert (no_phone, bad_phone) == (422, 422)
    assert saved["owner_calls"] and saved["owner_phone"] == "+919811112222" and saved["lead_plans"] == "auto" and not saved["follows_autonomy"]
