"""Home summary: today's numbers are counted from stored records. Fake database only."""
import asyncio
from datetime import datetime

from bson import ObjectId

import home_summary
from tests.fake_mongo import FakeDb

NOW = datetime.fromisoformat("2026-12-08T10:00:00+00:00")   # 15:30 in Kolkata
WS = {"_id": ObjectId(), "ai_ops": {"timezone": "Asia/Kolkata"}}
WS_ID = str(WS["_id"])


def seed():
    db = FakeDb()
    lead = lambda **extra: {"_id": ObjectId(), "workspace_id": WS_ID, "deleted_at": None, **extra}
    called = lead(created_at="2026-12-08T04:00:00+00:00", source="meta_lead_ads", last_call_at="2026-12-08T04:05:00+00:00", field_values={"full_name": "Asha"})
    db.crm_leads.docs.extend([
        called,
        lead(created_at="2026-12-08T05:00:00+00:00", form_name="Landing page", qualification_call={"status": "scheduled", "scheduled_for": "2026-12-08T11:00:00+00:00"}),
        lead(created_at="2026-12-04T05:00:00+00:00", source="meta_lead_ads"),
        lead(created_at="2026-12-08T06:00:00+00:00", source="meta_lead_ads", is_test_lead=True),      # a test lead is not counted
        lead(created_at="2026-11-20T05:00:00+00:00", source="referral"),                              # older than the 7-day window
    ])
    action = lambda **extra: {"_id": ObjectId(), "workspace_id": WS_ID, "agent_id": "a1", "agent_role": "follow_up", "lead_id": str(called["_id"]), "lead_name": "Asha", **extra}
    db.ai_ops_actions.docs.extend([
        action(kind="call", status="done", updated_at="2026-12-08T05:00:00+00:00", call_session_id="s1", call_outcome="CONNECTED"),
        action(kind="call", status="skipped", updated_at="2026-12-08T06:00:00+00:00", skip_reason="do_not_call", result="Asha is marked do-not-call."),
        action(kind="email", status="cancelled", updated_at="2026-12-08T06:30:00+00:00", result="Cancelled by owner@example.com."),   # the owner's own decision
        action(kind="call", status="scheduled", updated_at="2026-12-07T06:00:00+00:00", scheduled_for="2026-12-08T12:00:00+00:00"),
        action(kind="call", status="failed", updated_at="2026-12-07T06:00:00+00:00", skip_reason="call_refused"),                     # yesterday
    ])
    db.lead_plans.docs.extend([
        {"_id": ObjectId(), "workspace_id": WS_ID, "status": "pending", "lead_name": "Asha", "lead_id": str(called["_id"]), "created_at": "2026-12-08T05:10:00+00:00", "source": "ai"},
        {"_id": ObjectId(), "workspace_id": WS_ID, "status": "approved", "lead_name": "Bharat", "lead_id": "x", "created_at": "2026-12-08T03:00:00+00:00", "source": "rules"},
        {"_id": ObjectId(), "workspace_id": WS_ID, "status": "pending", "lead_name": "Old", "lead_id": "y", "created_at": "2026-12-01T03:00:00+00:00", "source": "ai"},
    ])
    db.plivo_call_sessions.docs.extend([
        {"_id": ObjectId(), "workspace_id": WS_ID, "created_at": "2026-12-08T04:05:00+00:00", "answered_at": "2026-12-08T04:05:20+00:00"},
        {"_id": ObjectId(), "workspace_id": WS_ID, "created_at": "2026-12-08T05:00:00+00:00", "answered_at": None},
    ])
    task = lambda when: {"_id": ObjectId(), "workspace_id": WS_ID, "source": "crm_reminder", "status": "pending", "lead_id": str(called["_id"]), "title": "Send quote", "scheduled_time": when}
    db.tasks.docs.extend([task("2026-12-08T12:00:00+00:00"), task("2026-12-08T03:00:00+00:00"), task("2026-12-10T12:00:00+00:00")])
    return db


def test_home_summary_counts_today_from_stored_records():
    data = asyncio.run(home_summary.summary(seed(), WS, NOW))
    assert data["day_start"] == "2026-12-07T18:30:00+00:00"
    assert data["new_leads"]["today"] == 2 and data["new_leads"]["week"] == 3 and data["new_leads"]["called_today"] == 1
    assert data["new_leads"]["sources"][0] == {"source": "meta_lead_ads", "today": 1, "week": 2}
    assert {"source": "Landing page", "today": 1, "week": 1} in data["new_leads"]["sources"]
    assert data["followups"]["due_today"] == 1 and data["followups"]["overdue"] == 1
    assert [item["title"] for item in data["followups"]["next"]] == ["Send quote", "Send quote"]
    assert data["calls"] == {"placed": 2, "answered": 1, "to_place": 2, "last_at": "2026-12-08T05:00:00+00:00"}
    assert data["strategist"]["plans_written"] == 2 and data["strategist"]["approved"] == 1 and data["strategist"]["waiting"] == 2
    assert data["strategist"]["from_template"] == 1 and data["strategist"]["last"]["lead_name"] == "Asha"
    role = next(row for row in data["roles"] if row["role"] == "follow_up")
    assert role["calls_placed"] == 1 and role["calls_answered"] == 1 and role["skipped"] == 2 and role["planned"] == 1
    assert data["stopped_total"] == 1 and data["stopped"][0]["skip_reason"] == "do_not_call" and data["stopped"][0]["text"] == "Asha is marked do-not-call."


def test_lead_source_follows_the_leads_filter_order():
    assert home_summary.lead_source({"field_values": {"source": "Referral"}, "form_name": "Form"}) == "Referral"
    assert home_summary.lead_source({"utm": {"utm_source": "google"}}) == "google"
    assert home_summary.lead_source({}) == "manual"
