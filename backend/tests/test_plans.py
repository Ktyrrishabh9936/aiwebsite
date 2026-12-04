"""Plans: the 5-call trial, region pricing, coupons, checkout and the lead-limit grace period."""
import asyncio
import hashlib
import hmac
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from bson import ObjectId
from cryptography.fernet import Fernet
from fastapi import FastAPI, HTTPException

import llm_service  # noqa: F401  loads backend/.env before fixtures set test keys
import managed_voice as mv
import plans
from tests.test_managed_voice import PLATFORM, PROFILE, USER, new_workspace
from tests.test_qualification_integration import isolated
from voice_providers import get_provider


@pytest.fixture(autouse=True)
def environment(monkeypatch):
    monkeypatch.setenv("VOICE_CREDENTIAL_KEYS", Fernet.generate_key().decode())
    for key, value in PLATFORM.items():
        monkeypatch.setenv(key, value)
    monkeypatch.delenv("RAZORPAY_KEY_ID", raising=False)
    monkeypatch.delenv("RAZORPAY_KEY_SECRET", raising=False)
    monkeypatch.setattr(plans, "send_email_background", lambda *args: None)

    async def current_user(request, db):
        return await db.users.find_one({"_id": USER["_id"]})
    monkeypatch.setattr(plans, "get_current_user", current_user)


def app_for(db):
    app = FastAPI()
    app.state.db = db
    app.include_router(plans.router, prefix="/api")
    return app


async def client_for(db, headers=None):
    await db.users.insert_one({**USER, "name": "Riya", "role": "admin"})
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app_for(db)), base_url="https://app.example", headers=headers or {})


async def master_call(db, ws, status="completed"):
    await db.plivo_call_sessions.insert_one({"workspace_id": ws, "status": status, "agent_snapshot": {"voice_agent_type": "master"}})


def test_trial_ends_after_five_calls_and_failed_calls_are_free():
    async def run(db):
        ws = await new_workspace(db)
        await mv.activate_trial(db, ws, USER, PROFILE)
        for _ in range(4):
            await master_call(db, ws)
        await master_call(db, ws, "failed")
        trial = (await mv.voice_agent_state(db, ws))["trial"]
        assert (trial["status"], trial["calls_used"], trial["calls_left"], trial["calls_total"]) == ("active", 4, 1, 5)
        assert (await get_provider("sarvam").configuration(db, ws))["voice_agent_type"] == "master"
        await master_call(db, ws, "no_answer")
        trial = (await mv.voice_agent_state(db, ws))["trial"]
        assert (trial["status"], trial["calls_left"], trial["ended_by"]) == ("expired", 0, "calls")
        with pytest.raises(HTTPException, match="all 5 free AI calls are used"):
            await get_provider("sarvam").configuration(db, ws)
    asyncio.run(isolated(run))


def test_trial_still_ends_after_fourteen_days():
    doc = {"trial_started_at": "2026-01-01T00:00:00+00:00", "trial_expires_at": "2026-01-15T00:00:00+00:00"}
    during = mv.trial_state(doc, datetime(2026, 1, 10, tzinfo=timezone.utc), calls_used=2)
    after = mv.trial_state(doc, datetime(2026, 1, 16, tzinfo=timezone.utc), calls_used=2)
    assert (during["status"], during["days_left"], during["calls_left"]) == ("active", 5, 3)
    assert (after["status"], after["ended_by"]) == ("expired", "time")


def test_prices_follow_the_visitor_country():
    async def run(db):
        async with await client_for(db, {"cf-ipcountry": "US"}) as client:
            data = (await client.get("/api/plans")).json()
        assert data["region"]["code"] == "US" and data["region"]["currency"] == "USD"
        assert {plan["id"]: plan["price"] for plan in data["plans"]} == {"free": 0, "growth": 169, "growth_pro": 499}
        assert data["current"]["plan"] == "free" and data["payments_enabled"] is False
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app_for(db)), base_url="https://app.example") as india:
            data = (await india.get("/api/plans")).json()
        assert data["region"]["code"] == "IN" and data["region"]["tax_rate"] == 18
        assert {a["id"]: a["price"] for a in data["addons"]}["leads_200"] == 450
    asyncio.run(isolated(run))


