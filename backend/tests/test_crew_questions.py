"""Questions the crew asks the owner, the leaner crew (plain names, two roles retired), stage rules on the flow and the
email sender choice on an automation step. Fakes only: nothing is sent."""
import asyncio
from datetime import datetime, timezone

import pytest
from bson import ObjectId
from fastapi import HTTPException

import agent_questions
import ai_agents
import ai_ops
import automations
import connectors
from tests.fake_mongo import FakeDb

NOW = datetime(2026, 12, 19, 6, 0, tzinfo=timezone.utc)


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def world(monkeypatch):
    monkeypatch.setattr(ai_ops, "utcnow", lambda: NOW)
    db = FakeDb()
    ws_id = str(ObjectId())
    return db, ws_id


def test_an_agent_question_is_saved_once_answered_into_memory_and_closed(world):
    db, ws_id = world
    agents = run(ai_agents.ensure_agents(db, ws_id))
    chat = next(agent for agent in agents if agent["role"] == "website_chat")
    first = run(agent_questions.ask(db, ws_id, chat, "Do you deliver outside Pune?", "A website visitor asked this.", "website_chat"))
    again = run(agent_questions.ask(db, ws_id, chat, "do you deliver outside pune", "", "website_chat"))
    assert again["_id"] == first["_id"] and again["asked_count"] == 2
    assert run(agent_questions.ask(db, ws_id, chat, "hm", "")) is None            # too short to be a question
    assert run(agent_questions.ask(db, ws_id, None, "Who handles refunds?")) is None   # no agent, nothing saved, never raises
    listed = run(agent_questions.listing(db, ws_id))
    assert listed["open"] == 1 and listed["open_by_agent"] == {str(chat["_id"]): 1}
    assert listed["items"][0]["source_label"] == "Website chat"

    result = run(agent_questions.answer(db, ws_id, listed["items"][0]["id"], "Yes, all of Maharashtra within 3 days."))
    assert "all of Maharashtra" in result["learned"]
    stored = next(agent for agent in db.ai_agents.docs if agent["role"] == "website_chat")
    assert stored["memory"][-1]["source"] == "owner_answer" and "deliver outside Pune" in stored["memory"][-1]["text"]
    assert run(agent_questions.listing(db, ws_id))["open"] == 0
    assert run(agent_questions.answered_lines(db, ws_id)) == ["Do you deliver outside Pune? → Yes, all of Maharashtra within 3 days."]
    with pytest.raises(HTTPException):
        run(agent_questions.answer(db, ws_id, listed["items"][0]["id"], "again"))   # already answered

    other = run(agent_questions.ask(db, ws_id, chat, "Do you give a student discount?"))
    run(agent_questions.dismiss(db, ws_id, str(other["_id"])))
    assert run(agent_questions.listing(db, ws_id, "dismissed"))["items"][0]["question"] == "Do you give a student discount?"


