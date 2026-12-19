"""AI crew truth: the agent recorded on calls and automation steps, the one feed of done / running / upcoming work,
the flow the AI crew page draws, and moving or skipping one upcoming step. Fakes only: no call, no email."""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from bson import ObjectId
from fastapi import HTTPException

import ai_ops
import connectors
import crew_feed
import crm
import managed_voice
import plivo_calls
from ai_agents import ensure_agents
from tests.fake_mongo import FakeDb

NOW = datetime(2026, 12, 19, 6, 0, tzinfo=timezone.utc)   # 11:30 in India
STATES = [{"key": "new", "label": "New", "order": 0}, {"key": "contacted", "label": "Contacted", "order": 1},
          {"key": "ai_qualified", "label": "Qualified", "order": 2}, {"key": "proposal", "label": "Proposal", "order": 3},
          {"key": "won", "label": "Won", "order": 4}, {"key": "lost", "label": "Lost", "order": 5}]


def run(coro):
    return asyncio.run(coro)


def at(minutes):
    return (NOW + timedelta(minutes=minutes)).isoformat()


@pytest.fixture
def world(monkeypatch):
    db = FakeDb()
    ws = {"_id": ObjectId(), "name": "Acme", "ai_ops": {"timezone": "Asia/Kolkata"}}
    db.workspaces.docs.append(ws)
    monkeypatch.setattr(ai_ops, "utcnow", lambda: NOW)

    async def settings(db_, ws_id):
        return {"states": STATES}

    async def workflow(db_, ws_id):
        return {"enabled": True, "call_mode": "automatic", "initial_delay_seconds": 120,
                "calling_window": {"start": "09:30", "end": "19:00"}, "timezone": "Asia/Kolkata", "max_attempts": 5}

    async def voice(db_, ws_id):
        return {"active_type": "dedicated", "calling_enabled": True, "profile": {"agent_name": "Priya"}, "trial": {}, "dedicated": {"agent_name": "Priya"}}

    async def channels(db_, ws_id):
        return {"email": {"mode": "gmail", "sending_from": "owner@acme.test"}, "calendar": {"connected": True, "google": True, "provider": "google"}}

    monkeypatch.setattr(crm, "ensure_crm_settings", settings)
    monkeypatch.setattr(plivo_calls, "ensure_calling_workflow_config", workflow)
    monkeypatch.setattr(managed_voice, "voice_agent_state", voice)
    monkeypatch.setattr(connectors, "connector_status", channels)
    return db, ws, str(ws["_id"])


def lead(db, ws_id, name, **extra):
    doc = {"_id": ObjectId(), "workspace_id": ws_id, "field_values": {"full_name": name}, "status": "new", "created_at": at(-30), **extra}
    db.crm_leads.docs.append(doc)
    return doc


def test_calling_agent_is_rova_and_never_raises(world):
    db, _, ws_id = world
    agent = run(crew_feed.calling_agent(db, ws_id))
    assert agent["agent_name"] == "Calling agent" and agent["agent_role"] == "first_call" and agent["agent_id"]

    class Broken:
        def __getattr__(self, name):
            raise RuntimeError("down")
    assert run(crew_feed.calling_agent(Broken(), ws_id))["agent_role"] == "first_call"


def test_automation_agent_follows_the_lead_stage(world):
    db, _, ws_id = world
    agents = run(ensure_agents(db, ws_id))
    automation = {"steps": [{"kind": "call"}], "trigger": {"type": "stage", "stage": "proposal"}}
    picked = run(crew_feed.automation_agent(db, ws_id, automation, {"status": "proposal"}))
    assert picked["agent_name"] == "Proposal agent" and picked["agent_role"] == "proposal"
    picked = run(crew_feed.automation_agent(db, ws_id, automation, {"status": "new"}))
    assert picked["agent_role"] == "follow_up"   # a new lead's follow-up is the follow-up agent's, never the first-call agent's
    # The owner gave the website chat agent the proposal stage: the stage owner wins.
    halo = next(agent for agent in agents if agent["role"] == "website_chat")
    db.ai_agents.docs[[agent["_id"] for agent in db.ai_agents.docs].index(halo["_id"])]["stages"] = ["proposal"]
    db.ai_agents.docs[[agent["role"] for agent in db.ai_agents.docs].index("website_chat")]["actions"] = ["call", "email"]
    for agent in db.ai_agents.docs:
        if agent["role"] == "proposal":
            agent["enabled"] = False
    assert run(crew_feed.automation_agent(db, ws_id, automation, {"status": "proposal"}))["agent_name"] == "Website chat agent"


