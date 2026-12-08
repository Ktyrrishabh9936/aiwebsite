"""Team member view: lost reason, past follow-ups on permitted leads only, and the tag filter. Fake database only."""
import asyncio
from types import SimpleNamespace

import pytest
from bson import ObjectId
from fastapi import HTTPException

import memberships
from tests.fake_mongo import FakeDb

WS_ID = str(ObjectId())
AGENT = "agent-1"
USER = {"_id": ObjectId(), "name": "Ravi", "email": "ravi@example.com"}
MEMBERSHIP = {"role": "sales_agent", "sales_person_id": AGENT}


def seed():
    db = FakeDb()
    mine = {"_id": ObjectId(), "workspace_id": WS_ID, "deleted_at": None, "status": "lost", "full_name": "Asha", "sales_assignment": {"sales_agent_id": AGENT}, "tags": ["Hot"]}
    other = {"_id": ObjectId(), "workspace_id": WS_ID, "deleted_at": None, "status": "new", "full_name": "Bharat", "sales_assignment": {"sales_agent_id": "agent-2"}}
    db.crm_leads.docs.extend([mine, other])
    task = lambda lead, status, when: {"_id": ObjectId(), "workspace_id": WS_ID, "source": "crm_reminder", "lead_id": str(lead["_id"]), "status": status, "title": f"{status} {when}",
                                       "scheduled_time": when, "updated_at": when}
    db.tasks.docs.extend([task(mine, "done", "2026-12-01T10:00:00+00:00"), task(mine, "done", "2026-12-05T10:00:00+00:00"), task(mine, "cancelled", "2026-12-03T10:00:00+00:00"),
                          task(mine, "pending", "2026-12-09T10:00:00+00:00"), task(other, "done", "2026-12-06T10:00:00+00:00")])
    return db, mine, other


def request_for(db):
    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=db)))


@pytest.fixture
def member(monkeypatch):
    async def context(request, db, ws_id):
        return USER, {"_id": ObjectId(WS_ID)}, MEMBERSHIP
    monkeypatch.setattr(memberships, "member_context", context)


def test_past_follow_ups_list_only_the_members_leads_newest_first(member):
    db, mine, _ = seed()
    done = asyncio.run(memberships.member_follow_ups(WS_ID, request_for(db), status="done", offset=0, limit=50))
    assert [item["title"] for item in done["items"]] == ["done 2026-12-05T10:00:00+00:00", "done 2026-12-01T10:00:00+00:00"]   # Bharat's follow-up is not theirs
    assert done["total"] == 2 and all(item["lead_name"] == "Asha" for item in done["items"])
    cancelled = asyncio.run(memberships.member_follow_ups(WS_ID, request_for(db), status="cancelled", offset=0, limit=50))
    assert [item["status"] for item in cancelled["items"]] == ["cancelled"]


def test_member_can_save_why_a_lead_was_lost_only_while_it_is_lost():
    db, mine, _ = seed()
    asyncio.run(memberships.apply_member_update(db, WS_ID, USER, dict(mine), {"lost_reason": "  Chose   a competitor "}))
    saved = db.crm_leads.docs[0]
    assert saved["lost_reason"] == "Chose a competitor"
    assert memberships.safe_lead(saved)["lost_reason"] == "Chose a competitor"
    asyncio.run(memberships.apply_member_update(db, WS_ID, USER, dict(saved), {"status": "new"}))
    assert db.crm_leads.docs[0]["lost_reason"] == ""                     # cleared when the lead leaves Lost
    with pytest.raises(HTTPException):
        asyncio.run(memberships.apply_member_update(db, WS_ID, USER, dict(saved), {"lost_reason": 5}))
    with pytest.raises(HTTPException):
        asyncio.run(memberships.apply_member_update(db, WS_ID, USER, dict(saved), {"tags": ["x"]}))   # still only stage, fields and reason