def test_crew_uses_plain_names_and_retires_the_automation_builder_and_customer_care(world):
    db, ws_id = world
    from ai_ops import stable_id
    old = [{"_id": stable_id("ai_agent", ws_id, role), "workspace_id": ws_id, "role": role, "kind": kind, "builtin": True, "name": name, "character": character,
            "categories": categories, "stages": [], "actions": actions, "enabled": True, "order": order, "memory": [], "knowledge": []}
           for order, (role, kind, name, character, categories, actions) in enumerate([
               ("first_call", "calling", "Rova", "rova", ["new"], ["call"]), ("follow_up", "follow_up", "Ping", "ping", ["contacted", "qualified"], ["call", "email"]),
               ("proposal", "proposal", "Closer Kim", "pitch", ["qualified"], ["call"]), ("customer_care", "customer_care", "Halo", "halo", ["customer"], ["email"]),
               ("strategist", "strategist", "Orbit", "orbit", [], []), ("automation", "automation", "Bolt", "bolt", [], []), ("website_chat", "website_chat", "Echo", "echo", [], [])])]
    db.ai_agents.docs.extend(old)
    agents = run(ai_agents.ensure_agents(db, ws_id))
    by_role = {agent["role"]: agent for agent in agents}
    assert by_role["first_call"]["name"] == "Calling agent" and by_role["strategist"]["name"] == "Sales strategist" and by_role["website_chat"]["name"] == "Website chat agent"
    assert by_role["proposal"]["name"] == "Closer Kim"                       # a name the owner chose stays
    assert by_role["customer_care"]["retired"] and not by_role["customer_care"]["enabled"]
    assert by_role["automation"]["retired"] and not by_role["automation"]["enabled"]
    assert "customer" in by_role["follow_up"]["categories"]                  # customers now go to the follow-up agent
    picked = ai_agents.pick_agent(agents, "won", "customer", "email")
    assert picked["role"] == "follow_up"
    # A new workspace gets the lean crew only.
    fresh = run(ai_agents.ensure_agents(db, str(ObjectId())))
    assert [agent["role"] for agent in fresh] == ["strategist", "first_call", "follow_up", "proposal", "website_chat"]
    assert [agent["name"] for agent in fresh] == ["Sales strategist", "Calling agent", "Follow-up agent", "Proposal agent", "Website chat agent"]


def test_flow_shows_each_stage_with_its_count_and_rule(world):
    import crew_feed
    db, ws_id = world
    states = [{"key": "new", "label": "New"}, {"key": "contacted", "label": "Contacted"}, {"key": "ai_qualified", "label": "Qualified"},
              {"key": "proposal", "label": "Proposal"}, {"key": "lost", "label": "Lost"}]
    db.crm_leads.docs += [{"_id": ObjectId(), "workspace_id": ws_id, "status": "new"}, {"_id": ObjectId(), "workspace_id": ws_id, "status": "new"},
                          {"_id": ObjectId(), "workspace_id": ws_id, "status": "lost"}, {"_id": ObjectId(), "workspace_id": ws_id, "status": "new", "deleted_at": "2026-12-01"}]
    rows = run(crew_feed.stage_rows(db, ws_id, states))
    assert [(row["key"], row["count"], row["by"]) for row in rows] == [("new", 2, "start"), ("contacted", 0, "ai"), ("ai_qualified", 0, "ai"), ("proposal", 0, "you"), ("lost", 1, "you")]
    assert "pass mark" in rows[2]["rule"] and "junk" in rows[4]["rule"]


def test_an_email_step_can_choose_salesmars_mail(monkeypatch):
    steps = automations.clean_steps([{"kind": "email", "message": "Hi", "sender": "platform"}, {"kind": "email", "message": "Hi", "sender": "nonsense"},
                                     {"kind": "call", "message": "", "sender": "platform"}], "lead_added")
    assert [step["sender"] for step in steps] == ["platform", "", ""]
    used = []

    async def connector(db, ws_id, kind):
        used.append(kind)
        return {"enabled": True, "config": {"host": "smtp.example.com"}, "secrets": ""}

    async def smtp(transport, *args):
        used.append(transport.get("host"))
    monkeypatch.setattr(connectors, "get_connector", connector)
    monkeypatch.setattr(connectors, "smtp_send", smtp)
    monkeypatch.setattr(connectors, "platform_smtp", lambda: {"host": "platform"})
    result = run(connectors.send_workspace_email(FakeDb(), {"_id": ObjectId(), "name": "Acme"}, "lead@example.com", "Hi", "<p>Hi</p>", sender="platform"))
    assert result == {"sent": True, "via": "platform", "error": ""} and used == ["platform"]    # the workspace mailbox was never touched


