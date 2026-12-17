"""Meeting booking pages: free times and booking (in-memory database, no calendar or email is really used)."""
import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId
from fastapi import HTTPException

import ai_ops_meetings
import connectors
import meeting_booking as mb
from tests.fake_mongo import FakeDb

# Monday 14 Dec 2026, 09:00 in Asia/Kolkata (03:30 UTC).
NOW = datetime(2026, 12, 14, 3, 30, tzinfo=timezone.utc)
KOLKATA = {"timezone": "Asia/Kolkata", "duration_minutes": 30, "days": [0, 1, 2, 3, 4], "hours": {"start": "10:00", "end": "12:00"},
           "buffer_minutes": 0, "min_notice_hours": 0, "max_days_ahead": 30}


def utc(day, hour, minute=0):
    return datetime(2026, 12, day, hour, minute, tzinfo=timezone.utc)


def local_times(slots, tz="Asia/Kolkata"):
    from zoneinfo import ZoneInfo
    return [slot.astimezone(ZoneInfo(tz)).strftime("%a %H:%M") for slot in slots]


# ------------------------------------------------------------ slot maths
def test_slots_follow_the_days_and_hours_in_the_page_timezone():
    slots = mb.compute_slots(mb.page_settings(KOLKATA), [], NOW, utc(14, 0), utc(16, 0))
    # 10:00–12:00 Kolkata in 30-minute steps, ending by 12:00, Monday and Tuesday only (range ends Wed 05:30 local).
    assert local_times(slots) == ["Mon 10:00", "Mon 10:30", "Mon 11:00", "Mon 11:30", "Tue 10:00", "Tue 10:30", "Tue 11:00", "Tue 11:30"]
    assert slots[0] == utc(14, 4, 30)  # 10:00 IST is 04:30 UTC


def test_weekends_are_skipped_unless_chosen():
    saturday_on = {**KOLKATA, "days": [5]}
    slots = mb.compute_slots(mb.page_settings(saturday_on), [], NOW, utc(14, 0), utc(21, 0))
    assert set(local_times(slots)) == {"Sat 10:00", "Sat 10:30", "Sat 11:00", "Sat 11:30"}


def test_notice_hides_times_too_soon():
    soon = {**KOLKATA, "min_notice_hours": 2}  # now is 09:00 local, so nothing before 11:00 today
    slots = mb.compute_slots(mb.page_settings(soon), [], NOW, utc(14, 0), utc(14, 18))
    assert local_times(slots) == ["Mon 11:00", "Mon 11:30"]


def test_busy_times_and_the_buffer_block_overlapping_slots():
    busy = [(utc(14, 5, 0), utc(14, 5, 30))]  # 10:30–11:00 IST is taken
    plain = mb.compute_slots(mb.page_settings(KOLKATA), busy, NOW, utc(14, 0), utc(14, 18))
    assert local_times(plain) == ["Mon 10:00", "Mon 11:00", "Mon 11:30"]
    padded = mb.compute_slots(mb.page_settings({**KOLKATA, "buffer_minutes": 15}), busy, NOW, utc(14, 0), utc(14, 18))
    assert local_times(padded) == ["Mon 11:30"]  # 10:00 ends at 10:30 (+15 overlaps), 11:00 starts at 11:00 (−15 overlaps)


def test_long_meetings_must_end_inside_the_hours_and_short_ones_use_a_finer_step():
    hour = mb.compute_slots(mb.page_settings({**KOLKATA, "duration_minutes": 60}), [], NOW, utc(14, 0), utc(14, 18))
    assert local_times(hour) == ["Mon 10:00", "Mon 10:30", "Mon 11:00"]
    quarter = mb.compute_slots(mb.page_settings({**KOLKATA, "duration_minutes": 15, "hours": {"start": "10:00", "end": "11:00"}}), [], NOW, utc(14, 0), utc(14, 18))
    assert local_times(quarter) == ["Mon 10:00", "Mon 10:15", "Mon 10:30", "Mon 10:45"]


def test_max_days_ahead_stops_the_calendar():
    slots = mb.compute_slots(mb.page_settings({**KOLKATA, "max_days_ahead": 1}), [], NOW, utc(14, 0), utc(31, 0))
    assert {slot.astimezone(timezone.utc).day for slot in slots} == {14, 15}


