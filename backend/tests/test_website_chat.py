"""Website chat: the chat engine with a scripted model (in-memory database; no model, calendar, email or call is really used)."""
import asyncio
import json
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import manager_model
import meeting_booking
import website_chat as wc
from tests.fake_mongo import FakeDb


def call(tool_name, **args):
    return {"id": f"c-{tool_name}-{len(json.dumps(args))}", "type": "function", "function": {"name": tool_name, "arguments": json.dumps(args)}}


def scripted(monkeypatch, *answers):
    """Make the model return these answers in order; records what it was given."""
    queue, seen = list(answers), []

    async def fake(model_id, system, messages, tools):
        seen.append({"system": system, "messages": list(messages), "tools": [tool["function"]["name"] for tool in tools]})
        return queue.pop(0)

    monkeypatch.setattr(manager_model, "tool_turn", fake)
    return seen


@pytest.fixture
def world(monkeypatch):
    db = FakeDb()
    ws_id = ObjectId()
    import automations
    monkeypatch.setattr(automations, "on_lead_event", AsyncMock(return_value=0))

    async def setup():
        await db.workspaces.insert_one({"_id": ws_id, "name": "Studio", "ai_ops": {"timezone": "Asia/Kolkata"},
                                        "brain": {"business_profile": {"company_name": "Studio", "offers": "Interior design"}}})
        await db.crm_settings.insert_one({"workspace_id": str(ws_id), "fields": [
            {"key": "full_name", "label": "Name", "active": True}, {"key": "phone", "label": "Phone", "active": True},
            {"key": "email", "label": "Email", "active": True}, {"key": "source", "label": "Source", "active": True}],
            "states": [{"key": "new", "label": "New", "order": 1}]})
        widget = {**wc.clean_widget({"name": "Site chat", "call_me_enabled": True, "allowed_origins": ["studio.com"]}),
                  "workspace_id": str(ws_id), "widget_key": "wc_test", "status": "active", "stats": {"conversations": 0, "leads": 0, "bookings": 0}}
        await db.website_chat_widgets.insert_one(widget)
        ws = await db.workspaces.find_one({"_id": ws_id})
        widget = await db.website_chat_widgets.find_one({"widget_key": "wc_test"})
        return ws, widget, await wc.widget_scope(db, ws, widget)

    ws, widget, scope = asyncio.run(setup())
    return type("World", (), {"db": db, "ws": ws, "widget": widget, "scope": scope, "ws_id": str(ws_id)})


def leads(world):
    return asyncio.run(world.db.crm_leads.find({"workspace_id": world.ws_id}).to_list(50))


def test_the_agent_answers_from_its_prompt_and_saves_a_lead_only_once(world, monkeypatch):
    seen = scripted(monkeypatch,
                    {"role": "assistant", "content": "We design homes. May I have your name and phone number?"},
                    {"role": "assistant", "content": "", "tool_calls": [call("save_contact", name="Asha", phone="98765 43210", interest="2BHK interior")]},
                    {"role": "assistant", "content": "Thanks Asha, the team will call you."},
                    {"role": "assistant", "content": "", "tool_calls": [call("save_contact", name="Asha", phone="+919876543210", email="asha@example.com")]},
                    {"role": "assistant", "content": "Noted your email too."})
    first = asyncio.run(wc.run_turn(world.db, world.scope, "session-0001", "What do you do?"))
    assert first["reply"].startswith("We design homes") and first["ask"] == "phone" and first["lead_saved"] is False
    assert "website chat agent" in seen[0]["system"] and "Interior design" in seen[0]["system"]  # agent_prompt with the business facts
    assert seen[0]["tools"] == ["find_free_times", "book_meeting", "save_contact", "ask_owner", "request_call"]

    second = asyncio.run(wc.run_turn(world.db, world.scope, "session-0001", "Asha, 98765 43210"))
    assert second["lead_saved"] is True and "ask" not in second
    asyncio.run(wc.run_turn(world.db, world.scope, "session-0001", "asha@example.com"))
    rows = leads(world)
    assert len(rows) == 1
    lead = rows[0]
    assert lead["source"] == "website_chat" and lead["phone"] == "+919876543210" and lead["email"] == "asha@example.com"
    notes = [note for note in lead.get("lead_notes") or [] if note.get("source") == "website_chat"]
    assert len(notes) == 1 and "Visitor: asha@example.com" in notes[0]["body"]  # one note per conversation, rewritten
    widget = asyncio.run(world.db.website_chat_widgets.find_one({"widget_key": "wc_test"}))
    assert widget["stats"]["leads"] == 1 and widget["stats"]["conversations"] == 1
    # The model is reminded of what the visitor already gave.
    assert "+919876543210" in seen[-1]["system"]


