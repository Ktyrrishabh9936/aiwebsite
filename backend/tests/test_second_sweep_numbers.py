"""Numbers that must be true: analytics totals, customer totals and workspace lead counts. Fake database only."""
import asyncio
from datetime import datetime
from types import SimpleNamespace

from bson import ObjectId

import crm
import customer_lifecycle as lifecycle
import workspace_access
from tests.fake_mongo import FakeDb, matches

NOW = datetime.fromisoformat("2026-12-08T10:00:00+00:00")


def lead(created, customer=False, **extra):
    return {"_id": ObjectId(), "status": "won" if customer else "new", "customer_status": "customer" if customer else "lead",
            "created_at": created, "field_values": {"full_name": "Lead"}, "receipts": [], **extra}


def test_customers_for_a_period_come_only_from_leads_created_in_that_period():
    leads = [lead("2026-12-02T08:00:00+00:00", customer=True), lead("2026-12-03T08:00:00+00:00"),
             lead("2026-11-10T08:00:00+00:00", customer=True), lead("2026-11-11T08:00:00+00:00", customer=True),
             lead("2025-03-01T08:00:00+00:00", customer=True)]
    data = crm.build_crm_analytics(leads, now=NOW)
    assert data["totals"]["customers"] == 4                      # all time
    assert data["this_month_totals"]["customers"] == 1           # was 4: the all-time count shown as this month's
    assert {row["month"]: row["customers"] for row in data["month_buckets"]} == {"2025-03": 1, "2026-11": 2, "2026-12": 1}
    assert crm.build_crm_analytics([], now=NOW)["this_month_totals"]["customers"] == 0


def test_scheduled_calls_report_their_true_total_beside_the_next_ten():
    leads = [lead("2026-12-01T08:00:00+00:00", id=f"l{i}", qualification_call={"status": "scheduled", "scheduled_for": f"2026-12-09T{i:02d}:00:00+00:00"}) for i in range(14)]
    data = crm.build_crm_analytics(leads + [lead("2026-12-01T08:00:00+00:00", qualification_call={"status": "completed"})], now=NOW)
    assert len(data["scheduled_calls"]) == 10 and data["scheduled_calls_total"] == 14
    assert data["scheduled_calls"][0]["scheduled_for"] == "2026-12-09T00:00:00+00:00"
    assert crm.build_crm_analytics([], now=NOW)["scheduled_calls_total"] == 0


def test_analytics_overview_counts_every_lead_past_five_thousand(monkeypatch):
    async def run():
        db = FakeDb()
        db.crm_leads.docs = [{"_id": ObjectId(), "workspace_id": "ws1", "status": "new", "created_at": "2026-12-01T08:00:00+00:00",
                              "receipts": [{"amount": "10", "status": "Paid", "payment_date": "2026-12-01"}] if i % 1000 == 0 else []} for i in range(5200)]
        db.crm_leads.docs += [{"_id": ObjectId(), "workspace_id": "ws1", "status": "new", "is_test_lead": True, "created_at": "2026-12-01T08:00:00+00:00"},
                              {"_id": ObjectId(), "workspace_id": "ws1", "status": "new", "deleted_at": "2026-12-02", "created_at": "2026-12-01T08:00:00+00:00"},
                              {"_id": ObjectId(), "workspace_id": "other", "status": "new", "created_at": "2026-12-01T08:00:00+00:00"}]

        async def settings(_db, _ws_id):
            return {"fields": crm.DEFAULT_FIELDS, "states": crm.DEFAULT_STATES}
        monkeypatch.setattr(crm, "ensure_crm_settings", settings)
        request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=db)), headers={})
        data = await crm.crm_analytics_overview("ws1", request)
        assert data["totals"]["leads"] == 5200                   # was capped at the newest 5,000
        assert data["totals"]["receipts"] == 6 and data["totals"]["payments_collected"] == "60"
    asyncio.run(run())


