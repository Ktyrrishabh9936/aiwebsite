"""The faster read paths return what the slower ones did. Fake database only."""
import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from bson import ObjectId

import crm
import customer_lifecycle as lifecycle
import google_sheets
import workspace_access
from tests.fake_mongo import FakeDb

NOW = datetime.fromisoformat("2026-12-08T10:00:00+00:00")
SETTINGS = {"fields": crm.DEFAULT_FIELDS, "states": crm.DEFAULT_STATES}


def project(doc, fields):
    """What MongoDB returns for an inclusion projection: _id plus the named paths."""
    out = {"_id": doc["_id"]}
    for path in fields:
        head, _, rest = path.partition(".")
        if head not in doc:
            continue
        if not rest:
            out[head] = doc[head]
        elif isinstance(doc[head], dict) and rest in doc[head]:
            out.setdefault(head, {})[rest] = doc[head][rest]
    return out


def rich_leads():
    plan = {"total_amount": "1000", "stages": [{"id": "s1", "name": "Token", "amount": "400"}, {"id": "s2", "name": "Rest", "amount": "600"}]}
    return [
        {"_id": ObjectId(), "workspace_id": "ws1", "status": "new", "created_at": "2026-12-08T04:00:00+00:00", "phone": "p:+919999900000",
         "field_values": {"full_name": "Asha"}, "lead_notes": [{"body": "x" * 500}], "communication_summary": {"latest_summary": "long"},
         "qualification_call": {"status": "scheduled", "scheduled_for": "2026-12-09T05:00:00+00:00", "qualification_category": "hot",
                                "qualification_score": 80, "transcript": "t" * 4000, "evidence": [{"a": 1}]}},
        {"_id": ObjectId(), "workspace_id": "ws1", "status": "won", "customer_status": "customer", "created_at": "2026-11-20T04:00:00+00:00",
         "field_values": {"full_name": "Bharat", "phone": "+911111111111"}, "conversion_type": "payment_plan", "payment_plan": plan,
         "sales_assignment": {"sales_agent_id": "a1", "sales_agent_name": "Meera"}, "lead_plan": {"steps": [1, 2, 3]},
         "receipts": [{"id": "r1", "stage_id": "s1", "amount": "400", "status": "Paid", "payment_date": "2026-12-08", "receipt_number": "R-1"}]},
        {"_id": ObjectId(), "workspace_id": "ws1", "status": "won", "customer_status": "customer", "created_at": "2026-10-02T23:30:00+00:00",
         "full_name": "Chitra", "conversion_type": "single_payment", "payment_summary": {"total_amount": "900"},
         "receipts": [{"id": "r2", "amount": "300", "status": "", "created_at": "2026-12-01T09:00:00+00:00"},
                      {"id": "r3", "amount": "50", "status": "failed", "payment_date": "2026-12-02"}]},
        {"_id": ObjectId(), "workspace_id": "ws1", "status": "contacted", "created_at": "2026-12-07T20:00:00+00:00", "field_values": {"phone": "+912222222222"},
         "qualification_call": {"status": "completed", "scheduled_for": "2026-12-07T21:00:00+00:00"}},
    ]


def analytics(docs):
    data = crm.build_crm_analytics([crm.decorate_lead(doc, SETTINGS) for doc in docs], now=NOW, zone_name="Asia/Kolkata")
    data.pop("as_of")
    return data


def test_analytics_from_the_projected_fields_equal_analytics_from_whole_leads():
    full = rich_leads()
    trimmed = [project(doc, crm.LEAD_ANALYTICS_FIELDS) for doc in full]
    assert "lead_notes" not in trimmed[0] and "transcript" not in trimmed[0]["qualification_call"]
    assert analytics(trimmed) == analytics(full)
    assert analytics(full)["totals"]["leads"] == 4 and analytics(full)["scheduled_calls_total"] == 1


