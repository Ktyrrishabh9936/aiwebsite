"""Arevei admin: metrics, workspaces, plan limits, setup quotes, invoices and partners (in-memory database)."""
import asyncio
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from bson import ObjectId
from fastapi import FastAPI

import admin_metrics
import plans
from tests.fake_mongo import FakeDb

NOW = datetime(2026, 12, 4, 12, 0, tzinfo=timezone.utc)
ADMIN = ObjectId()
iso = lambda **delta: (NOW - timedelta(**delta)).isoformat()


@pytest.fixture(autouse=True)
def environment(monkeypatch):
    role = {"value": "admin"}

    async def current_user(request, db):
        return {"_id": ADMIN, "email": "ops@arevei.com", "role": role["value"]}
    monkeypatch.setattr(plans, "get_current_user", current_user)
    monkeypatch.setattr(plans, "utcnow", lambda: NOW)
    yield role
    plans.apply_limits([])


def run(scenario):
    async def go():
        db = FakeDb()
        app = FastAPI()
        app.state.db = db
        app.include_router(admin_metrics.router, prefix="/api")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://app.example") as client:
            await scenario(db, client)
    asyncio.run(go())


async def seed(db):
    """Two customers (one activated and paying) and one Arevei test workspace, all created 10 days ago."""
    riya, dev, staff = ObjectId(), ObjectId(), ObjectId()
    await db.users.insert_one({"_id": riya, "email": "riya@northlight.studio", "name": "Riya", "created_at": iso(days=10), "onboarding": {"step": "done"}})
    await db.users.insert_one({"_id": dev, "email": "dev@homes.example", "name": "Dev", "created_at": iso(days=10), "onboarding": {"step": "company"}})
    await db.users.insert_one({"_id": staff, "email": "qa@arevei.com", "name": "QA", "created_at": iso(days=10)})
    one, two, test = ObjectId(), ObjectId(), ObjectId()
    await db.workspaces.insert_one({"_id": one, "user_id": str(riya), "name": "Northlight", "created_at": iso(days=10), "modules": {"agency": True}})
    await db.workspaces.insert_one({"_id": two, "user_id": str(dev), "name": "Dev Homes", "created_at": iso(days=10), "modules": {"real_estate": True}})
    await db.workspaces.insert_one({"_id": test, "user_id": str(staff), "name": "QA", "created_at": iso(days=10)})
    await db.account_plans.insert_one({"user_id": str(riya), "plan": "growth", "period_end": iso(days=-20), "auto_renew": True})
    ws = str(one)
    for index in range(6):
        await db.crm_leads.insert_one({"workspace_id": ws, "created_at": iso(days=10, minutes=-index)})
    await db.google_sheet_connections.insert_one({"workspace_id": ws})
    await db.plivo_call_sessions.insert_one({"workspace_id": ws, "lead_id": "l1", "created_at": iso(days=10, minutes=-20), "status": "completed", "engine_result": {"lead_status": "QUALIFIED"}})
    await db.plivo_call_sessions.insert_one({"workspace_id": ws, "lead_id": "l2", "created_at": iso(days=9), "status": "failed"})
    await db.manager_runs.insert_one({"workspace_id": ws, "created_at": iso(days=2)})      # day 8: a week-1 key action
    await db.manager_runs.insert_one({"workspace_id": str(test), "created_at": iso(days=1)})
    await db.ai_ops_actions.insert_one({"workspace_id": ws, "kind": "call", "status": "done", "approved_by": "owner", "created_at": iso(days=3), "updated_at": iso(days=3)})
    await db.ai_ops_actions.insert_one({"workspace_id": ws, "kind": "email", "status": "cancelled", "result": "Removed from the plan before approval.", "created_at": iso(days=3)})
    await db.ai_ops_actions.insert_one({"workspace_id": ws, "kind": "call", "status": "cancelled", "result": "Cancelled: the lead was marked Lost.", "created_at": iso(days=3)})
    await db.tasks.insert_one({"workspace_id": ws, "source": "crm_reminder", "scheduled_time": iso(days=4), "status": "done", "timeline": [{"status": "done", "by": str(riya), "at": iso(days=4)}]})
    await db.tasks.insert_one({"workspace_id": ws, "source": "crm_reminder", "scheduled_time": iso(days=1), "status": "pending", "timeline": []})
    return ws, str(two), str(riya)