def test_no_lead_without_a_phone_or_email(world, monkeypatch):
    scripted(monkeypatch,
             {"role": "assistant", "content": "", "tool_calls": [call("save_contact", name="Ravi")]},
             {"role": "assistant", "content": "Could you share your phone number?"})
    result = asyncio.run(wc.run_turn(world.db, world.scope, "session-0002", "I am Ravi"))
    assert result["lead_saved"] is False and leads(world) == []


def test_free_times_become_buttons_and_booking_goes_through_book_slot(world, monkeypatch):
    monkeypatch.setattr(meeting_booking, "free_slots", AsyncMock(return_value={"slots": ["2026-12-17T04:30:00+00:00", "2026-12-17T05:00:00+00:00"], "timezone": "Asia/Kolkata"}))
    booked = AsyncMock(return_value={"meeting_id": "m1", "lead_id": "abc", "lead_created": True, "start": "2026-12-17T05:00:00+00:00",
                                      "end": "2026-12-17T05:30:00+00:00", "meeting_link": "https://meet.google.com/x", "timezone": "Asia/Kolkata", "duration_minutes": 30})
    monkeypatch.setattr(meeting_booking, "book_slot", booked)
    scripted(monkeypatch,
             {"role": "assistant", "content": "", "tool_calls": [call("find_free_times", date_from="2026-12-17")]},
             {"role": "assistant", "content": "I have Thu 10:00 AM or 10:30 AM."},
             {"role": "assistant", "content": "", "tool_calls": [call("book_meeting", start="Thu 17 Dec, 10:30 AM", name="Asha", phone="9876543210", note="Kitchen")]},
             {"role": "assistant", "content": "Booked!"})
    offer = asyncio.run(wc.run_turn(world.db, world.scope, "session-0003", "Can we meet Thursday?", "Asia/Kolkata"))
    assert [slot["label"] for slot in offer["slots"]] == ["Thu 17 Dec, 10:00 AM", "Thu 17 Dec, 10:30 AM"]
    done = asyncio.run(wc.run_turn(world.db, world.scope, "session-0003", "Book Thu 17 Dec, 10:30 AM. Asha 9876543210", "Asia/Kolkata"))
    assert done["booked"] == {"start": "2026-12-17T05:00:00+00:00", "end": "2026-12-17T05:30:00+00:00", "meeting_link": "https://meet.google.com/x"}
    assert done["slots"] == []
    args, kwargs = booked.call_args
    assert args[3] == "2026-12-17T05:00:00+00:00"  # the label was turned back into the offered start
    assert args[4]["name"] == "Asha" and args[4]["note"] == "Kitchen" and kwargs["via"] == "website_chat"
    session = asyncio.run(world.db.website_chat_sessions.find_one({"_id": "wc:%s:session-0003" % world.widget["_id"]}))
    assert session["lead_id"] == "abc" and session["booked"]["meeting_link"]


def test_a_taken_time_is_reported_back_to_the_model(world, monkeypatch):
    monkeypatch.setattr(meeting_booking, "book_slot", AsyncMock(side_effect=HTTPException(409, "That time is no longer free.")))
    seen = scripted(monkeypatch,
                    {"role": "assistant", "content": "", "tool_calls": [call("book_meeting", start="2026-12-17T05:00:00+00:00", name="A", phone="9876543210")]},
                    {"role": "assistant", "content": "Sorry, that time just went. Another?"})
    result = asyncio.run(wc.run_turn(world.db, world.scope, "session-0004", "Book it"))
    assert "booked" not in result and "no longer free" in seen[-1]["messages"][-1]["content"]


def test_the_model_failing_gives_an_honest_reply(world, monkeypatch):
    async def broken(*args):
        raise RuntimeError("down")
    monkeypatch.setattr(manager_model, "tool_turn", broken)
    result = asyncio.run(wc.run_turn(world.db, world.scope, "session-0005", "Hello"))
    assert "cannot answer right now" in result["reply"]


def test_a_conversation_has_a_length_limit(world, monkeypatch):
    scripted(monkeypatch)
    asyncio.run(world.db.website_chat_sessions.insert_one({"_id": f"wc:{world.widget['_id']}:session-0006", "workspace_id": world.ws_id,
                                                          "transcript": [{"role": "visitor", "text": "hi"}] * wc.MAX_VISITOR_MESSAGES}))
    result = asyncio.run(wc.run_turn(world.db, world.scope, "session-0006", "one more"))
    assert result.get("limit") is True