def test_a_timezone_with_daylight_saving_keeps_local_hours():
    london = {**KOLKATA, "timezone": "Europe/London", "days": [6], "hours": {"start": "09:00", "end": "10:00"}, "max_days_ahead": 120}
    march = datetime(2027, 3, 27, tzinfo=timezone.utc)
    slots = mb.compute_slots(mb.page_settings(london), [], march - timedelta(days=1), march, march + timedelta(days=9))
    # 28 March 2027 the clocks go forward: 09:00 London is 08:00 UTC; a week earlier it would be 09:00 UTC.
    assert slots[0] == datetime(2027, 3, 28, 8, 0, tzinfo=timezone.utc) and local_times(slots, "Europe/London")[:2] == ["Sun 09:00", "Sun 09:30"]


def test_owner_settings_are_checked():
    ws = {"ai_ops": {"timezone": "Asia/Kolkata"}}
    page = mb.clean_page({"name": "Demo call"}, None, ws)
    assert page["timezone"] == "Asia/Kolkata" and page["duration_minutes"] == 30 and page["defaults"]["trigger_ai_call"] is False
    for bad in ({"duration_minutes": 25}, {"days": []}, {"hours": {"start": "18:00", "end": "10:00"}}, {"timezone": "Mars/Base"}, {"max_days_ahead": 0}):
        with pytest.raises(HTTPException):
            mb.clean_page(bad, page, ws)


def test_booking_needs_google_calendar_before_it_can_take_bookings(monkeypatch):
    monkeypatch.setattr(connectors, "calendar_for", AsyncMock(return_value=None))
    with pytest.raises(HTTPException) as refused:
        asyncio.run(mb.require_calendar(FakeDb(), "w1"))
    assert refused.value.status_code == 409 and "Google Calendar" in refused.value.detail
    monkeypatch.setattr(connectors, "calendar_for", AsyncMock(return_value=object()))
    asyncio.run(mb.require_calendar(FakeDb(), "w1"))  # connected: no error


def test_page_look_uses_the_shared_theme_and_reads_old_pages():
    page = mb.clean_page({"name": "Demo"}, None, {})
    assert page["appearance"]["mode"] == "auto" and page["appearance"]["radius"] == "rounded"
    custom = mb.clean_page({"appearance": {"mode": "custom", "background": "#101820", "text": "#F5F5F5", "radius": "pill"}}, page, {})
    assert custom["appearance"]["background"] == "#101820" and custom["appearance"]["theme"] == "dark" and custom["appearance"]["radius"] == "pill"
    with pytest.raises(HTTPException):
        mb.clean_page({"appearance": {"mode": "neon"}}, page, {})
    old = {"appearance": {"title": "Book", "accent": "#123456", "theme": "dark"}}
    look = mb.public_appearance(old)
    assert look["mode"] == "dark" and look["accent"] == "#123456" and look["title"] == "Book"


# ------------------------------------------------------------ booking
@pytest.fixture
def world(monkeypatch):
    db = FakeDb()
    ws_id, user_id = ObjectId(), ObjectId()
    sent = []

    async def fake_email(db_, ws, to, subject, html, reply_to="", to_owner=False):
        sent.append({"to": to, "subject": subject})
        return {"sent": True, "via": "platform", "error": ""}

    calendar = AsyncMock()
    calendar.name = "google"
    calendar.busy.return_value = [(utc(15, 5, 0), utc(15, 5, 30))]  # Tue 10:30 IST busy in Google
    calendar.create.return_value = {"event_id": "evt1", "link": "https://calendar/evt1", "meet_link": "https://meet.google.com/abc"}
    monkeypatch.setattr(connectors, "calendar_for", AsyncMock(return_value=calendar))
    monkeypatch.setattr(connectors, "send_workspace_email", fake_email)
    monkeypatch.setattr(ai_ops_meetings, "send_workspace_email", fake_email)
    monkeypatch.setattr(ai_ops_meetings, "text_lead", AsyncMock(return_value=False))

    async def setup():
        await db.users.insert_one({"_id": user_id, "email": "owner@example.com", "name": "Owner"})
        await db.workspaces.insert_one({"_id": ws_id, "user_id": str(user_id), "name": "Studio", "ai_ops": {"timezone": "Asia/Kolkata"}})
        await db.crm_settings.insert_one({"workspace_id": str(ws_id), "fields": [
            {"key": "full_name", "label": "Name", "active": True}, {"key": "phone", "label": "Phone", "active": True},
            {"key": "email", "label": "Email", "active": True}, {"key": "source", "label": "Source", "active": True}],
            "states": [{"key": "new", "label": "New", "order": 1}, {"key": "meeting", "label": "Meeting", "order": 2}]})
        page = {**mb.clean_page({"name": "Intro call", **KOLKATA, "questions": {"custom": [{"label": "Company size", "required": True}]}}, None, {}),
                "workspace_id": str(ws_id), "page_key": "bk_test", "status": "active", "stats": {"bookings": 0}}
        await db.booking_pages.insert_one(page)
        return await db.workspaces.find_one({"_id": ws_id}), await db.booking_pages.find_one({"page_key": "bk_test"})

    ws, page = asyncio.run(setup())
    return type("World", (), {"db": db, "ws": ws, "page": page, "sent": sent, "calendar": calendar})