def test_metrics_come_from_stored_rows_and_leave_arevei_test_workspaces_out():
    async def scenario(db, client):
        await seed(db)
        data = (await client.get("/api/admin/metrics")).json()
        now = data["current"]
        assert (data["workspaces"], data["hidden_team_workspaces"], now["new_workspaces"]) == (2, 1, 2)
        assert (now["time_to_value"], now["time_to_value_sample"]) == (20, 1)        # sign-up to the first answered call, in minutes
        assert now["activation"] == 50                                                # one of two: a call and 5+ leads in 7 days
        assert (now["acceptance"], now["decided"]) == (50, 2)                         # the auto-cancelled call is not a decision
        assert now["by_kind"] == [{"kind": "call", "label": "AI calls", "approved": 1, "decided": 1}, {"kind": "email", "label": "Follow-up emails", "approved": 0, "decided": 1}]
        assert (now["tasks_done"], now["tasks_due"]) == (50, 2)
        assert (now["week1"], now["week1_paid"], now["week1_free"], now["week4"]) == (None, None, None, None)   # the cohort is not two weeks old yet
        assert (now["qualified"], now["monthly_active"], now["qualified_per_active"]) == (1, 1, 1.0)
        assert data["previous"]["new_workspaces"] == 0
        assert [step["count"] for step in data["funnel"]] == [2, 2, 2, 1, 1, 1, 1]   # both created a workspace; one connected a source and made the test call
        assert len(data["series"]) == 30 and sum(day["active"] for day in data["series"]) == 3    # chat, approval, follow-up done
        assert [row["label"] for row in data["segments"]] == ["Growth", "Free", "Agencies", "Real estate"]
        cohort = next(row for row in data["cohorts"] if row["signups"])
        assert (cohort["signups"], cohort["weeks"][0]) == (2, 100)
        everyone = (await client.get("/api/admin/metrics", params={"exclude_test": "false", "days": 0})).json()
        assert (everyone["workspaces"], everyone["previous"]) == (3, None)
        assert (await client.get("/api/admin/metrics", params={"plan": "growth"})).json()["workspaces"] == 1
    run(scenario)


def test_week_one_retention_counts_a_key_action_in_days_seven_to_thirteen():
    async def scenario(db, client):
        owner, kept, lost = ObjectId(), ObjectId(), ObjectId()
        await db.users.insert_one({"_id": owner, "email": "a@b.example", "created_at": iso(days=20)})
        for ws in (kept, lost):
            await db.workspaces.insert_one({"_id": ws, "user_id": str(owner), "created_at": iso(days=20)})
        await db.manager_runs.insert_one({"workspace_id": str(kept), "created_at": iso(days=11)})   # day 9
        await db.manager_runs.insert_one({"workspace_id": str(lost), "created_at": iso(days=19)})   # day 1 only
        data = (await client.get("/api/admin/metrics")).json()
        assert data["current"]["week1"] == 50
        assert [row["weeks"][1] for row in data["cohorts"] if row["signups"]] == [50]
    run(scenario)


def test_only_arevei_admins_reach_the_admin_area(environment):
    async def scenario(db, client):
        environment["value"] = "user"
        for path in ("metrics", "workspaces", "plan-limits", "setup-quotes", "invoices", "partners"):
            assert (await client.get(f"/api/admin/{path}")).status_code == 403
        assert (await client.put("/api/admin/plan-limits", json={"plan": "growth", "team": 9})).status_code == 403
    run(scenario)


def test_workspace_list_shows_owner_plan_and_use():
    async def scenario(db, client):
        ws, other, _ = await seed(db)
        await db.workspace_memberships.insert_one({"workspace_id": ws, "user_id": "m1", "active": True})
        data = (await client.get("/api/admin/workspaces")).json()
        row = next(item for item in data["workspaces"] if item["id"] == ws)
        assert (row["owner_email"], row["plan_name"], row["leads"], row["ai_calls"], row["members"], row["last_active"]) == ("riya@northlight.studio", "Growth", 6, 2, 2, (NOW - timedelta(days=2)).date().isoformat())
        assert next(item for item in data["workspaces"] if item["id"] == other)["last_active"] is None
        assert data["totals"] == {"workspaces": 3, "customers": 2, "paying_accounts": 1, "active_30_days": 2}
    run(scenario)