def test_hourly_rate_limit_and_website_check():
    db = FakeDb()

    async def burst():
        for _ in range(3):
            await wc.hourly(db, "k", 3)
        await wc.hourly(db, "k", 3)

    with pytest.raises(HTTPException) as error:
        asyncio.run(burst())
    assert error.value.status_code == 429
    widget = {"allowed_origins": ["studio.com"]}
    wc.check_parent(widget, "https://www.studio.com")
    wc.check_parent(widget, "")  # opened directly (owner preview)
    with pytest.raises(HTTPException):
        wc.check_parent(widget, "https://evil.example")


def test_call_me_places_a_real_call_or_says_honestly_it_could_not(world, monkeypatch):
    import plivo_calls
    starter = AsyncMock(return_value={"status": "failed", "error": "Choose a plan to make AI calls"})
    monkeypatch.setattr(plivo_calls, "start_qualification_call", starter)
    session = {"_id": "wc:x:session-0007", "transcript": [{"role": "visitor", "text": "call me"}]}
    failed = asyncio.run(wc.place_call(world.db, world.scope, session, "Asha", "9876543210"))
    assert failed["ok"] is False and "call you back" in failed["message"]
    assert starter.call_args.kwargs["call_brief"]["first_call"] is True and starter.call_args.kwargs["auto"] is False
    notices = asyncio.run(world.db.notifications.find({}).to_list(10))
    assert any("could not start" in item["title"] for item in notices)
    starter.return_value = {"status": "started", "session_id": "s1"}
    ok = asyncio.run(wc.place_call(world.db, world.scope, session, "Asha", "9876543210"))
    assert ok["ok"] is True and "+919876543210" in ok["message"]
    assert len(leads(world)) == 1  # same person, one lead


def test_booking_chat_turn_returns_the_booking_page_shape(world, monkeypatch):
    scripted(monkeypatch, {"role": "assistant", "content": "Which day suits you?"})
    page = {"_id": ObjectId(), "name": "Intro", "timezone": "Asia/Kolkata", "duration_minutes": 30, "default_country": "IN"}

    class FakeRequest:
        async def body(self):
            return json.dumps({"timezone": "Europe/London", "message": "hi"}).encode()

    result = asyncio.run(wc.booking_chat_turn(world.db, world.ws, page, "session-0008", "I want a meeting", FakeRequest()))
    assert result["reply"] == "Which day suits you?" and result["slots"] == [] and "lead_saved" not in result


def test_chat_script_is_served_with_the_app_and_api_addresses(monkeypatch):
    monkeypatch.setenv("FRONTEND_URL", "https://salesmars.si")
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.salesmars.si")
    app = FastAPI()
    app.include_router(wc.public_router, prefix="/api")
    response = TestClient(app).get("/api/embed/chat.js")
    assert response.status_code == 200 and "javascript" in response.headers["content-type"]
    assert response.headers["access-control-allow-origin"] == "*"
    assert 'APP = "https://salesmars.si"' in response.text and 'API = "https://api.salesmars.si/api"' in response.text
    assert "data-key" in response.text


def test_owner_settings_are_cleaned():
    with pytest.raises(HTTPException):  # a colour that is not a hex code is refused, not silently replaced
        wc.clean_widget({"appearance": {"accent": "red"}})
    widget = wc.clean_widget({"appearance": {"position": "middle", "greeting": "Hello there"}, "allowed_origins": ["https://Studio.com/"]})
    assert widget["appearance"]["accent"] == "#FF5A1F" and widget["appearance"]["position"] == "right" and widget["appearance"]["mode"] == "auto"
    assert widget["appearance"]["greeting"] == "Hello there" and widget["allowed_origins"] == ["studio.com"]
    assert widget["call_me_enabled"] is False and widget["voice_enabled"] is True and widget["defaults"]["source_label"] == "Website chat"


def test_creating_and_listing_chats_returns_the_widget(world, monkeypatch):
    """The owner's create and list calls (a missing widget_out once made both fail with 500 on live)."""
    async def no_agents(db, ws_id):
        return None
    import ai_agents
    monkeypatch.setattr(ai_agents, "ensure_agents", no_agents)
    monkeypatch.setattr(wc, "load_ws", AsyncMock(return_value=world.ws))
    monkeypatch.setattr(wc, "calling_ready", AsyncMock(return_value=False))
    request = type("Req", (), {})()
    monkeypatch.setattr(wc, "db_from", lambda _request: world.db)
    body = {"name": "Website chat", "booking_enabled": False, "appearance": {"mode": "auto", "accent": "#FF5A1F", "radius": "rounded", "font": "inherit"}}
    created = asyncio.run(wc.create_widget(world.ws_id, request, body))
    assert created["name"] == "Website chat" and created["widget_key"] and created["appearance"]["mode"] == "auto"
    listed = asyncio.run(wc.list_widgets(world.ws_id, request))
    assert len(listed["items"]) == 2 and all("appearance" in item for item in listed["items"])