def test_feed_merges_every_source_with_its_agent(world):
    db, ws, ws_id = world
    run(ensure_agents(db, ws_id))
    arjun = lead(db, ws_id, "Arjun", qualification_call={"status": "scheduled", "scheduled_for": at(90), "trigger_mode": "retry",
                                                         "retry_attempt": 2, "retry_limit": 5, "retry_reason": "did not answer"})
    meera = lead(db, ws_id, "Meera")
    kavya = lead(db, ws_id, "Kavya")
    db.plivo_call_sessions.docs += [
        {"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(meera["_id"]), "status": "in_progress", "created_at": at(-1),
         "auto_triggered": True, "crew_agent": {"agent_id": "r1", "agent_name": "Rova", "agent_role": "first_call"}},
        {"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(arjun["_id"]), "status": "completed", "created_at": at(-60), "auto_triggered": True,
         "engine_result": {"call_outcome": "NO_ANSWER"}},   # an older session without crew_agent: the first-call agent placed it
        {"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(arjun["_id"]), "status": "completed", "created_at": (NOW - timedelta(days=2)).isoformat()},
    ]
    db.automations.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "name": "New lead — no response",
                                "steps": [{"id": "s1", "kind": "email", "label": "Details"}]})
    automation_id = str(db.automations.docs[0]["_id"])
    db.automation_runs.docs += [
        {"_id": "run-up", "workspace_id": ws_id, "automation_id": automation_id, "lead_id": str(kavya["_id"]), "step_id": "s1", "kind": "email",
         "run_at": at(120), "status": "scheduled", "agent_id": "p1", "agent_name": "Ping", "agent_role": "follow_up"},
        {"_id": "run-far", "workspace_id": ws_id, "automation_id": automation_id, "lead_id": str(kavya["_id"]), "step_id": "s1", "kind": "email",
         "run_at": at(60 * 24 * 20), "status": "scheduled"},
        {"_id": "run-wa", "workspace_id": ws_id, "automation_id": automation_id, "lead_id": str(kavya["_id"]), "step_id": "s1", "kind": "whatsapp",
         "run_at": at(-10), "status": "needs_you"},
    ]
    db.ai_ops_actions.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(kavya["_id"]), "lead_name": "Kavya", "kind": "call",
                                   "status": "done", "updated_at": at(-20), "completed_at": at(-20), "agent_id": "p1", "agent_name": "Ping",
                                   "agent_role": "follow_up", "purpose_label": "Follow-up call", "call_outcome": "CONNECTED"})
    db.ai_ops_meetings.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(meera["_id"]), "lead_name": "Meera",
                                    "status": "proposed", "start": at(60 * 24)})
    result = run(crew_feed.feed(db, ws_id, ws))
    items = result["items"]
    assert items[0]["state"] == "running" and items[0]["lead_name"] == "Meera" and items[0]["agent"]["name"] == "Rova"
    by_id = {row["id"]: row for row in items}
    retry = by_id[f"first_call:{arjun['_id']}"]
    assert retry["title"] == "Call again" and retry["detail"] == "Try 2 of 5 · did not answer" and retry["agent"]["name"] == "Calling agent" and retry["editable"]
    assert by_id["automation:run-up"]["agent"]["name"] == "Ping" and by_id["automation:run-up"]["state"] == "upcoming"
    assert "automation:run-far" not in by_id   # beyond the 7-day horizon
    assert by_id["automation:run-wa"]["state"] == "needs_you"
    old = [row for row in items if row["source"] == "call" and row["lead_name"] == "Arjun"]
    assert len(old) == 1 and old[0]["detail"] == "No answer" and old[0]["agent"]["name"] == "Calling agent"   # the session two days ago is not today's
    assert any(row["source"] == "action" and row["detail"] == "Follow-up call · Talked" for row in items)
    assert any(row["source"] == "meeting" and row["state"] == "needs_you" for row in items)
    assert result["counts"]["running"] == 1 and result["counts"]["needs_you"] == 2