def test_checkout_without_a_payment_provider_asks_for_a_request_instead():
    async def run(db):
        async with await client_for(db) as client:
            response = await client.post("/api/plans/checkout", json={"plan": "growth", "country": "IN"})
            assert response.status_code == 409 and response.json()["detail"]["code"] == "payments_unavailable"
            assert (await client.post("/api/plans/requests", json={"kind": "upgrade", "plan": "growth"})).status_code == 200
        assert await db.plan_requests.count_documents({"kind": "upgrade", "plan": "growth"}) == 1
        assert await db.plan_orders.count_documents({}) == 0
    asyncio.run(isolated(run))


def test_coupon_rules_and_a_full_discount_activates_the_plan():
    async def run(db):
        async with await client_for(db) as client:
            saved = await client.put("/api/plans/admin/coupons", json={"code": "realty-1y", "value": 100, "plans": ["growth_pro"], "months": 12, "max_uses": 1})
            assert saved.status_code == 200 and saved.json()["code"] == "REALTY1Y"
            assert (await client.post("/api/plans/coupon", json={"code": "NOPE"})).status_code == 404
            assert (await client.post("/api/plans/coupon", json={"code": "REALTY1Y", "plan": "growth"})).status_code == 409
            applied = await client.post("/api/plans/coupon", json={"code": "realty1y", "plan": "growth_pro"})
            assert applied.json()["label"] == "100% off Growth Pro for 12 months"
            paid = await client.post("/api/plans/checkout", json={"plan": "growth_pro", "country": "IN"})
            assert paid.status_code == 200 and paid.json()["status"] == "active"
            state = paid.json()["plan"]
            assert state["current"]["plan"] == "growth_pro" and state["limits"] == {"leads": 900, "team": 7, "workspaces": None}
            assert state["coupon"]["code"] == "REALTY1Y" and len(state["invoices"]) == 1 and state["invoices"][0]["total"] == 0
            assert (await db.coupons.find_one({"code": "REALTY1Y"}))["used"] == 1
            assert (await db.account_plans.find_one({"user_id": str(USER["_id"])}))["coupon"]["months_left"] == 11
            # The code is now fully used, so nobody else can apply it.
            assert (await client.post("/api/plans/coupon", json={"code": "REALTY1Y", "plan": "growth_pro"})).status_code == 409
    asyncio.run(isolated(run))


def test_verified_payment_activates_once_with_gst(monkeypatch):
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_key")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "secret")

    async def order(amount, currency, receipt, notes):
        assert (amount, currency) == (5900, "INR")
        return "order_1"
    monkeypatch.setattr(plans, "razorpay_order", order)

    async def run(db):
        async with await client_for(db) as client:
            started = (await client.post("/api/plans/checkout", json={"plan": "growth", "country": "IN"})).json()
            assert started["status"] == "payment_required" and started["amount"] == 590000 and started["key_id"] == "rzp_test_key"
            bad = await client.post("/api/plans/checkout/verify", json={"order_id": "order_1", "payment_id": "pay_1", "signature": "wrong"})
            assert bad.status_code == 400
            signature = hmac.new(b"secret", b"order_1|pay_1", hashlib.sha256).hexdigest()
            body = {"order_id": "order_1", "payment_id": "pay_1", "signature": signature}
            first = await client.post("/api/plans/checkout/verify", json=body)
            again = await client.post("/api/plans/checkout/verify", json=body)
            assert first.status_code == again.status_code == 200
            state = again.json()["plan"]
            assert state["current"]["plan"] == "growth" and len(state["invoices"]) == 1
            assert (state["invoices"][0]["amount"], state["invoices"][0]["tax"], state["invoices"][0]["total"]) == (5000, 900, 5900)
            # Add-ons are sold only for the plan the account is on.
            assert (await client.post("/api/plans/checkout", json={"addon": "member_5", "country": "IN"})).status_code == 409
    asyncio.run(isolated(run))


def test_reaching_the_lead_limit_starts_a_fifteen_day_grace_period():
    async def run(db):
        ws = str(ObjectId())
        await db.workspaces.insert_one({"_id": ObjectId(ws), "user_id": str(USER["_id"]), "name": "Acme"})
        now = datetime.now(timezone.utc)
        await db.account_plans.insert_one({"user_id": str(USER["_id"]), "plan": "growth", "period_end": (now + timedelta(days=20)).isoformat(), "addons": ["leads_100"]})
        await db.crm_leads.insert_many([{"workspace_id": ws, "created_at": now.isoformat()} for _ in range(599)])
        async with await client_for(db) as client:
            state = (await client.get("/api/plans")).json()
            assert state["limits"]["leads"] == 600 and state["usage"] == {"leads": 599, "team": 1, "workspaces": 1} and state["grace"] is None
            await db.crm_leads.insert_one({"workspace_id": ws, "created_at": now.isoformat()})
            state = (await client.get("/api/plans")).json()
            until = datetime.fromisoformat(state["grace"]["until"])
            assert state["grace"]["active"] is True and 14 <= (until - now).days <= 15
            assert (await client.get("/api/plans")).json()["grace"]["until"] == state["grace"]["until"]
    asyncio.run(isolated(run))


