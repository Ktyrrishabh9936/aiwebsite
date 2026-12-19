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