def test_flow_is_built_from_real_data(world):
    db, ws, ws_id = world
    lead(db, ws_id, "Sheet lead", workflow_kind="ads_to_crm", source="google_sheet")
    lead(db, ws_id, "Meta lead", workflow_kind="ads_to_crm", source="google_sheet", meta_lead_id="m1")
    lead(db, ws_id, "Chat lead", workflow_kind="website_chat", source="website_chat")
    lead(db, ws_id, "Yesterday", workflow_kind="website_chat", created_at=(NOW - timedelta(days=1)).isoformat())
    lead(db, ws_id, "Waiting", qualification_call={"status": "scheduled", "scheduled_for": at(30)})
    lead(db, ws_id, "Q", qualification_status="qualified", qualification_call={"call_timestamp": at(-5)})
    lead(db, ws_id, "N", qualification_status="not_qualified", qualification_call={"call_timestamp": at(-5)})
    db.website_chat_widgets.docs.append({"workspace_id": ws_id})
    db.google_sheet_connections.docs.append({"workspace_id": ws_id, "spreadsheet_id": "x", "sheet_name": "Leads"})
    db.workflows.docs.append({"workspace_id": ws_id, "kind": "ads_to_crm", "status": "published"})
    db.plivo_call_sessions.docs += [{"workspace_id": ws_id, "status": "completed", "answered_at": at(-50), "created_at": at(-50)},
                                    {"workspace_id": ws_id, "status": "ringing", "created_at": at(-1)}]
    db.automations.docs += [
        {"_id": ObjectId(), "workspace_id": ws_id, "name": "New", "enabled": True, "trigger": {"type": "lead_added"}, "steps": [{"id": "a", "kind": "call"}], "created_at": at(-9)},
        {"_id": ObjectId(), "workspace_id": ws_id, "name": "Proposal", "enabled": False, "trigger": {"type": "stage", "stage": "proposal"}, "steps": [], "created_at": at(-8)},
        {"_id": ObjectId(), "workspace_id": ws_id, "name": "Lost", "enabled": True, "trigger": {"type": "stage", "stage": "lost"}, "steps": [], "created_at": at(-7)},
        {"_id": ObjectId(), "workspace_id": ws_id, "name": "Quiet", "enabled": True, "trigger": {"type": "flow_ended"}, "steps": [], "created_at": at(-6)},
        {"_id": ObjectId(), "workspace_id": ws_id, "name": "Meet", "enabled": True, "trigger": {"type": "meeting"}, "steps": [], "created_at": at(-5)},
        {"_id": ObjectId(), "workspace_id": ws_id, "name": "Won", "enabled": True, "trigger": {"type": "stage", "stage": "won"}, "steps": [], "created_at": at(-4)},
    ]
    first = str(db.automations.docs[0]["_id"])
    db.automation_runs.docs += [{"workspace_id": ws_id, "automation_id": first, "step_id": "a", "status": "scheduled", "run_at": at(200)},
                                {"workspace_id": ws_id, "automation_id": first, "step_id": "a", "status": "scheduled", "run_at": at(100)},
                                {"workspace_id": ws_id, "automation_id": first, "step_id": "a", "status": "done", "run_at": at(-100)}]
    result = run(crew_feed.flow(db, ws_id, ws))
    sources = {row["key"]: row for row in result["sources"]}
    assert sources["meta"]["leads_today"] == 1 and sources["sheet"]["leads_today"] == 1 and sources["sheet"]["connected"]
    assert sources["website_chat"]["leads_today"] == 1 and sources["website_chat"]["connected"]
    assert not sources["booking"]["connected"] and "inbound" not in sources
    assert sources["manual"]["leads_today"] == 3   # the waiting and qualified leads were added by hand
    calling = result["calling"]
    assert calling["agent"]["agent_name"] == "Calling agent" and calling["delay_seconds"] == 120 and calling["voice"]["ready"]
    assert calling["today"] == {"placed": 2, "answered": 1} and calling["running"] == 1 and calling["waiting"] == 1
    assert calling["next"]["lead_name"] == "Waiting"
    assert result["qualify"]["today"] == {"qualified": 1, "not_qualified": 1, "other": 0}
    # "proposal" sits after "ai_qualified" in this pipeline, so it is on the yes side; lost and the quiet flow are a no.
    assert [row["branch"] for row in result["automations"]] == ["new", "yes", "no", "no", "meeting", "customer"]
    assert result["automations"][0]["agent"]["agent_name"] == "Follow-up agent" and result["automations"][1]["agent"]["agent_name"] == "Proposal agent"
    stats = result["automations"][0]["stats"]
    assert stats["waiting"] == 2 and stats["done_today"] == 1 and stats["next_at"] == at(100) and stats["steps"]["a"]["waiting"] == 2


