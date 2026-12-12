"""Welcome series: five emails over the first week, sent once each, only to new accounts. In-memory database only."""
import asyncio
from datetime import datetime, timedelta, timezone

from bson import ObjectId

import welcome_series as ws_mod
from tests.fake_mongo import FakeDb

CREATED = datetime(2026, 12, 12, 9, tzinfo=timezone.utc)


def setup(monkeypatch):
    sent = []

    async def fake_send(to, subject, body):
        sent.append((to, subject, body))
    monkeypatch.setattr(ws_mod, "send_email", fake_send)
    monkeypatch.setenv("FRONTEND_URL", "https://salesmars.si")
    return sent


async def new_user(db, email="riya@example.com", workspace=True):
    user = {"_id": ObjectId(), "name": "Riya Sharma", "email": email, "created_at": CREATED.isoformat()}
    await db.users.insert_one(user)
    first = await ws_mod.start(db, user)
    ws = None
    if workspace:
        ws = {"_id": ObjectId(), "user_id": str(user["_id"]), "name": "Riya Homes", "created_at": CREATED.isoformat()}
        await db.workspaces.insert_one(ws)
    return user, ws, first


def test_email_one_is_returned_at_sign_up_and_the_rest_follow_on_schedule(monkeypatch):
    sent = setup(monkeypatch)
    monkeypatch.setattr(ws_mod, "_already_done", lambda db, step, ws: asyncio.sleep(0, False))

    async def run():
        db = FakeDb()
        user, ws, (subject, body) = await new_user(db)
        assert subject == "Welcome to SalesMars" and "Hi Riya," in body and "because you created a SalesMars account" in body
        assert await ws_mod.send_due(db, CREATED + timedelta(hours=23)) == 0           # day 1 not reached
        assert await ws_mod.send_due(db, CREATED + timedelta(days=1)) == 1
        assert await ws_mod.send_due(db, CREATED + timedelta(days=1, minutes=1)) == 0  # never twice
        assert await ws_mod.send_due(db, CREATED + timedelta(days=30)) == 1            # late: one at a time, in order
        for _ in range(3):
            await ws_mod.send_due(db, CREATED + timedelta(days=30))
        state = (await db.users.find_one({"_id": user["_id"]}))["welcome_series"]
        assert state["sent"] == [1, 2, 3, 4, 5] and state["done"] is True
        assert [row[1] for row in sent] == ["Hear your AI call you in one minute", "Teach your AI how you sell",
                                            "Let new leads reach your AI on their own", "Your first week with SalesMars"]
        assert f"https://salesmars.si/app/w/{ws['_id']}/agents/voice" in sent[0][2]
        assert f"https://salesmars.si/app/w/{ws['_id']}/brain" in sent[1][2]
        assert "support@arevei.com" in sent[3][2]
        assert await ws_mod.send_due(db, CREATED + timedelta(days=60)) == 0
    asyncio.run(run())


def test_existing_accounts_never_get_the_series(monkeypatch):
    sent = setup(monkeypatch)

    async def run():
        db = FakeDb()
        await db.users.insert_one({"_id": ObjectId(), "name": "Old", "email": "old@example.com", "created_at": "2026-01-01T00:00:00+00:00"})
        assert await ws_mod.send_due(db, CREATED + timedelta(days=10)) == 0
    asyncio.run(run())
    assert sent == []


def test_steps_already_done_are_skipped(monkeypatch):
    sent = setup(monkeypatch)

    async def run():
        db = FakeDb()
        user, ws, _ = await new_user(db)
        await db.google_sheet_connections.insert_one({"workspace_id": str(ws["_id"]), "spreadsheet_id": "sheet1"})
        monkeypatch.setattr("managed_voice.voice_agent_state", lambda db, ws_id: asyncio.sleep(0, {"active_type": "master"}))
        for day in (1, 3, 5, 7):
            await ws_mod.send_due(db, CREATED + timedelta(days=day))
        state = (await db.users.find_one({"_id": user["_id"]}))["welcome_series"]
        assert state["skipped"] == [2, 4] and state["sent"] == [1, 3, 5] and state["done"] is True
    asyncio.run(run())
    assert [row[1] for row in sent] == ["Teach your AI how you sell", "Your first week with SalesMars"]


def test_without_a_workspace_links_go_back_to_setup_and_brain_ready_points_to_strategy(monkeypatch):
    setup(monkeypatch)
    _, body = ws_mod.build_email(2, "Riya")
    assert "https://salesmars.si/welcome" in body and "/app/w/" not in body
    _, body = ws_mod.build_email(3, "Riya", "abc", brain_ready=True)
    assert "/app/w/abc/brain/strategy" in body and "Set your sales strategy" in body
    subject, body = ws_mod.build_email(1, "<b>x</b>")
    assert "<b>x</b>" not in body and "Welcome · 1 of 5" in body