def test_free_plan_blocks_ai_calls_but_trial_and_paid_plans_call():
    async def run(db):
        owner = ObjectId()
        await db.users.insert_one({"_id": owner, "email": "owner@acme.example"})
        workspace = {"_id": ObjectId(), "user_id": str(owner)}
        with pytest.raises(HTTPException, match="not part of the Free plan"):
            await plans.require_calls_allowed(db, workspace, {}, {"agent_type": "dedicated"})
        await plans.require_calls_allowed(db, workspace, {}, {"agent_type": "master"})
        now = datetime.now(timezone.utc)
        await db.account_plans.insert_one({"user_id": str(owner), "plan": "growth", "period_end": (now + timedelta(days=5)).isoformat()})
        await plans.require_calls_allowed(db, workspace, {}, {"agent_type": "dedicated"})
        # The paid month ran out: back to Free.
        await db.account_plans.update_one({"user_id": str(owner)}, {"$set": {"period_end": (now - timedelta(days=1)).isoformat()}})
        with pytest.raises(HTTPException, match="Free plan"):
            await plans.require_calls_allowed(db, workspace, {}, None)
        # Arevei admins and workspaces without an owner account are not checked.
        await db.users.update_one({"_id": owner}, {"$set": {"role": "admin"}})
        await plans.require_calls_allowed(db, workspace, {}, None)
        await plans.require_calls_allowed(db, {"_id": ObjectId()}, {}, None)
    asyncio.run(isolated(run))


def test_after_the_grace_period_only_leads_that_arrive_later_are_not_called():
    async def run(db):
        owner, ws = ObjectId(), str(ObjectId())
        await db.users.insert_one({"_id": owner, "email": "owner@acme.example"})
        workspace = {"_id": ObjectId(ws), "user_id": str(owner)}
        await db.workspaces.insert_one(workspace)
        now = datetime.now(timezone.utc)
        month_start = now.replace(day=1, hour=0, minute=0, second=1, microsecond=0)
        await db.crm_leads.insert_many([{"workspace_id": ws, "created_at": month_start.isoformat()} for _ in range(500)])
        plan = {"user_id": str(owner), "plan": "growth", "period_end": (now + timedelta(days=20)).isoformat()}
        await db.account_plans.insert_one(plan)
        new_lead = {"created_at": now.isoformat()}
        await plans.require_calls_allowed(db, workspace, new_lead, None)  # grace has just started
        ended = (now - timedelta(minutes=5)).isoformat()
        await db.account_plans.update_one({"user_id": str(owner)}, {"$set": {"grace": {"month": now.strftime("%Y-%m"), "started_at": month_start.isoformat(), "until": ended}}})
        with pytest.raises(HTTPException, match="grace period has ended"):
            await plans.require_calls_allowed(db, workspace, new_lead, None)
        await plans.require_calls_allowed(db, workspace, {"created_at": month_start.isoformat()}, None)
        await db.account_plans.update_one({"user_id": str(owner)}, {"$set": {"addons": ["leads_100"]}})
        await plans.require_calls_allowed(db, workspace, new_lead, None)
    asyncio.run(isolated(run))


def test_renewal_reminder_is_sent_once_three_days_before_the_plan_ends(monkeypatch):
    sent = []
    monkeypatch.setattr(plans, "send_email_background", lambda to, subject, body: sent.append((to, subject)))

    async def run(db):
        now = datetime.now(timezone.utc)
        for email, days in (("soon@example.com", 2), ("later@example.com", 10), ("ended@example.com", -1)):
            user = ObjectId()
            await db.users.insert_one({"_id": user, "email": email, "name": "Riya"})
            await db.account_plans.insert_one({"user_id": str(user), "plan": "growth", "period_end": (now + timedelta(days=days)).isoformat()})
        assert await plans.renewal_reminders(db, now) == 1
        assert await plans.renewal_reminders(db, now) == 0
        assert len(sent) == 1 and sent[0][0] == "soon@example.com" and "Growth plan ends on" in sent[0][1]
    asyncio.run(isolated(run))