CONTACT = {"name": "Asha Rao", "phone": "98765 43210", "country_code": "IN", "email": "asha@example.com", "note": "Pricing for 20 seats",
           "answers": {"q1": "50"}}


def test_free_slots_leave_out_calendar_busy_times_and_held_meetings(world):
    async def scenario():
        await world.db.ai_ops_meetings.insert_one({"workspace_id": str(world.ws["_id"]), "status": "confirmed", "start": utc(15, 4, 30).isoformat(), "duration_minutes": 30})
        return await mb.free_slots(world.db, world.ws, world.page, utc(15, 0), utc(15, 18), NOW)

    result = asyncio.run(scenario())
    assert result["calendar_checked"] is True and result["timezone"] == "Asia/Kolkata"
    # Tue 10:00 held by SalesMars, 10:30 busy in Google.
    assert result["slots"] == [utc(15, 5, 30).isoformat(), utc(15, 6, 0).isoformat()]


def test_booking_creates_the_lead_and_a_confirmed_meeting_and_tells_everyone(world, monkeypatch):
    events = AsyncMock(return_value=0)
    import automations
    monkeypatch.setattr(automations, "on_lead_event", events)

    result = asyncio.run(mb.book_slot(world.db, world.ws, world.page, utc(16, 4, 30), CONTACT, NOW))

    async def read():
        return await world.db.ai_ops_meetings.find({}).to_list(10), await world.db.crm_leads.find({}).to_list(10), await world.db.booking_pages.find_one({})
    meetings, leads, page = asyncio.run(read())
    assert result["lead_created"] is True and result["meeting_link"] == "https://meet.google.com/abc" and result["end"] == utc(16, 5, 0).isoformat()
    assert len(leads) == 1 and leads[0]["phone"] == "+919876543210" and leads[0]["source"] == "booking"
    assert leads[0]["status"] == "meeting" and "Meeting Booked" in leads[0]["tags"]
    assert any(entry["type"] == "meeting_booked" for entry in leads[0]["timeline"])
    assert any("Company size: 50" in note["body"] for note in leads[0]["lead_notes"])
    meeting = meetings[0]
    assert meeting["status"] == "confirmed" and meeting["source"] == "booking_page" and meeting["calendar_event_id"] == "evt1"
    assert meeting["booking_page_id"] == str(world.page["_id"]) and meeting["answers"][0]["answer"] == "50"
    subjects = {(mail["to"], mail["subject"].split(" · ")[0].split(":")[0]) for mail in world.sent}
    assert ("asha@example.com", "Your meeting is booked") in subjects and ("owner@example.com", "Meeting booked") in subjects
    assert page["stats"]["bookings"] == 1
    events.assert_awaited_once()


def test_the_same_person_booking_again_reuses_their_lead(world):
    async def scenario():
        await mb.book_slot(world.db, world.ws, world.page, utc(16, 4, 30), CONTACT, NOW)
        second = await mb.book_slot(world.db, world.ws, world.page, utc(17, 4, 30), {**CONTACT, "phone": "+91 99999 00000"}, NOW)  # same email
        return second, await world.db.crm_leads.count_documents({}), await world.db.ai_ops_meetings.count_documents({"status": "confirmed"})

    second, leads, meetings = asyncio.run(scenario())
    assert second["lead_created"] is False and leads == 1 and meetings == 2