def test_proposal_stage_is_on_the_yes_branch():
    assert crew_feed.automation_branch({"trigger": {"type": "stage", "stage": "proposal"}}, STATES) == "yes"
    assert crew_feed.automation_branch({"trigger": {"type": "stage", "stage": "ai_qualified"}}, STATES) == "yes"
    assert crew_feed.automation_branch({"trigger": {"type": "stage", "stage": "contacted"}}, STATES) == "no"


def test_move_and_skip_one_upcoming_step(world, monkeypatch):
    db, _, ws_id = world
    arjun = lead(db, ws_id, "Arjun", qualification_call={"status": "scheduled", "scheduled_for": at(30)})
    moved = run(crew_feed.move_step(db, ws_id, "first_call", str(arjun["_id"]), at=at(240)))
    assert moved["at"] == at(240) and db.crm_leads.docs[0]["qualification_call"]["scheduled_for"] == at(240)
    with pytest.raises(HTTPException):
        run(crew_feed.move_step(db, ws_id, "first_call", str(arjun["_id"]), at=at(-120)))
    with pytest.raises(HTTPException):
        run(crew_feed.move_step(db, ws_id, "first_call", str(arjun["_id"]), at=at(60 * 24 * 40)))
    cancelled = []

    async def cancel(db_, ws_id_, lead_id, cancelled_by="admin"):
        cancelled.append((lead_id, cancelled_by))
    monkeypatch.setattr(plivo_calls, "cancel_scheduled_qualification_call", cancel)
    assert run(crew_feed.move_step(db, ws_id, "first_call", str(arjun["_id"]), skip=True))["skipped"]
    assert cancelled == [(str(arjun["_id"]), "owner")]
    db.automation_runs.docs.append({"_id": "r1", "workspace_id": ws_id, "status": "scheduled", "run_at": at(10)})
    run(crew_feed.move_step(db, ws_id, "automation", "r1", at=at(90)))
    assert db.automation_runs.docs[0]["run_at"] == at(90)
    run(crew_feed.move_step(db, ws_id, "automation", "r1", skip=True))
    assert db.automation_runs.docs[0]["status"] == "skipped"
    with pytest.raises(HTTPException):   # no longer waiting
        run(crew_feed.move_step(db, ws_id, "automation", "r1", at=at(90)))
    with pytest.raises(HTTPException):   # another workspace's run
        db.automation_runs.docs.append({"_id": "r2", "workspace_id": "other", "status": "scheduled", "run_at": at(10)})
        run(crew_feed.move_step(db, ws_id, "automation", "r2", at=at(90)))