def test_stage_badges_count_who_reached_each_stage_and_who_dropped_out(world):
    import crew_feed
    db, ws_id = world
    states = [{"key": "new", "label": "New"}, {"key": "contacted", "label": "Contacted"}, {"key": "ai_qualified", "label": "Qualified"}, {"key": "lost", "label": "Lost"}]
    db.crm_leads.docs += [{"_id": ObjectId(), "workspace_id": ws_id, "status": "new"},
                          {"_id": ObjectId(), "workspace_id": ws_id, "status": "ai_qualified", "stage_history": [{"from": "new", "to": "contacted"}, {"from": "contacted", "to": "ai_qualified"}]},
                          {"_id": ObjectId(), "workspace_id": ws_id, "status": "lost", "stage_history": [{"from": "new", "to": "contacted"}, {"from": "contacted", "to": "lost"}]}]
    rows = {row["key"]: row for row in run(crew_feed.stage_rows(db, ws_id, states))}
    assert (rows["new"]["reached"], rows["contacted"]["reached"], rows["contacted"]["count"], rows["contacted"]["dropped"]) == (3, 2, 0, 1)
    assert (rows["ai_qualified"]["reached"], rows["ai_qualified"]["dropped"], rows["lost"]["dropped"]) == (1, 0, 0)