def test_a_taken_or_closed_time_cannot_be_booked(world):
    async def scenario():
        await mb.book_slot(world.db, world.ws, world.page, utc(16, 4, 30), CONTACT, NOW)
        errors = []
        for start in (utc(16, 4, 30), utc(15, 5, 0), utc(16, 4, 40), utc(19, 4, 30)):  # taken, Google busy, off the grid, Saturday
            try:
                await mb.book_slot(world.db, world.ws, world.page, start, {**CONTACT, "email": "other@example.com", "phone": "9000000001"}, NOW)
            except HTTPException as exc:
                errors.append(exc.status_code)
        return errors

    assert asyncio.run(scenario()) == [409, 409, 409, 409]


def test_missing_details_are_refused_before_anything_is_saved(world):
    async def scenario():
        with pytest.raises(HTTPException) as caught:
            await mb.book_slot(world.db, world.ws, world.page, utc(16, 4, 30), {"name": "", "phone": "12", "answers": {}}, NOW)
        return caught.value, await world.db.ai_ops_meetings.count_documents({}), await world.db.crm_leads.count_documents({})

    error, meetings, leads = asyncio.run(scenario())
    assert error.status_code == 422 and set(error.detail["errors"]) == {"name", "phone", "q1"} and meetings == 0 and leads == 0


def test_booked_meetings_get_reminders_even_without_meetings_since(world):
    async def scenario():
        await mb.book_slot(world.db, world.ws, world.page, utc(15, 4, 30), CONTACT, NOW - timedelta(days=1))
        remind = AsyncMock()
        import ai_ops_meetings as meetings
        original = meetings.remind
        meetings.remind = remind
        try:
            import time
            await meetings.follow_ups_tick(world.db, utc(15, 3, 0), time.monotonic() + 60)
        finally:
            meetings.remind = original
        return remind

    assert asyncio.run(scenario()).await_count == 1


# ------------------------------------------------------------ public endpoints
@pytest.fixture
def client(world, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    app = FastAPI()
    app.include_router(mb.public_router, prefix="/api")
    app.state.db = world.db
    monkeypatch.setattr(mb, "utcnow", lambda: NOW)
    return TestClient(app)


def test_public_config_and_month_of_free_times(client, world):
    config = client.get("/api/public/booking/bk_test").json()
    assert config["business"] == "Studio" and config["duration_minutes"] == 30 and config["questions"]["custom"][0]["key"] == "q1"
    assert "workspace_id" not in config and "page_key" not in config
    slots = client.get("/api/public/booking/bk_test/slots", params={"month": "2026-12"}).json()
    assert slots["timezone"] == "Asia/Kolkata" and slots["slots"][0] == utc(14, 4, 30).isoformat()
    assert utc(15, 5, 0).isoformat() not in slots["slots"]  # Google busy
    assert client.get("/api/public/booking/bk_nope").status_code == 404
    assert client.get("/api/public/booking/bk_test/slots", params={"month": "2026-13"}).status_code == 422


def test_public_booking_honeypot_books_nothing_and_paused_pages_refuse(client, world):
    response = client.post("/api/public/booking/bk_test/book", json={**CONTACT, "start": utc(16, 4, 30).isoformat(), "_hp": "bot"})
    assert response.status_code == 200 and asyncio.run(world.db.ai_ops_meetings.count_documents({})) == 0
    asyncio.run(world.db.booking_pages.update_one({"page_key": "bk_test"}, {"$set": {"status": "paused"}}))
    assert client.post("/api/public/booking/bk_test/book", json={**CONTACT, "start": utc(16, 4, 30).isoformat()}).status_code == 409


def test_chat_booking_says_so_while_the_chat_engine_is_missing(client, monkeypatch):
    import sys
    monkeypatch.setitem(sys.modules, "website_chat", None)  # import fails as if the module did not exist
    response = client.post("/api/public/booking/bk_test/chat", json={"session_id": "s1", "message": "Tomorrow at 4?"})
    assert response.status_code == 503 and response.json()["detail"] == "Chat booking is being set up"
    assert client.post("/api/public/booking/bk_test/chat", json={"session_id": "", "message": "hi"}).status_code == 422


def test_embed_script_points_at_the_app(client, monkeypatch):
    monkeypatch.setenv("FRONTEND_URL", "https://salesmars.si/")
    body = client.get("/api/embed/booking.js").text
    assert 'var APP = "https://salesmars.si"' in body and "data-salesmars-booking" in body