# ---------------------------------------------------------------- agent page and playbooks
def test_every_agent_has_a_playbook_from_the_brain_on_day_one(world):
    from agent_playbook import build
    db, ws, ws_id = world
    ws["brain"] = {"business_profile": {"company_name": "Acme Studio", "description": "Website redesigns for small brands", "offers": ["Website redesign"],
                                        "pricing_summary": "From ₹80,000"},
                   "audience": {"icps": [{"name": "Founders of small brands", "pains": ["old website"], "objections": ["price is high"]}]},
                   "brand_identity": {"voice": "Friendly and direct"}}
    ws["quick_start"] = {"questions": ["What is your budget?", "When do you want to start?"]}
    agents = run(ensure_agents(db, ws_id))
    rova = next(agent for agent in agents if agent["role"] == "first_call")
    book = build(ws, rova, kind="calling", questions=ws["quick_start"]["questions"], max_attempts=5)
    by = {section["key"]: section for section in book["sections"]}
    assert by["goal"]["source"] == "pre-built" and "Acme Studio" in by["goal"]["lines"][0]
    assert by["business"]["source"] == "brain" and "Pricing: From ₹80,000" in by["business"]["lines"]
    assert by["questions"]["lines"] == ["What is your budget?", "When do you want to start?"]
    assert by["objections"]["lines"][0] == "Expect: price is high"
    assert by["tone"]["lines"] == ["Friendly and direct"]
    assert "up to 5 times" in " ".join(by["handover"]["lines"])
    assert book["ready"] == 100 and book["missing"] == []

    # A workspace with no details yet: the pre-built playbook is still there, and the page says what is missing.
    empty = build({"name": "New Co"}, rova, kind="calling", questions=[])
    assert next(section for section in empty["sections"] if section["key"] == "how")["lines"]
    assert [item["key"] for item in empty["missing"]] == ["offer", "pricing", "customers", "tone", "questions"]
    assert next(section for section in empty["sections"] if section["key"] == "business")["source"] == "missing"


def test_agent_page_shows_its_jobs_and_work_and_owner_edits_reach_prompts_and_calls(world):
    import ai_agents
    from ai_agents import agent_prompt
    from lead_plans import call_brief_for
    db, ws, ws_id = world
    agents = run(ensure_agents(db, ws_id))
    rova = next(agent for agent in agents if agent["role"] == "first_call")
    rova_id = str(rova["_id"])
    lead_id = lead(db, ws_id, "Meera", qualification_call={"status": "scheduled", "scheduled_for": at(30), "trigger_mode": "retry", "retry_attempt": 2, "retry_limit": 5})

    async def channels(db_, ws_id_, ws_=None):
        return {"calendar": {"connected": True}, "voice": {"connected": True}, "email": {"connected": True}, "calling": {"enabled": True}}
    import pytest as _pytest
    mp = _pytest.MonkeyPatch()
    mp.setattr(ai_agents, "channel_status", channels)
    try:
        page = run(crew_feed.agent_page(db, ws_id, ws, rova_id))
        assert page["agent"]["name"] == "Calling agent"
        assert [job["key"] for job in page["jobs"]][:2] == ["first_call", "retries"]
        assert page["jobs"][0]["detail"].startswith("Within 2 min") and page["jobs"][0]["waiting"] == 1
        assert [entry["lead_id"] for entry in page["work"]["items"]] == [str(lead_id["_id"])]
        assert page["voice"]["ready"] is True

        # The owner rewrites "How it works" and the call questions.
        body = crew_feed.PlaybookEdit(section="how", text="Ask about their deadline first.\nNever push someone who is just exploring.")
        page = run(crew_feed.save_playbook(db, ws_id, ws, rova_id, body))
        how = next(section for section in page["playbook"]["sections"] if section["key"] == "how")
        assert how["source"] == "you" and how["lines"] == ["Ask about their deadline first.", "Never push someone who is just exploring."]
        page = run(crew_feed.save_playbook(db, ws_id, ws, rova_id, crew_feed.PlaybookEdit(section="questions", questions=["Budget?", " "])))
        assert next(section for section in page["playbook"]["sections"] if section["key"] == "questions")["lines"] == ["Budget?"]
        with _pytest.raises(HTTPException):
            run(crew_feed.save_playbook(db, ws_id, ws, rova_id, crew_feed.PlaybookEdit(section="business", text="x")))
    finally:
        mp.undo()

    stored = next(doc for doc in db.ai_agents.docs if str(doc["_id"]) == rova_id)
    assert "How it works (set by the owner, follow it)" in agent_prompt(ws, stored)
    # A plain first call now carries the owner's playbook edits and lessons; with neither it stays empty as before.
    brief = call_brief_for(stored, "first_call", "", {}, first_call=True)
    assert brief["first_call"] and "Never push someone who is just exploring." in brief["text"]
    plain = call_brief_for({**stored, "playbook_edits": {}, "memory": []}, "first_call", "", {}, first_call=True)
    assert plain["text"] == ""
    taught = call_brief_for({**stored, "playbook_edits": {}, "memory": [{"id": "m", "text": "Offer the portfolio on WhatsApp"}]}, "first_call", "", {}, first_call=True)
    assert "Offer the portfolio on WhatsApp" in taught["text"]

    # Putting a section back to the pre-built text.
    run(crew_feed.save_playbook(db, ws_id, ws, rova_id, crew_feed.PlaybookEdit(section="how", text="")))
    assert "how" not in (next(doc for doc in db.ai_agents.docs if str(doc["_id"]) == rova_id).get("playbook_edits") or {})


