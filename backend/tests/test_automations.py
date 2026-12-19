"""Automations: enrolment, the once-a-minute worker, guards, branches and plan limits. Fakes only: no call, no email."""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from bson import ObjectId
from fastapi import HTTPException

import automations
from automations import step
from tests.fake_mongo import FakeDb

NOW = datetime(2026, 11, 17, 6, 0, tzinfo=timezone.utc)   # Tuesday 11:30 in India: inside calling hours
STATES = [{"key": "new", "label": "New"}, {"key": "proposal", "label": "Proposal"}, {"key": "won", "label": "Won"}, {"key": "lost", "label": "Lost"}]


def run(coro):
    return asyncio.run(coro)


class World:
    def __init__(self, monkeypatch, plan="growth_pro", workflow_enabled=False):
        self.db, self.calls, self.emails, self.told, self.plan = FakeDb(), [], [], [], plan
        self.ws = {"_id": ObjectId(), "user_id": str(ObjectId()), "name": "Acme"}
        self.db.workspaces.docs.append(self.ws)
        self.call_result = {"status": "started"}
        world = self

        async def states(db, ws_id):
            return STATES

        async def plan_of(db, ws):
            return world.plan

        async def told(db, ws, title, body, url=""):
            world.told.append((title, body))

        async def start(db, ws_id, lead_id, request, auto=False, raise_on_error=True, call_brief=None, crew_agent=None, **_):
            world.calls.append({"lead_id": lead_id, "brief": call_brief, "crew_agent": crew_agent})
            result = dict(world.call_result)
            if result["status"] == "started":
                result["session_id"] = (await db.plivo_call_sessions.insert_one(
                    {"workspace_id": ws_id, "lead_id": lead_id, "status": "ringing", "created_at": world.clock.isoformat()})).inserted_id
            return result

        async def workflow(db, ws_id):
            return {"enabled": workflow_enabled, "call_mode": "automatic"}

        async def send(db, ws, to, subject, html, reply_to=None, to_owner=False, sender="auto"):
            world.emails.append({"to": to, "subject": subject, "html": html})
            return {"sent": True}

        async def nothing(*args, **kwargs):
            return None

        async def owner(db, ws):
            return "owner@example.com"

        import ai_ops
        import connectors
        import plivo_calls
        monkeypatch.setattr(automations, "crm_states", states)
        monkeypatch.setattr(automations, "workspace_plan", plan_of)
        monkeypatch.setattr(automations, "tell_owner", told)
        monkeypatch.setattr(plivo_calls, "start_qualification_call", start)
        monkeypatch.setattr(plivo_calls, "ensure_calling_workflow_config", workflow)
        monkeypatch.setattr(connectors, "send_workspace_email", send)
        monkeypatch.setattr(ai_ops, "add_lead_note", nothing)
        monkeypatch.setattr(ai_ops, "owner_email", owner)
        monkeypatch.delenv("BACKGROUND_WORKSPACE_IDS", raising=False)
        self.clock = NOW

    @property
    def ws_id(self):
        return str(self.ws["_id"])

    async def automation(self, steps, trigger=None, on=True, at=NOW):
        doc = {"workspace_id": self.ws_id, "name": "Flow", "template": "blank", "trigger": trigger or {"type": "lead_added"},
               "steps": automations.clean_steps(steps, (trigger or {"type": "lead_added"})["type"]), "enabled": False, "enabled_at": None,
               "created_at": at.isoformat(), "updated_at": at.isoformat()}
        doc["_id"] = (await self.db.automations.insert_one(doc)).inserted_id
        return await automations.switch(self.db, self.ws, doc, True, now=at) if on else doc

    async def lead(self, created=None, **extra):
        doc = {"workspace_id": self.ws_id, "status": "new", "created_at": (created or NOW).isoformat(), "updated_at": (created or NOW).isoformat(),
               "field_values": {"full_name": "Priya Sharma", "phone": "+919800000001", "email": "priya@example.com"}, **extra}
        doc["_id"] = (await self.db.crm_leads.insert_one(doc)).inserted_id
        return doc

    async def tick(self, now):
        self.clock = now
        return await automations.tick(self.db, now=now, budget_seconds=30)

    def runs(self, **match):
        return [doc for doc in self.db.automation_runs.docs if all(doc.get(name) == value for name, value in match.items())]