def test_after_a_meeting_the_owner_is_asked_and_the_answer_goes_on_the_lead_and_replans_it(world, monkeypatch):
    import ai_ops_meetings
    import lead_plans
    db, ws_id = world
    ws = {"_id": ObjectId(ws_id), "name": "Acme", "owner_email": "owner@acme.test", "ai_ops": {"timezone": "Asia/Kolkata"}}
    db.workspaces.docs.append(ws)
    told, sent = [], []

    async def tell_owner(db_, ws_, title, body, url, kind="approval"):
        told.append((title, url))

    async def send(db_, ws_, to, subject, html, **kwargs):
        sent.append((to, subject))
        return {"sent": True}

    async def owner(db_, ws_, settings=None):
        return "owner@acme.test"

    monkeypatch.setattr(lead_plans, "tell_owner", tell_owner)
    monkeypatch.setattr(ai_ops_meetings, "send_workspace_email", send)
    monkeypatch.setattr(ai_ops_meetings, "owner_email", owner)
    lead_id = ObjectId()
    db.crm_leads.docs.append({"_id": lead_id, "workspace_id": ws_id, "status": "meeting", "field_values": {"full_name": "Asha"}})
    meeting = {"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(lead_id), "lead_name": "Asha", "status": "confirmed", "start": NOW.isoformat()}
    run(ai_ops_meetings.after_meeting(db, ws, meeting, NOW))
    question = db.agent_questions.docs[0]
    assert question["meeting_id"] == str(meeting["_id"]) and question["lead_id"] == str(lead_id) and question["agent_role"] == "strategist"
    assert told[0][0].startswith("How did the meeting with Asha go?") and sent[0][1] == "How did the meeting with Asha go?"
    assert (db.crm_leads.docs[0].get("ai_ops") or {}).get("plan_due") is None          # nothing is planned before the owner answers
    # A day later the owner is reminded; after the third time the strategist plans with what it has.
    from datetime import timedelta
    for day in (1, 2, 3):
        assert run(agent_questions.nudge_tick(db, NOW + timedelta(hours=24 * day + 1))) == 1
    assert run(agent_questions.nudge_tick(db, NOW + timedelta(days=9))) == 0
    assert db.crm_leads.docs[0]["ai_ops"]["plan_due"] == f"meeting:{meeting['_id']}"
    db.crm_leads.docs[0]["ai_ops"]["plan_due"] = None
    done = run(agent_questions.answer(db, ws_id, str(question["_id"]), "They want 20 seats from January; send the annual price."))
    lead = db.crm_leads.docs[0]
    assert done["lead_id"] == str(lead_id) and lead["ai_ops"]["meeting_outcome"].startswith("They want 20 seats")
    assert lead["ai_ops"]["plan_due"] == f"meeting:{meeting['_id']}" and any("20 seats" in note.get("body", "") for note in lead.get("lead_notes") or [])
    strategist = next(agent for agent in db.ai_agents.docs if agent.get("role") == "strategist")
    assert not strategist.get("memory")      # a lead's story is kept on the lead, not in the agent's memory


def test_late_plan_tells_the_owner_once(world, monkeypatch):
    import lead_plans
    from datetime import timedelta
    db, ws_id = world
    db.workspaces.docs.append({"_id": ObjectId(ws_id), "name": "Acme", "ai_ops": {"timezone": "Asia/Kolkata"}})
    told, sent = [], []

    async def tell_owner(db_, ws_, title, body, url, kind="approval"):
        told.append((title, body, url))

    async def send(db_, ws_, to, subject, html, **kwargs):
        sent.append(subject)
        return {"sent": True}

    async def owner(db_, ws_, settings=None):
        return "owner@acme.test"

    monkeypatch.setattr(lead_plans, "tell_owner", tell_owner)
    monkeypatch.setattr(ai_ops, "send_workspace_email", send)
    monkeypatch.setattr(ai_ops, "owner_email", owner)
    run_id = ObjectId()
    db.ai_ops_runs.docs.append({"_id": run_id, "workspace_id": ws_id, "status": "completed", "approval": {"status": "pending"}, "created_at": (NOW - timedelta(hours=3)).isoformat()})
    db.ai_ops_actions.docs += [{"_id": ObjectId(), "workspace_id": ws_id, "run_id": str(run_id), "status": "awaiting_approval", "kind": "call",
                                "scheduled_for": (NOW - timedelta(minutes=minutes)).isoformat()} for minutes in (90, 5, -60)]
    assert run(ai_ops.late_plans_tick(db, NOW)) == 1
    assert run(ai_ops.late_plans_tick(db, NOW + timedelta(minutes=5))) == 0          # once per plan
    assert told[0][0] == "Today’s plan is waiting for you" and told[0][1].startswith("1 of 3 steps are past their time")
    assert told[0][2].endswith("/agents?view=activity") and sent and sent[0].startswith("Today’s plan is waiting for you")


def test_daily_email_is_a_short_digest_not_a_list_of_leads():
    from ai_ops_emails import daily_brief_email
    ws = {"_id": ObjectId(), "name": "Acme"}
    actions = [{"status": "awaiting_approval", "kind": "call", "lead_name": f"Lead {n}", "agent_name": "Calling agent", "scheduled_for": NOW.isoformat()} for n in range(12)]
    actions += [{"status": "awaiting_approval", "kind": "email", "lead_name": "Mira", "agent_name": "Follow-up agent", "scheduled_for": NOW.isoformat()},
                {"status": "suggested", "kind": "task", "lead_name": "Kiran"}]
    run_doc = {"strategy": {"headline": "Call the warm leads", "summary": "Two proposals are open.", "focus": ["Arjun first"]}, "strategy_source": "ai",
               "stats": {"stage_counts": {"New": 5, "Contacted": 3}}, "day": "2026-12-19"}
    html = daily_brief_email(ws, run_doc, actions, [], "Asia/Kolkata", "https://x/approve", previous_stages={"New": 7, "Contacted": 1}, needs_you=2, questions=1)
    assert "Lead 7" not in html and "Calling agent" in html and "12 calls" in html and "Follow-up agent" in html
    assert "Since the last plan" in html and "-2" in html and "+2" in html
    assert "Nothing in today’s plan runs until you approve it" in html and "Review and approve the plan" in html and "agents?view=activity" in html
    assert "1 question from your crew" in html and "Kiran" in html


def test_new_automations_use_email_where_the_templates_had_whatsapp(world):
    db, ws_id = world
    for template in ("new_lead", "meeting", "proposal", "won", "quiet"):
        doc = run(automations.create(db, {"_id": ObjectId(ws_id)}, {"template": template}, now=NOW))
        assert all(step["kind"] != "whatsapp" for step in doc["steps"]), template
        assert all(step.get("subject") for step in doc["steps"] if step["kind"] == "email"), template
