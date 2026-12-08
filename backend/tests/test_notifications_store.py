"""The bell keeps only the newest 10 notifications per workspace. Fake database only."""
import asyncio

from bson import ObjectId

from models import Notification
from notifications_store import NOTIFICATION_LIMIT, add_notification, latest_notifications
from tests.fake_mongo import FakeDb


def test_each_insert_keeps_only_the_newest_ten_of_its_workspace():
    db = FakeDb()

    async def run():
        for number in range(14):
            await add_notification(db, {"workspace_id": "w1", "kind": "info", "title": f"n{number}", "created_at": f"2026-12-08T10:{number:02d}:00+00:00"})
        await add_notification(db, Notification(workspace_id="w2", title="other workspace"))
        return await latest_notifications(db, "w1")

    rows = asyncio.run(run())
    assert NOTIFICATION_LIMIT == 10
    assert [row["title"] for row in rows] == [f"n{number}" for number in range(13, 3, -1)]   # newest first
    assert len([doc for doc in db.notifications.docs if doc["workspace_id"] == "w1"]) == 10    # older rows are deleted, not hidden
    assert [doc["title"] for doc in db.notifications.docs if doc["workspace_id"] == "w2"] == ["other workspace"]
    assert all(doc["read"] is False for doc in db.notifications.docs)


def test_reading_the_list_shrinks_a_pile_left_from_before():
    db = FakeDb()
    db.notifications.docs.extend({"_id": ObjectId(), "workspace_id": "w1", "title": f"old{number}", "created_at": f"2026-11-01T10:{number:02d}:00+00:00"} for number in range(30))

    rows = asyncio.run(latest_notifications(db, "w1"))
    assert len(rows) == 10 and rows[0]["title"] == "old29"
    assert len(db.notifications.docs) == 10