def test_plan_limits_saved_by_admin_apply_to_accounts():
    async def scenario(db, client):
        before = (await client.get("/api/admin/plan-limits")).json()
        assert next(row for row in before["plans"] if row["plan"] == "growth")["leads"] == 500
        assert (await client.put("/api/admin/plan-limits", json={"plan": "growth", "team": 4, "leads": 650, "workspaces": 2})).status_code == 200
        doc = {"plan": "growth", "period_end": iso(days=-5), "addons": ["leads_100"]}
        assert plans.limits_for(doc, NOW) == {"leads": 750, "team": 4, "workspaces": 2}
        saved = (await client.put("/api/admin/plan-limits", json={"plan": "growth_pro", "team": 7})).json()
        pro = next(row for row in saved["plans"] if row["plan"] == "growth_pro")
        assert (pro["leads"], pro["workspaces"], pro["default"]["leads"]) == (None, None, 900)
        assert (await client.put("/api/admin/plan-limits", json={"plan": "growth", "team": 0})).status_code == 422
    run(scenario)


def test_setup_quote_requests_are_listed_and_their_status_changes():
    async def scenario(db, client):
        _, _, riya = await seed(db)
        await db.plan_requests.insert_one({"user_id": riya, "kind": "setup_quote", "plan": "growth", "workspace_id": "", "note": "Two campaigns", "region": "IN", "status": "new", "created_at": iso(days=1)})
        data = (await client.get("/api/admin/setup-quotes")).json()
        item = data["requests"][0]
        assert (item["email"], item["title"], item["status"], data["open"]) == ("riya@northlight.studio", "Done-for-you setup quote requested", "new", 1)
        changed = (await client.put(f"/api/admin/setup-quotes/{item['id']}", json={"status": "quoted", "admin_note": "Sent 45,000"})).json()
        assert (changed["status"], changed["admin_note"], changed["email"]) == ("quoted", "Sent 45,000", "riya@northlight.studio")
        assert (await client.put(f"/api/admin/setup-quotes/{item['id']}", json={"status": "paid"})).status_code == 422
        assert (await client.put(f"/api/admin/setup-quotes/{ObjectId()}", json={"status": "won"})).status_code == 404
    run(scenario)


def test_invoices_and_partner_codes_are_read_from_payments_and_coupons():
    async def scenario(db, client):
        _, _, riya = await seed(db)
        await db.plan_payments.insert_one({"user_id": riya, "payment_id": "pay_1", "date": iso(days=1), "currency": "INR", "description": "Growth", "total": 5900, "tax": 900, "status": "paid"})
        await db.plan_payments.insert_one({"user_id": riya, "payment_id": "pay_0", "date": iso(days=40), "currency": "INR", "description": "Growth", "total": 5900, "tax": 900, "status": "paid"})
        await db.plan_payments.insert_one({"user_id": riya, "payment_id": "pay_2", "date": iso(hours=2), "currency": "INR", "description": "Growth", "total": 5900, "tax": 900, "status": "failed"})
        bills = (await client.get("/api/admin/invoices")).json()
        assert (bills["total"], bills["this_month"], bills["tax_total"], bills["payers"], bills["failed_this_month"], bills["subscriptions"]) == (
            {"INR": 11800}, {"INR": 5900}, {"INR": 1800}, 1, 1, {"growth": 1, "growth_pro": 0})
        assert (bills["payments"][1]["payment_id"], bills["payments"][1]["email"], bills["payments"][0]["status_text"]) == ("pay_1", "riya@northlight.studio", "Failed")
        await db.coupons.insert_one({"code": "KAVYA20", "kind": "percent", "value": 20, "partner": "Kavya Iyer", "active": True, "used": 1, "months": 3, "plans": []})
        await db.coupons.insert_one({"code": "DIWALI", "kind": "percent", "value": 10, "partner": "", "active": True})
        await db.account_plans.insert_one({"user_id": "u2", "coupon": {"code": "KAVYA20"}})
        await db.plan_orders.insert_one({"status": "paid", "user_id": riya, "coupon": {"code": "KAVYA20"}, "discount": 1000, "currency": "INR"})
        data = (await client.get("/api/admin/partners")).json()
        assert data["totals"] == {"partners": 1, "codes": 1, "users": 2, "paid_users": 1}
        partner = data["partners"][0]
        assert (partner["partner"], partner["users"], partner["paid_users"], partner["discount"], partner["codes"][0]["code"]) == ("Kavya Iyer", 2, 1, {"INR": 1000}, "KAVYA20")
    run(scenario)