def test_lead_journey_tells_the_whole_story_with_agents(world):
    db, ws, ws_id = world
    run(ensure_agents(db, ws_id))
    arjun = lead(db, ws_id, "Arjun", source="google_sheet", qualification_status="qualified",
                 qualification_call={"status": "scheduled", "scheduled_for": at(90), "trigger_mode": "callback", "call_timestamp": at(-20),
                                     "engine_result": {"qualification_score": 72, "qualification_reason": "Budget fits"}},
                 lead_notes=[{"id": "n1", "kind": "ai_call", "created_at": at(-20)}, {"id": "n2", "source": "email", "body": "Sent details", "created_at": at(-10)}],
                 stage_history=[{"from": "new", "to": "ai_qualified", "at": at(-19), "source": "ai_call"}])
    lead_id = str(arjun["_id"])
    db.plivo_call_sessions.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "lead_id": lead_id, "status": "completed", "created_at": at(-25),
                                        "answered_at": at(-24), "engine_result": {"call_outcome": "CONNECTED", "call_summary": "Wants a 2BHK"},
                                        "crew_agent": {"agent_name": "Rova"}})
    db.automations.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "name": "Proposal follow-up", "steps": [{"id": "s1", "kind": "email", "label": "Nudge"}]})
    automation_id = str(db.automations.docs[-1]["_id"])
    db.automation_runs.docs.append({"_id": "r1", "workspace_id": ws_id, "automation_id": automation_id, "lead_id": lead_id, "step_id": "s1", "kind": "email",
                                    "run_at": at(60 * 24), "status": "scheduled", "agent_name": "Pitch"})
    story = run(crew_feed.lead_journey(db, ws_id, ws, lead_id))
    titles = [row["title"] for row in story["events"]]
    assert titles[0] == "Lead arrived" and story["events"][0]["text"] == "Google Sheet"
    assert "AI call · Talked" in titles and "Qualified" in titles and "Moved to Qualified" in titles and "Email" in titles
    assert titles.count("AI call · Talked") == 1   # the call note is not counted twice
    callback = next(row for row in story["events"] if row["title"] == "Call back")
    assert callback["state"] == "upcoming" and callback["editable"] and callback["source"] == "first_call" and callback["agent"] == "Calling agent"
    nudge = next(row for row in story["events"] if row["title"] == "Email · Nudge")
    assert nudge["agent"] == "Pitch" and nudge["node"] == f"step:{automation_id}:s1" and nudge["editable"]
    assert [row["at"] for row in story["events"]] == sorted(row["at"] for row in story["events"])
    with pytest.raises(HTTPException):
        run(crew_feed.lead_journey(db, ws_id, ws, str(ObjectId())))


