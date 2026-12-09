"""Due retries and callbacks: a try that places no call is closed, so the scheduler never repeats it."""
import asyncio
from datetime import datetime, timedelta, timezone

from bson import ObjectId

import due_calls
import google_sheets
from tests.fake_mongo import FakeDb

NOW = datetime(2026, 12, 8, 15, 30, tzinfo=timezone.utc)


def lead(db, minutes_late, **extra):
    doc = {"_id": ObjectId(), "workspace_id": "w1", "deleted_at": None,
           "qualification_call": {"status": "scheduled", "scheduled_for": (NOW - timedelta(minutes=minutes_late)).isoformat()}, **extra}
    asyncio.run(db.crm_leads.insert_one(doc))
    return doc["_id"]


def status(db, lead_id):
    return asyncio.run(db.crm_leads.find_one({"_id": lead_id}))["qualification_call"]


def test_a_skipped_start_closes_the_wait_and_the_next_lead_gets_its_turn():
    db = FakeDb()
    first, second = lead(db, 10), lead(db, 5)
    started = []

    async def start(db, ws_id, lead_id, request, auto, raise_on_error):
        started.append(lead_id)
        return {"status": "skipped", "reason": "qualification call already triggered"}

    asyncio.run(due_calls.run_due_call(db, now=NOW, start=start))
    assert status(db, first)["status"] == "skipped" and status(db, first)["skip_reason"] == "qualification call already triggered"
    asyncio.run(due_calls.run_due_call(db, now=NOW, start=start))
    assert started == [str(first), str(second)]
    assert asyncio.run(due_calls.run_due_call(db, now=NOW, start=start)) is None


def test_a_placed_or_moved_call_is_left_alone():
    db = FakeDb()
    placed = lead(db, 1)

    async def start(db, ws_id, lead_id, request, auto, raise_on_error):
        await db.crm_leads.update_one({"_id": ObjectId(lead_id)}, {"$set": {"qualification_call.status": "queued"}})
        return {"status": "queued"}

    asyncio.run(due_calls.run_due_call(db, now=NOW, start=start))
    assert status(db, placed)["status"] == "queued"


def test_automatic_calls_off_and_very_late_calls_are_not_placed():
    db = FakeDb()
    off, late = lead(db, 3, auto_qualification_enabled=False), lead(db, 7 * 24 * 60)

    async def start(*args, **kwargs):
        raise AssertionError("no call may be placed")

    asyncio.run(due_calls.run_due_call(db, now=NOW, start=start))
    asyncio.run(due_calls.run_due_call(db, now=NOW, start=start))
    assert status(db, off)["status"] == "skipped" and "off" in status(db, off)["skip_reason"]
    assert status(db, late)["status"] == "skipped" and "not placed late" in status(db, late)["skip_reason"]


def test_a_failing_sheet_waits_longer_after_each_failure():
    assert [google_sheets.sheet_retry_delay(n) for n in (1, 2, 3, 7, 20)] == [timedelta(minutes=m) for m in (1, 2, 4, 60, 60)]
    soon = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
    assert google_sheets.sheet_retry_waits({"sheet_retry_at": soon}) is True
    assert google_sheets.sheet_retry_waits({"sheet_retry_at": None}) is False


def test_a_claimed_call_is_not_taken_twice_and_the_batch_stops_when_nothing_is_due():
    db = FakeDb()
    taken = lead(db, 2)
    asyncio.run(db.crm_leads.update_one({"_id": taken}, {"$set": {"qualification_call.claimed_until": (NOW + timedelta(minutes=3)).isoformat()}}))
    assert asyncio.run(due_calls.run_due_call(db, now=NOW, start=None)) is None

    other = FakeDb()
    for minutes in (1, 2, 3):
        lead(other, minutes, auto_qualification_enabled=False)
    result = asyncio.run(due_calls.run_due_calls(other, budget_seconds=5))
    assert result == {"tried": 3, "statuses": ["skipped", "skipped", "skipped"]}


def test_lambda_maintenance_runs_due_calls_before_the_daily_run():
    source = open("lambda_handler.py", encoding="utf-8").read()
    assert source.index("run_due_calls(db") < source.index("ai_ops_tick(db")