def test_india_pricing_needs_both_the_ip_and_the_billing_country():
    async def run(db):
        async with await client_for(db, {"cf-ipcountry": "IN"}) as client:
            assert (await client.get("/api/plans")).json()["region"]["code"] == "IN"
            assert (await client.get("/api/plans", params={"country": "US"})).json()["region"]["code"] == "US"
            assert (await client.post("/api/plans/checkout", json={"plan": "growth"})).status_code == 422
            assert (await client.post("/api/plans/checkout", json={"plan": "growth", "country": "gb"})).status_code == 409
            saved = (await client.get("/api/plans")).json()
            assert saved["billing_country"] == "GB" and saved["region"]["code"] == "GB"
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app_for(db)), base_url="https://app.example", headers={"cf-ipcountry": "US"}) as abroad:
            assert (await abroad.get("/api/plans", params={"country": "IN"})).json()["region"]["code"] == "US"
    asyncio.run(isolated(run))


def test_admin_adds_a_region_and_customers_there_pay_in_its_currency(monkeypatch):
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_key")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "secret")
    orders = []

    async def order(amount, currency, receipt, notes):
        orders.append((amount, currency))
        return "order_eu"
    monkeypatch.setattr(plans, "razorpay_order", order)

    async def run(db):
        try:
            async with await client_for(db, {"cf-ipcountry": "DE"}) as client:
                assert (await client.get("/api/plans")).json()["region"]["code"] == "ROW"
                region = {"code": "eu", "name": "Eurozone", "currency": "eur", "symbol": "€", "growth": 155, "growth_pro": 459, "tax_rate": 19, "tax_name": "VAT", "countries": ["de", "fr"]}
                saved = await client.put("/api/plans/admin/regions", json=region)
                assert saved.status_code == 200 and any(row["code"] == "EU" and row["countries"] == ["DE", "FR"] for row in saved.json()["regions"])
                clash = await client.put("/api/plans/admin/regions", json={**region, "code": "DACH", "countries": ["DE"]})
                assert clash.status_code == 422  # codes are 2-3 letters
                clash = await client.put("/api/plans/admin/regions", json={**region, "code": "DA", "countries": ["DE"]})
                assert clash.status_code == 409 and "DE (EU)" in clash.json()["detail"]
                state = (await client.get("/api/plans")).json()
                assert state["region"]["code"] == "EU" and state["region"]["currency"] == "EUR" and state["region"]["tax_name"] == "VAT"
                assert {plan["id"]: plan["price"] for plan in state["plans"]}["growth"] == 155
                started = (await client.post("/api/plans/checkout", json={"plan": "growth", "country": "DE"})).json()
                assert started["currency"] == "EUR" and started["amount"] == 18445 and orders == [(184.45, "EUR")]
            assert plans.minor_units(1500, "JPY") == 1500 and plans.minor_units(12.5, "KWD") == 12500
        finally:
            plans.apply_regions([])
            plans._regions_loaded[0] = 0.0
    asyncio.run(isolated(run))


def test_admin_coupon_list_shows_status_and_totals_from_paid_orders():
    async def run(db):
        async with await client_for(db) as client:
            assert (await client.put("/api/plans/admin/coupons", json={"code": "PARTNER20", "value": 20, "plans": ["growth"], "months": 3, "partner": "Kavya Iyer", "countries": ["in"]})).status_code == 200
            assert (await client.put("/api/plans/admin/coupons", json={"code": "OLD", "value": 10, "expires_at": "2020-01-01T00:00:00+00:00"})).status_code == 200
            assert (await client.put("/api/plans/admin/coupons", json={"code": "BAD", "value": 10, "countries": ["XX"]})).status_code == 422
            now = datetime.now(timezone.utc).isoformat()
            await db.plan_orders.insert_many([
                {"status": "paid", "user_id": "u1", "coupon": {"code": "PARTNER20"}, "discount": 1000, "currency": "INR", "paid_at": now},
                {"status": "paid", "user_id": "u1", "coupon": {"code": "PARTNER20"}, "discount": 1000, "currency": "INR", "paid_at": "2026-01-05T00:00:00+00:00"},
                {"status": "created", "user_id": "u2", "coupon": {"code": "PARTNER20"}, "discount": 1000, "currency": "INR"}])
            data = (await client.get("/api/plans/admin/coupons")).json()
        assert {coupon["code"]: coupon["status"] for coupon in data["coupons"]} == {"PARTNER20": "active", "OLD": "ended"}
        assert data["stats"] == {"active": 1, "redemptions_this_month": 1, "partner_signups": 1, "discount_given": {"INR": 2000}}
    asyncio.run(isolated(run))