def test_new_automation_is_off_and_nothing_runs_until_switched_on(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        doc = await automations.create(world.db, world.ws, {"template": "new_lead", "persistence": "gentle"}, now=NOW)
        assert doc["enabled"] is False and len(doc["steps"]) == 5
        lead = await world.lead(created=NOW + timedelta(minutes=1))
        assert await automations.on_lead_event(world.db, world.ws_id, lead["_id"], "created", now=NOW + timedelta(minutes=1)) == 0
        assert await world.tick(NOW + timedelta(minutes=2)) == {"enrolled": 0, "calls_resolved": 0, "steps": 0}
        assert not world.db.automation_runs.docs and not world.calls and not world.emails
    run(scenario())


def test_switching_on_does_not_reach_back_to_older_leads(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        await world.lead(created=NOW - timedelta(days=2))
        await world.automation([step("email", 0, "Hi {{first_name}}", subject="Hello")])
        await world.tick(NOW + timedelta(minutes=1))
        assert not world.emails and not world.db.automation_enrolments.docs
    run(scenario())


def test_tick_sends_each_step_once_however_often_it_runs(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        await world.automation([step("email", 0, "Hi {{first_name}} from {{business}}", subject="Hello {{first_name}}"), step("email", 60, "Second note", subject="Again")])
        lead = await world.lead(created=NOW + timedelta(minutes=1))
        moment = NOW + timedelta(minutes=2)
        assert await automations.on_lead_event(world.db, world.ws_id, lead["_id"], "created", now=moment) == 1
        assert await automations.on_lead_event(world.db, world.ws_id, lead["_id"], "created", now=moment) == 0   # the hook firing twice changes nothing
        for _ in range(3):
            await world.tick(moment)
        assert [mail["subject"] for mail in world.emails] == ["Hello Priya"] and "Hi Priya from Acme" in world.emails[0]["html"]
        assert len(world.db.automation_enrolments.docs) == 1 and len(world.db.automation_runs.docs) == 2
        for _ in range(2):
            await world.tick(moment + timedelta(minutes=61))
        assert [mail["subject"] for mail in world.emails] == ["Hello Priya", "Again"]
        assert world.db.automation_enrolments.docs[0]["status"] == "completed"
    run(scenario())


def test_a_step_claimed_by_one_worker_is_not_run_by_another(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        await world.automation([step("email", 0, "Hi", subject="Hello")])
        lead = await world.lead(created=NOW + timedelta(minutes=1))
        await automations.on_lead_event(world.db, world.ws_id, lead["_id"], "created", now=NOW + timedelta(minutes=1))
        world.db.automation_runs.docs[0].update(status="running", started_at=(NOW + timedelta(minutes=1)).isoformat())   # another worker holds it
        await world.tick(NOW + timedelta(minutes=2))
        assert not world.emails
        await world.tick(NOW + timedelta(minutes=30))   # the other worker died: the step is closed, never repeated
        assert not world.emails and world.db.automation_runs.docs[0]["status"] == "failed"
    run(scenario())


def test_whatsapp_step_is_handed_to_the_owner_as_a_link_and_never_sent(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        await world.automation([step("whatsapp", 0, "Hi {{first_name}}, a good time to talk?")])
        lead = await world.lead(created=NOW + timedelta(minutes=1))
        await automations.on_lead_event(world.db, world.ws_id, lead["_id"], "created", now=NOW + timedelta(minutes=1))
        await world.tick(NOW + timedelta(minutes=2))
        row = world.db.automation_runs.docs[0]
        assert row["status"] == "needs_you" and row["wa_link"].startswith("https://wa.me/919800000001?text=Hi%20Priya")
        assert world.told and world.told[0][0] == "WhatsApp to send: Priya Sharma" and not world.calls and not world.emails
        page = await automations.page(world.db, world.ws, now=NOW + timedelta(minutes=3))
        assert page["outbox"][0]["wa_link"] == row["wa_link"] and page["automations"][0]["steps"][0]["manual"] is True
    run(scenario())


def test_call_waits_for_calling_hours_and_days_off(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        night = datetime(2026, 11, 21, 16, 0, tzinfo=timezone.utc)   # Saturday 9:30 pm in India
        await world.automation([step("call", 0, "Understand what they need")], at=night)
        lead = await world.lead(created=night + timedelta(minutes=1))
        await automations.on_lead_event(world.db, world.ws_id, lead["_id"], "created", now=night + timedelta(minutes=1))
        await world.tick(night + timedelta(minutes=2))
        row = world.db.automation_runs.docs[0]
        assert not world.calls and row["status"] == "scheduled"
        assert row["run_at"] == datetime(2026, 11, 23, 4, 30, tzinfo=timezone.utc).isoformat()   # Sunday is a day off: Monday 10:00 in India
        await world.tick(datetime(2026, 11, 22, 6, 0, tzinfo=timezone.utc))   # Sunday midday: still nothing
        assert not world.calls
        await world.tick(datetime(2026, 11, 23, 4, 31, tzinfo=timezone.utc))
        assert len(world.calls) == 1 and world.calls[0]["brief"]["text"] == "Understand what they need"
        assert world.db.automation_runs.docs[0]["status"] == "calling"
    run(scenario())


def test_call_guards_do_not_call_daily_cap_recent_call_and_first_call_owner(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        auto = await world.automation([step("call", 0, "Follow up")])
        moment = NOW + timedelta(minutes=1)

        async def outcome(**fields):
            lead = await world.lead(created=moment, **fields)
            await automations.enrol(world.db, auto, lead, moment)
            await world.tick(moment + timedelta(minutes=1))
            return world.runs(lead_id=str(lead["_id"]))[0]

        assert (await outcome(do_not_call=True))["status"] == "skipped"
        recent = await outcome(last_call_at=(moment - timedelta(minutes=10)).isoformat(), call_attempt_count=1)
        assert recent["status"] == "scheduled" and recent["detail"] == "The lead was called less than an hour ago."
        capped = await world.lead(created=moment, call_attempt_count=2, last_call_at=(moment - timedelta(hours=3)).isoformat())
        for _ in range(2):
            await world.db.plivo_call_sessions.insert_one({"workspace_id": world.ws_id, "lead_id": str(capped["_id"]), "created_at": (moment - timedelta(hours=3)).isoformat()})
        await automations.enrol(world.db, auto, capped, moment)
        await world.tick(moment + timedelta(minutes=2))
        assert world.runs(lead_id=str(capped["_id"]))[0]["detail"] == "This lead already had today's calls."
        assert not world.calls

        other = World(monkeypatch, workflow_enabled=True)   # "New lead calling" is on: it owns the first call
        auto = await other.automation([step("call", 0, "First call")])
        lead = await other.lead(created=moment)
        await automations.enrol(other.db, auto, lead, moment)
        await other.tick(moment + timedelta(minutes=1))
        assert not other.calls and other.db.automation_runs.docs[0]["detail"] == "New lead calling already places the first call."
    run(scenario())


def test_do_not_call_silences_every_channel_and_only_the_owner_is_still_told(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        auto = await world.automation([step("email", 0, "Hello {{first_name}}", subject="Hi"), step("whatsapp", 0, "Hi there"), step("notify", 0, "Look at {{first_name}}")])
        moment = NOW + timedelta(minutes=1)
        lead = await world.lead(created=moment, do_not_call=True)
        await automations.enrol(world.db, auto, lead, moment)
        await world.tick(moment + timedelta(minutes=1))
        by_kind = {row["kind"]: row for row in world.runs(lead_id=str(lead["_id"]))}
        assert (by_kind["email"]["status"], by_kind["whatsapp"]["status"], by_kind["notify"]["status"]) == ("skipped", "skipped", "done")
        assert by_kind["email"]["skip_reason"] == "do_not_call" and "any channel" in by_kind["whatsapp"]["detail"]
        assert not world.emails and not world.calls and [title for title, _ in world.told] == ["Flow: Priya Sharma"]
    run(scenario())


def test_hand_to_a_human_is_checked_against_the_call_and_the_owner_is_told_when_it_is_met(monkeypatch):
    async def scenario():
        import llm_service
        world = World(monkeypatch)
        world.ws["automation_rules"] = {"handover": "when they ask for a discount"}
        verdicts = []

        async def model(model_id, system, prompt, **kwargs):
            assert "handed to a person" in system and "when they ask for a discount" in prompt
            if isinstance(verdicts[0], Exception):
                raise verdicts[0]
            return verdicts[0]
        monkeypatch.setattr(llm_service, "generate_json", model)
        auto = await world.automation([step("call", 0, "Follow up", step_id="c1"), step("email", 0, "Thanks for your time", subject="Thanks", condition="call_answered", parent="c1")])

        async def answered_call(start, verdict, summary="Asked whether a discount is possible."):
            verdicts[:] = [verdict]
            lead = await world.lead(created=start, call_attempt_count=1)
            await automations.enrol(world.db, auto, lead, start)
            await world.tick(start + timedelta(minutes=1))
            world.db.plivo_call_sessions.docs[-1].update(status="completed", answered_at=(start + timedelta(minutes=2)).isoformat())
            if summary:
                await world.db.crm_leads.update_one({"_id": lead["_id"]}, {"$set": {"last_call_at": (start + timedelta(minutes=3)).isoformat(), "last_call_outcome": "CONNECTED",
                                                                                   "qualification_call": {"summary": summary, "transcript": ""}}})
            await world.tick(start + timedelta(minutes=5))   # the call's result is read; the rule is checked in the same pass
            await world.tick(start + timedelta(minutes=6))   # the answered branch would send its email now
            return lead, world.runs(lead_id=str(lead["_id"]), step_id="c1")[0]

        lead, call = await answered_call(NOW, {"met": True, "why": "They asked for a discount."})
        assert call["handover_check"] == "met" and call["handover_detail"] == "They asked for a discount."
        assert world.told[-1][0] == "Over to you: Priya Sharma" and "when they ask for a discount" in world.told[-1][1]
        branch = world.runs(lead_id=str(lead["_id"]), kind="email")[0]
        assert branch["status"] == "skipped" and branch["skip_reason"] == "handed_over" and not world.emails   # the AI steps back once a person has it

        told = len(world.told)
        lead, call = await answered_call(NOW + timedelta(hours=2), {"met": False, "why": ""})
        assert call["handover_check"] == "not_met" and len(world.told) == told and [mail["subject"] for mail in world.emails] == ["Thanks"]

        # no summary ever arrives, or the model is down: after the wait the run says the rule was not checked, and nobody is told it was met
        start = NOW + timedelta(hours=4)
        lead, call = await answered_call(start, RuntimeError("model offline"), summary="")
        assert call["handover_check"] == "pending"
        await world.tick(start + timedelta(minutes=50))
        call = world.runs(lead_id=str(lead["_id"]), step_id="c1")[0]
        assert call["handover_check"] == "not_checked" and call["handover_detail"] == "The call's summary did not arrive." and len(world.told) == told
        stats, _ = await automations.stats_for(world.db, world.ws_id, start + timedelta(hours=1))
        assert stats["handed_over"] == 1 and stats["handover_not_checked_week"] == 1
    run(scenario())


def test_a_lead_who_asked_for_no_contact_is_never_enrolled(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        auto = await world.automation([step("email", 0, "Hi", subject="Hello")])
        lead = await world.lead(created=NOW + timedelta(minutes=1), contact_preference="no_contact")
        assert await automations.enrol(world.db, auto, lead, NOW + timedelta(minutes=1)) is None
        quiet = await world.lead(created=NOW + timedelta(minutes=1), do_not_email=True)
        await automations.enrol(world.db, auto, quiet, NOW + timedelta(minutes=1))
        await world.tick(NOW + timedelta(minutes=2))
        assert not world.emails and world.runs(lead_id=str(quiet["_id"]))[0]["status"] == "skipped"
    run(scenario())


def test_answered_call_stops_the_flow_and_runs_only_the_answered_branch(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        auto = await world.automation([step("call", 0, "Follow up", step_id="c1"), step("notify", 0, "{{first_name}} answered", condition="call_answered", parent="c1"),
                                       step("email", 0, "Sorry we missed you", subject="Missed you", condition="call_not_answered", parent="c1"),
                                       step("email", 1440, "Day one note", subject="Day 1")])
        lead = await world.lead(created=NOW, call_attempt_count=1)
        await automations.enrol(world.db, auto, lead, NOW)
        await world.tick(NOW + timedelta(minutes=1))
        assert len(world.calls) == 1 and len(world.db.automation_runs.docs) == 2   # branches wait for the result
        world.db.plivo_call_sessions.docs[0].update(status="completed", answered_at=(NOW + timedelta(minutes=2)).isoformat())
        await world.tick(NOW + timedelta(minutes=5))
        await world.tick(NOW + timedelta(minutes=6))
        assert world.runs(step_id="c1")[0]["result"] == "answered"
        assert [title for title, _ in world.told] == ["Flow: Priya Sharma"] and world.told[0][1] == "Priya answered"
        assert not world.emails and world.runs(kind="email")[0]["status"] == "cancelled"
        enrolment = world.db.automation_enrolments.docs[0]
        assert enrolment["status"] == "stopped" and enrolment["stop_reason"] == "replied"
        await world.tick(NOW + timedelta(days=2))
        assert not world.emails and len(world.calls) == 1
    run(scenario())


def test_unanswered_call_runs_the_no_answer_branch_and_the_flow_goes_on(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        auto = await world.automation([step("call", 0, "Follow up", step_id="c1"), step("notify", 0, "answered", condition="call_answered", parent="c1"),
                                       step("email", 0, "Sorry we missed you", subject="Missed you", condition="call_not_answered", parent="c1"),
                                       step("email", 1440, "Day one note", subject="Day 1")])
        lead = await world.lead(created=NOW, call_attempt_count=1)
        await automations.enrol(world.db, auto, lead, NOW)
        await world.tick(NOW + timedelta(minutes=1))
        world.db.plivo_call_sessions.docs[0].update(status="no_answer")
        await world.tick(NOW + timedelta(minutes=5))
        await world.tick(NOW + timedelta(minutes=6))
        assert [mail["subject"] for mail in world.emails] == ["Missed you"] and not world.told
        await world.tick(NOW + timedelta(days=1, minutes=1))
        assert [mail["subject"] for mail in world.emails] == ["Missed you", "Day 1"]
    run(scenario())


def test_branches_and_link_conditions_need_growth_pro(monkeypatch):
    async def scenario():
        world = World(monkeypatch, plan="growth")
        auto = await world.automation([step("call", 0, "Follow up", step_id="c1"), step("email", 0, "Missed you", subject="Missed", condition="call_not_answered", parent="c1")])
        out = automations.automation_out(auto, {}, "growth")
        assert [row["locked"] for row in out["steps"]] == [False, True]
        lead = await world.lead(created=NOW, call_attempt_count=1)
        await automations.enrol(world.db, auto, lead, NOW)
        await world.tick(NOW + timedelta(minutes=1))
        world.db.plivo_call_sessions.docs[0].update(status="no_answer")
        await world.tick(NOW + timedelta(minutes=5))
        await world.tick(NOW + timedelta(minutes=6))
        assert not world.emails and world.runs(kind="email")[0]["detail"] == "This step needs Growth Pro."
    run(scenario())


def test_plan_limits_one_automation_on_free_and_growth_unlimited_on_growth_pro(monkeypatch):
    async def scenario():
        assert [automations.automation_limit(name) for name in ("free", "growth", "growth_pro", "unknown")] == [1, 1, None, 1]
        for plan in ("free", "growth"):
            world = World(monkeypatch, plan=plan)
            await world.automation([step("email", 0, "Hi", subject="Hello")])
            second = await world.automation([step("email", 0, "Hi", subject="Hello")], on=False)   # drafts are not limited
            with pytest.raises(HTTPException) as error:
                await automations.switch(world.db, world.ws, second, True, now=NOW)
            assert error.value.status_code == 409 and "Growth Pro" in error.value.detail
        world = World(monkeypatch, plan="growth_pro")
        for _ in range(4):
            await world.automation([step("email", 0, "Hi", subject="Hello")])
        assert await world.db.automations.count_documents({"enabled": True}) == 4
        empty = await world.automation([], on=False)
        with pytest.raises(HTTPException):
            await automations.switch(world.db, world.ws, empty, True, now=NOW)
    run(scenario())


def test_switching_off_cancels_everything_still_waiting(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        auto = await world.automation([step("email", 60, "Later", subject="Later"), step("call", 1440, "Tomorrow")])
        lead = await world.lead(created=NOW)
        await automations.enrol(world.db, auto, lead, NOW)
        await automations.switch(world.db, world.ws, auto, False, now=NOW + timedelta(minutes=5))
        await world.tick(NOW + timedelta(days=3))
        assert not world.emails and not world.calls
        assert {row["status"] for row in world.db.automation_runs.docs} == {"cancelled"}
    run(scenario())


def test_stage_automation_starts_on_the_stage_and_stops_when_the_lead_leaves_it(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        await world.automation([step("email", 0, "About the proposal", subject="Proposal"), step("email", 1440, "Any thoughts?", subject="Thoughts")], trigger={"type": "stage", "stage": "proposal"})
        lead = await world.lead(created=NOW - timedelta(days=5))
        assert await automations.on_lead_event(world.db, world.ws_id, lead["_id"], "stage", now=NOW) == 0   # still "new"
        world.db.crm_leads.docs[0].update(status="proposal", updated_at=(NOW + timedelta(minutes=1)).isoformat())
        await world.tick(NOW + timedelta(minutes=2))   # found by the scan, without the hook
        assert [mail["subject"] for mail in world.emails] == ["Proposal"]
        world.db.crm_leads.docs[0].update(status="won")
        await world.tick(NOW + timedelta(days=1, minutes=5))
        assert [mail["subject"] for mail in world.emails] == ["Proposal"]
        assert world.db.automation_enrolments.docs[0]["stop_reason"] == "stage_changed"
    run(scenario())


def test_meeting_reminders_count_from_the_meeting_and_stop_when_it_is_cancelled(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        auto = await world.automation(automations.meeting_steps(), trigger={"type": "meeting"})
        lead = await world.lead(created=NOW - timedelta(days=3), call_attempt_count=1)
        start = NOW + timedelta(days=1)
        meeting = {"workspace_id": world.ws_id, "lead_id": str(lead["_id"]), "status": "confirmed", "start": start.isoformat(),
                   "meeting_link": "https://meet.example/abc", "created_at": (NOW + timedelta(minutes=1)).isoformat()}
        meeting["_id"] = (await world.db.ai_ops_meetings.insert_one(meeting)).inserted_id
        await world.tick(NOW + timedelta(minutes=2))
        assert [mail["subject"] for mail in world.emails] == ["Your meeting with Acme"] and "/api/automations/j/" in world.emails[0]["html"]
        await world.tick(start - timedelta(minutes=59))
        assert world.runs(kind="whatsapp", status="needs_you")
        no_show = next(row for row in world.db.automation_runs.docs if row["run_at"] == (start + timedelta(minutes=10)).isoformat())
        world.db.ai_ops_meetings.docs[0]["status"] = "cancelled"
        await world.tick(start - timedelta(minutes=29))
        assert len(world.emails) == 1 and not world.calls
        assert world.db.automation_enrolments.docs[0]["stop_reason"] == "meeting_cancelled" and world.told[-1][0] == "Meeting reminders stopped"
        assert next(row for row in world.db.automation_runs.docs if row["_id"] == no_show["_id"])["status"] == "cancelled"
        assert automations.suggestion_for(auto)["key"] == "meeting_spread"
        spread = automations.clean_steps(automations.apply_suggestion(auto, "meeting_spread"), "meeting")
        assert [row["offset_minutes"] for row in spread if row["anchor"] == "meeting" and row["kind"] != "call" and row["kind"] != "notify"] == [-1440, -60, -10]
    run(scenario())


def test_nobody_joined_asks_the_owner_first_and_calls_only_when_they_say_so(monkeypatch):
    async def scenario(joined):
        world = World(monkeypatch)
        auto = await world.automation(automations.meeting_steps(), trigger={"type": "meeting"})
        assert not any(row["unavailable"] for row in automations.automation_out(auto, {})["steps"])
        lead = await world.lead(created=NOW - timedelta(days=3), call_attempt_count=1)
        start = NOW + timedelta(days=1)
        meeting = {"workspace_id": world.ws_id, "lead_id": str(lead["_id"]), "status": "confirmed", "start": start.isoformat(),
                   "meeting_link": "https://meet.example/abc", "created_at": (NOW + timedelta(minutes=1)).isoformat()}
        await world.db.ai_ops_meetings.insert_one(meeting)
        await world.tick(NOW + timedelta(minutes=2))
        await world.tick(start + timedelta(minutes=10))
        asked = world.runs(ask="no_show")
        assert len(asked) == 1 and asked[0]["status"] == "needs_you" and not world.calls
        assert world.told[-1][0] == "Did Priya Sharma join?"
        page = await automations.page(world.db, world.ws, now=start + timedelta(minutes=10))
        assert [item["ask"] for item in page["outbox"] if item["id"] == asked[0]["_id"]] == ["no_show"]
        await automations.answer_no_show(world.db, world.ws_id, asked[0]["_id"], joined, now=start + timedelta(minutes=25))
        await world.tick(start + timedelta(minutes=26))
        if joined:
            assert not world.calls and world.runs(ask="no_show")[0]["status"] == "skipped"
        else:
            assert len(world.calls) == 1 and world.runs(ask="no_show")[0]["status"] == "calling"
        with pytest.raises(HTTPException):
            await automations.answer_no_show(world.db, world.ws_id, asked[0]["_id"], False)
    run(scenario(False))
    run(scenario(True))


def test_evening_call_suggestion_comes_only_from_real_call_results_and_only_on_growth_pro(monkeypatch):
    async def scenario():
        world = World(monkeypatch)
        auto = await world.automation([step("call", 0, "First"), step("call", 1440, "Second", step_id="d1")], on=False)
        assert await automations.timing_suggestion(world.db, world.ws, [auto], "growth_pro") is None   # no call results yet
        for index in range(12):
            evening = index < 6
            moment = NOW.replace(hour=13 if evening else 5) - timedelta(days=index + 1)   # 18:30 or 10:30 in India
            await world.db.automation_runs.insert_one({"workspace_id": world.ws_id, "kind": "call", "status": "done", "started_at": moment.isoformat(),
                                                       "result": "answered" if (evening and index < 4) or index == 6 else "no_answer"})
        assert await automations.timing_suggestion(world.db, world.ws, [auto], "growth") is None
        tip = await automations.timing_suggestion(world.db, world.ws, [auto], "growth_pro")
        assert tip["key"] == "evening_call" and tip["step_id"] == "d1" and "67%" in tip["text"] and "17%" in tip["text"] and "4 of 6" in tip["why"]
        steps = automations.clean_steps(automations.apply_suggestion(auto, "evening_call", "d1"), "lead_added")
        assert [row["at"] for row in steps] == ["", "18:30"]
        assert await automations.timing_suggestion(world.db, world.ws, [{**auto, "steps": steps}], "growth_pro") is None
        with pytest.raises(HTTPException):
            automations.apply_suggestion(auto, "evening_call", "missing")
    run(scenario())


def test_steps_are_validated_with_a_sentence_the_owner_can_act_on():
    with pytest.raises(HTTPException) as error:
        automations.clean_steps([{"kind": "sms"}], "lead_added")
    assert "channel" in error.value.detail
    with pytest.raises(HTTPException):
        automations.clean_steps([step("email", 0, "x", step_id="e1"), step("email", 0, "y", condition="call_answered", parent="e1")], "lead_added")
    with pytest.raises(HTTPException):
        automations.clean_steps([step("call", 0, "x", condition="call_answered")], "lead_added")
    assert automations.read_answer("hours", "10 to 7, no Sundays") == {"understood": True, "calling_hours": {"start": "10:00", "end": "19:00"}, "days_off": [6]}
    assert automations.read_answer("persistence", "gentle please")["persistence"] == "gentle"
    assert automations.wa_link("", "hi") == ""


def test_manager_tools_create_off_and_need_a_read_before_switching(monkeypatch):
    async def scenario():
        from types import SimpleNamespace
        import manager_tools
        world = World(monkeypatch, plan="growth")
        tools = SimpleNamespace(db=world.db, workspace=world.ws)
        assert "switch_automation" in manager_tools.CONFIRM_FIRST and automations.MANAGER_TOOL_NAMES <= {item["name"] for item in manager_tools.TOOLS}
        made = await automations.run_manager_tool(tools, "create_automation", {"template": "new_lead"})
        assert made["on"] is False and made["steps"] == 10
        other = SimpleNamespace(db=world.db, workspace=world.ws)
        with pytest.raises(ValueError):
            await automations.run_manager_tool(other, "switch_automation", {"automation_id": made["id"], "enabled": True})
        listed = await automations.run_manager_tool(other, "list_automations", {})
        assert listed["automations"][0]["on"] is False and "WhatsApp" in listed["note"]
        rules = await automations.run_manager_tool(tools, "set_automation_rules", {"calling_start": "09:00", "calling_end": "21:00", "days_off": []})
        assert rules["rules"]["calling_hours"] == {"start": "09:00", "end": "21:00"} and rules["rules"]["days_off"] == []
        switched = await automations.run_manager_tool(other, "switch_automation", {"automation_id": made["id"], "enabled": True})
        assert switched["on"] is True
    run(scenario())


def test_every_step_records_the_crew_agent_and_calls_go_out_in_its_name(monkeypatch):
    async def scenario():
        import crm
        world = World(monkeypatch)

        async def settings(db, ws_id):
            return {"states": STATES}
        monkeypatch.setattr(crm, "ensure_crm_settings", settings)
        await world.automation([step("call", 0, "Follow up on their enquiry.", "Follow-up"), step("email", 60, "Second note", subject="Again")])
        lead = await world.lead(created=NOW + timedelta(minutes=1), last_call_at=(NOW - timedelta(hours=3)).isoformat(), call_attempt_count=1)
        moment = NOW + timedelta(minutes=2)
        await automations.on_lead_event(world.db, world.ws_id, lead["_id"], "created", now=moment)
        assert {doc.get("agent_name") for doc in world.db.automation_runs.docs} == {"Follow-up agent"}
        assert {doc.get("agent_role") for doc in world.db.automation_runs.docs} == {"follow_up"}
        await world.tick(moment)
        assert world.calls and world.calls[0]["brief"]["agent_name"] == "Follow-up agent" and world.calls[0]["crew_agent"]["agent_name"] == "Follow-up agent"
    run(scenario())