def test_lost_reason_is_kept_only_while_the_lead_is_lost():
    assert crm.lost_reason_update({}, {"lost_reason": "  Price   too high "}, "lost") == {"lost_reason": "Price too high"}
    assert crm.lost_reason_update({}, {}, "lost") == {}                                   # a plain stage move changes nothing
    assert crm.lost_reason_update({"lost_reason": "Old"}, {"lost_reason": ""}, "lost") == {"lost_reason": ""}
    assert crm.lost_reason_update({"lost_reason": "Old"}, {}, "won") == {"lost_reason": ""}   # reopened or won: the old reason no longer applies
    assert crm.lost_reason_update({}, {"lost_reason": "Ignored"}, "new") == {}
    assert len(crm.lost_reason_update({}, {"lost_reason": "x" * 900}, "lost")["lost_reason"]) == 300


def customer(ws, paid, total, **extra):
    return {"_id": ObjectId(), "workspace_id": ws, "status": "won", "customer_status": "customer", "customer_id": None, "customer_deleted_at": None,
            "conversion_type": "single_payment", "payment_summary": {"total_amount": str(total)},
            "receipts": [{"amount": str(paid), "status": "Paid"}] if paid else [], **extra}


def test_customer_totals_cover_every_customer_not_one_page():
    async def run():
        db = FakeDb()
        roots = [customer("ws1", 100, 150) for _ in range(40)]                 # more than one page of 25
        removed = customer("ws1", 999, 999, customer_deleted_at="2026-12-01")   # deleted from the customer list
        db.crm_leads.docs = [*roots, removed,
                             customer("ws1", 500, 500, is_test_lead=True),
                             customer("other", 700, 700),
                             customer("ws1", 30, 80, customer_id=str(roots[0]["_id"]), status="new", customer_status="lead"),      # a repeat deal
                             customer("ws1", 400, 400, customer_id=str(removed["_id"])),                                          # belongs to the removed customer
                             {"_id": ObjectId(), "workspace_id": "ws1", "status": "new", "customer_status": "lead", "customer_id": None, "receipts": [{"amount": "5000"}]}]
        totals = await lifecycle.customer_totals(db, "ws1")
        assert totals == {"collected_total": "4030", "outstanding_total": "2050"}   # 40 x 100 + 30 collected; 40 x 50 + 50 due
        assert await lifecycle.customer_totals(db, "empty") == {"collected_total": "0", "outstanding_total": "0"}
    asyncio.run(run())


class Rows:
    """An async-iterable result, for the two Motor calls the fake database does not have."""
    def __init__(self, rows): self.rows = list(rows)
    def __aiter__(self): return self._walk()
    async def _walk(self):
        for row in self.rows: yield row


class Listing:
    def __init__(self, docs): self.docs = docs
    def find(self, query=None, projection=None): return Rows(doc for doc in self.docs if matches(doc, query))
    def aggregate(self, pipeline):
        counts = {}
        for doc in self.docs:
            if matches(doc, pipeline[0]["$match"]): counts[doc["workspace_id"]] = counts.get(doc["workspace_id"], 0) + 1
        return Rows({"_id": key, "count": value} for key, value in counts.items())


def test_workspace_card_leaves_out_test_leads_and_calls_a_sheet_a_sheet():
    async def run():
        one, two = ObjectId(), ObjectId()
        leads = [{"workspace_id": str(one)}, {"workspace_id": str(one), "deleted_at": None}, {"workspace_id": str(one), "is_test_lead": True},
                 {"workspace_id": str(one), "deleted_at": "2026-12-01"}, {"workspace_id": str(two), "is_test_lead": True}]
        db = SimpleNamespace(crm_leads=Listing(leads), lead_forms=Listing([{"workspace_id": str(two), "status": "active"}]), users=Listing([]),
                             google_sheet_connections=Listing([{"workspace_id": str(one), "spreadsheet_id": "sheet-1"}, {"workspace_id": str(two)}]))
        rows = [{"id": str(one)}, {"id": str(two)}]
        await workspace_access.describe_workspaces(db, rows, [{"_id": one}, {"_id": two}], {})
        assert (rows[0]["lead_count"], rows[0]["lead_sources"]) == (2, ["Google Sheet"])     # was 3 leads and "Meta"
        assert (rows[1]["lead_count"], rows[1]["lead_sources"]) == (0, ["website"])          # Google connected without a sheet is not a source
    asyncio.run(run())