def test_customers_page_matches_each_customers_own_history(monkeypatch):
    async def run():
        db = FakeDb()
        roots = [{"_id": ObjectId(), "workspace_id": "ws1", "status": "won", "customer_status": "customer", "customer_id": None, "customer_deleted_at": None,
                  "converted_at": f"2026-12-0{i + 1}", "field_values": {"full_name": f"Customer {i}"}, "conversion_type": "single_payment",
                  "payment_summary": {"total_amount": "100"}, "receipts": [{"amount": "40", "status": "Paid"}]} for i in range(3)]
        repeats = [{"_id": ObjectId(), "workspace_id": "ws1", "status": "new", "customer_status": "lead", "customer_id": str(roots[0]["_id"]),
                    "deleted_at": None, "repeat_request": "More seats", "opportunity_kind": "upsell", "receipts": []},
                   {"_id": ObjectId(), "workspace_id": "ws1", "status": "won", "customer_status": "customer", "customer_id": str(roots[0]["_id"]),
                    "deleted_at": "2026-12-01", "conversion_type": "single_payment", "payment_summary": {"total_amount": "10"}, "receipts": [{"amount": "10"}]},
                   {"_id": ObjectId(), "workspace_id": "ws1", "status": "new", "customer_id": str(roots[2]["_id"]), "is_test_lead": True, "receipts": []}]
        db.crm_leads.docs = [*roots, *repeats, {"_id": ObjectId(), "workspace_id": "other", "status": "won", "customer_id": None, "receipts": []}]
        db.workspaces.docs = [{"_id": ObjectId("6a967ef2ad2739958e0bfc88"), "currency": "USD"}]
        ws_id = "ws1"
        # The shared fake has no skip(); the first page skips nothing.
        monkeypatch.setattr(type(db.crm_leads.find({})), "skip", lambda self, count: self, raising=False)
        request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=db)))
        lifecycle_oid = lifecycle.oid
        lifecycle.oid = lambda value: ObjectId(value) if ObjectId.is_valid(value) else value
        try:
            page = await lifecycle.customers("ws1", request, page=1, limit=25, search="")
            expected = [await lifecycle.customer_history(db, ws_id, str(root["_id"]), "INR") for root in sorted(roots, key=lambda r: r["converted_at"], reverse=True)]
        finally:
            lifecycle.oid = lifecycle_oid
        assert page["items"] == expected
        assert page["total"] == 3 and page["open_upsells"] == 1
        assert page["collected_total"] == "130" and len(page["items"][2]["deals"]) == 3
    asyncio.run(run())


def test_workspace_list_keeps_its_shape_with_the_trimmed_read(monkeypatch):
    async def run():
        db = FakeDb()
        user = {"_id": ObjectId()}
        mine = {"_id": ObjectId(), "user_id": str(user["_id"]), "name": "Royal Estates", "website_url": "royal.example", "created_at": "2026-12-01", "brain": {"big": "x" * 1000}}
        db.workspaces.docs = [mine]
        db.crm_leads.docs = [{"_id": ObjectId(), "workspace_id": str(mine["_id"]), "deleted_at": None}]
        db.lead_forms.docs = [{"_id": ObjectId(), "workspace_id": str(mine["_id"]), "status": "active"}]
        db.google_sheet_connections.docs = [{"_id": ObjectId(), "workspace_id": str(mine["_id"]), "spreadsheet_id": "abc"}]

        async def aggregate_rows(pipeline):
            for row in [{"_id": str(mine["_id"]), "count": 1}]:
                yield row
        db.crm_leads.aggregate = aggregate_rows

        async def walk(self):   # the shared fake's cursor cannot be walked with "async for"; Motor's can
            for row in self.docs:
                yield row
        monkeypatch.setattr(type(db.lead_forms.find({})), "__aiter__", walk, raising=False)
        rows = await workspace_access.accessible_workspaces(db, user)
        assert rows == [{"id": str(mine["_id"]), "name": "Royal Estates", "access_role": "owner", "website_url": "royal.example",
                         "lead_count": 1, "lead_sources": ["Google Sheet", "website"]}]
    asyncio.run(run())


def test_sheet_recovery_poll_waits_only_while_the_webhook_is_working():
    now = datetime(2026, 12, 8, 10, 0, tzinfo=timezone.utc)
    fresh = int((now + timedelta(days=3)).timestamp() * 1000)
    working = {"drive_watch_status": "active", "drive_watch_channel_id": "c1", "drive_watch_expiration": fresh,
               "last_sheet_check_at": (now - timedelta(seconds=40)).isoformat(), "last_sheet_error": None}
    assert google_sheets.recovery_poll_can_wait(working, now) is True
    assert google_sheets.recovery_poll_can_wait({**working, "last_sheet_check_at": (now - timedelta(seconds=200)).isoformat()}, now) is False
    assert google_sheets.recovery_poll_can_wait({**working, "drive_watch_status": "failed"}, now) is False
    assert google_sheets.recovery_poll_can_wait({**working, "drive_watch_channel_id": ""}, now) is False
    assert google_sheets.recovery_poll_can_wait({**working, "last_sheet_error": "Google Sheet sync failed."}, now) is False
    assert google_sheets.recovery_poll_can_wait({**working, "last_sheet_check_at": None}, now) is False