def test_node_runs_list_real_leads_per_box(world):
    db, ws, ws_id = world
    run(ensure_agents(db, ws_id))
    kavya = lead(db, ws_id, "Kavya", qualification_status="not_qualified",
                 qualification_call={"call_timestamp": at(-5), "engine_result": {"qualification_score": 20, "disqualification_reason": "No budget"}})
    waiting = lead(db, ws_id, "Ravi", qualification_call={"status": "scheduled", "scheduled_for": at(30)})
    db.automations.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "name": "A", "steps": [{"id": "s1", "kind": "email"}]})
    automation_id = str(db.automations.docs[-1]["_id"])
    db.automation_runs.docs += [
        {"_id": "a", "workspace_id": ws_id, "automation_id": automation_id, "lead_id": str(kavya["_id"]), "step_id": "s1", "kind": "email", "run_at": at(-60), "finished_at": at(-59), "status": "done", "detail": "Sent"},
        {"_id": "b", "workspace_id": ws_id, "automation_id": automation_id, "lead_id": str(kavya["_id"]), "step_id": "s1", "kind": "email", "run_at": at(60), "status": "scheduled"}]
    qualify = run(crew_feed.node_runs(db, ws_id, ws, "qualify"))["items"]
    assert qualify[0]["lead_name"] == "Kavya" and qualify[0]["text"].startswith("No · score 20") and qualify[0]["tone"] == "bad"
    calling = run(crew_feed.node_runs(db, ws_id, ws, "calling"))["items"]
    assert calling[0]["lead_id"] == str(waiting["_id"]) and calling[0]["state"] == "upcoming"
    step = run(crew_feed.node_runs(db, ws_id, ws, f"step:{automation_id}:s1"))["items"]
    assert [row["id"] for row in step] == ["b", "a"] and step[0]["editable"] and not step[1].get("editable")
    assert len(run(crew_feed.node_runs(db, ws_id, ws, "sources"))["items"]) == 2
    with pytest.raises(HTTPException):
        run(crew_feed.node_runs(db, ws_id, ws, "nope"))


def test_a_call_with_no_result_and_a_lead_question_never_show_as_running(world):
    db, ws, ws_id = world
    run(ensure_agents(db, ws_id))
    asha = lead(db, ws_id, "Asha")
    dev = lead(db, ws_id, "Dev")
    db.plivo_call_sessions.docs += [
        {"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(asha["_id"]), "status": "started", "created_at": at(-300), "updated_at": at(-299)},   # result never came
        {"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(dev["_id"]), "status": "in_progress", "created_at": at(-2), "updated_at": at(-1)}]
    db.ai_ops_actions.docs.append({"_id": ObjectId(), "workspace_id": ws_id, "lead_id": str(dev["_id"]), "lead_name": "Dev", "kind": "lead_request",
                                   "status": "awaiting_admin", "scheduled_for": at(-60), "updated_at": at(-60)})
    items = run(crew_feed.feed(db, ws_id, ws))["items"]
    calls = {row["lead_name"]: row for row in items if row["source"] == "call"}
    assert calls["Asha"]["state"] == "failed" and calls["Asha"]["detail"] == "No result came back"
    assert calls["Dev"]["state"] == "running"
    ask = next(row for row in items if row["source"] == "action")
    assert ask["state"] == "needs_you" and not ask["editable"] and "answer them" in ask["detail"]
    assert run(crew_feed.flow(db, ws_id, ws))["calling"]["running"] == 1


def test_each_stage_move_says_who_moved_it_and_why():
    import crew_feed
    at = "2026-12-18T10:00:00+00:00"
    lead = {"lost_reason": "Bought elsewhere", "stage_history": [
        {"from": "new", "to": "contacted", "by": "AI", "source": "ai_call", "at": at},
        {"from": "contacted", "to": "lost", "by": "Rishabh", "source": "manual", "at": "2026-12-19T10:00:00+00:00"}]}
    sessions = [{"created_at": "2026-12-18T09:50:00+00:00", "engine_result": {"call_outcome": "CONNECTED", "summary": "Wants a quote for 3 rooms"}}]
    rows = crew_feed.stage_story(lead, sessions, [], {"new": "New", "contacted": "Contacted", "lost": "Lost"})
    assert rows[0]["by"] == "AI" and rows[0]["how"] == "after an AI call" and rows[0]["why"] == "Wants a quote for 3 rooms"
    assert rows[0]["from_label"] == "New" and rows[0]["to_label"] == "Contacted"
    assert rows[1]["by"] == "Rishabh" and rows[1]["why"] == "Bought elsewhere"
