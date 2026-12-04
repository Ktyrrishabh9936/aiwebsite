"""Plans: the 5-call trial, region pricing, coupons, checkout and the lead-limit grace period."""
import asyncio
import base64
import hashlib
import hmac
import json
import time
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
    for name in ("DODO_PAYMENTS_API_KEY", "DODO_PAYMENTS_WEBHOOK_SECRET", "DODO_PAYMENTS_MODE", "DODO_PRODUCT_GROWTH", "DODO_PRODUCT_GROWTH_PRO", "DODO_ADDON_LEADS_100"):
        monkeypatch.delenv(name, raising=False)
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
    await db.users.insert_one({**USER, "name": "Riya", "role": "admin"})  # USER email: owner@example.com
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


class FakeDodo:
    """Stands in for the Dodo API: records every call and answers like the documented endpoints."""

    def __init__(self, monkeypatch, subscription=None):
        self.calls, self.subscription = [], subscription or {}
        monkeypatch.setenv("DODO_PAYMENTS_API_KEY", "dodo_test_key")
        monkeypatch.setenv("DODO_PAYMENTS_WEBHOOK_SECRET", "whsec_" + base64.b64encode(b"secret").decode())
        monkeypatch.setenv("DODO_PRODUCT_GROWTH", "pdt_growth")
        monkeypatch.setenv("DODO_PRODUCT_GROWTH_PRO", "pdt_pro")
        monkeypatch.setenv("DODO_ADDON_LEADS_100", "adn_leads100")
        monkeypatch.setattr(plans, "dodo", self)

    async def __call__(self, method, path, **kwargs):
        self.calls.append((method, path, kwargs.get("json") or kwargs.get("params")))
        answers = {"/checkouts": {"session_id": "cks_1", "checkout_url": "https://test.checkout.dodopayments.com/session/cks_1"},
                   "/discounts": {"discount_id": "dsc_1"}}
        body = answers.get(path) or ({"link": "https://portal.example/session"} if path.endswith("/customer-portal/session")
                                     else self.subscription if method == "GET" else {"payment_link": None})
        return type("Answer", (), {"json": lambda self: body, "content": b"%PDF-1.4"})()


def signed(event, event_id="evt_1", secret=b"secret", stamp=None):
    raw = json.dumps(event).encode()
    stamp = str(stamp or int(time.time()))
    signature = base64.b64encode(hmac.new(secret, f"{event_id}.{stamp}.".encode() + raw, hashlib.sha256).digest()).decode()
    return raw, {"webhook-id": event_id, "webhook-timestamp": stamp, "webhook-signature": f"v1,{signature}", "content-type": "application/json"}


def subscription(status="active", product="pdt_growth", **extra):
    ends = (datetime.now(timezone.utc) + timedelta(days=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"subscription_id": "sub_1", "status": status, "product_id": product, "next_billing_date": ends, "currency": "INR",
            "recurring_pre_tax_amount": 500000, "customer": {"customer_id": "cus_1", "email": "owner@example.com"},
            "metadata": {"user_id": str(USER["_id"]), "plan": "growth"}, **extra}


def test_checkout_opens_the_dodo_payment_page_with_the_plan_country_and_coupon(monkeypatch):
    fake = FakeDodo(monkeypatch)

    async def run(db):
        async with await client_for(db, {"cf-ipcountry": "IN"}) as client:
            saved = await client.put("/api/plans/admin/coupons", json={"code": "partner-20", "value": 20, "plans": ["growth"], "months": 3, "max_uses": 50})
            assert saved.status_code == 200 and saved.json()["dodo_discount_id"] == "dsc_1"
            assert fake.calls[0] == ("POST", "/discounts", {"type": "percentage", "amount": 2000, "code": "PARTNER20", "name": "PARTNER20",
                                                           "subscription_cycles": 3, "restricted_to": ["pdt_growth"], "usage_limit": 50})
            assert (await client.put("/api/plans/admin/coupons", json={"code": "FLAT500", "kind": "fixed", "value": 500})).status_code == 422
            assert (await client.post("/api/plans/coupon", json={"code": "NOPE"})).status_code == 404
            assert (await client.post("/api/plans/coupon", json={"code": "PARTNER20", "plan": "growth_pro"})).status_code == 409
            assert (await client.post("/api/plans/coupon", json={"code": "partner20", "plan": "growth"})).json()["label"] == "20% off Growth for 3 months"
            started = await client.post("/api/plans/checkout", json={"plan": "growth", "country": "IN"})
            assert started.json() == {"status": "redirect", "url": "https://test.checkout.dodopayments.com/session/cks_1"}
            method, path, sent = fake.calls[-1]
            assert (method, path) == ("POST", "/checkouts")
            assert sent == {"product_cart": [{"product_id": "pdt_growth", "quantity": 1}], "customer": {"email": "owner@example.com", "name": "Riya"},
                            "return_url": "http://localhost:3000/app/plans", "metadata": {"user_id": str(USER["_id"]), "plan": "growth"},
                            "billing_address": {"country": "IN"}, "discount_codes": ["PARTNER20"]}
            order = await db.plan_orders.find_one({"session_id": "cks_1"})
            assert order["status"] == "created" and order["discount"] == 1000 and order["coupon"]["code"] == "PARTNER20"
            # Nothing is active until Dodo says the subscription started.
            assert (await client.get("/api/plans")).json()["current"]["plan"] == "free"
            # Add-ons need a running subscription.
            assert (await client.post("/api/plans/checkout", json={"addon": "leads_100", "country": "IN"})).status_code == 409
    monkeypatch.setenv("FRONTEND_URL", "http://localhost:3000")
    asyncio.run(isolated(run))


def test_webhook_starts_renews_and_stops_the_plan_and_each_event_counts_once(monkeypatch):
    fake = FakeDodo(monkeypatch)

    async def run(db):
        async with await client_for(db) as client:
            await db.coupons.insert_one({"code": "PARTNER20", "kind": "percent", "value": 20, "used": 0})
            await db.plan_orders.insert_one({"user_id": str(USER["_id"]), "kind": "plan", "item": "growth", "status": "created", "created_at": "2026-12-01",
                                             "coupon": {"code": "PARTNER20", "label": "20% off Growth for 3 months", "months": 3}})
            raw, headers = signed({"type": "subscription.active", "data": subscription(payment_id="pay_1")})
            assert (await client.post("/api/plans/dodo/webhook", content=raw, headers={**headers, "webhook-signature": "v1,wrong"})).status_code == 401
            old = signed({"type": "subscription.active", "data": subscription()}, stamp=int(time.time()) - 3600)
            assert (await client.post("/api/plans/dodo/webhook", content=old[0], headers=old[1])).status_code == 401
            assert (await client.post("/api/plans/dodo/webhook", content=raw, headers=headers)).json() == {"ok": True}
            assert (await client.post("/api/plans/dodo/webhook", content=raw, headers=headers)).json() == {"ok": True, "duplicate": True}
            state = (await client.get("/api/plans")).json()
            assert state["current"]["plan"] == "growth" and state["subscription"] == {"status": "active", "auto_renew": True, "can_manage": True}
            assert state["limits"]["leads"] == 500 and state["coupon"]["code"] == "PARTNER20"
            assert [(row["number"], row["amount"], row["currency"]) for row in state["invoices"]] == [("pay_1", 5000.0, "INR")]
            assert (await db.coupons.find_one({"code": "PARTNER20"}))["used"] == 1
            assert (await db.plan_orders.find_one({"kind": "plan"}))["status"] == "paid"
            # A subscription renews by itself, so no reminder email is due.
            await db.account_plans.update_one({}, {"$set": {"period_end": (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()}})
            assert await plans.renewal_reminders(db) == 0

            renewed = signed({"type": "subscription.renewed", "data": subscription(payment_id="pay_2")}, "evt_2")
            assert (await client.post("/api/plans/dodo/webhook", content=renewed[0], headers=renewed[1])).status_code == 200
            assert len((await client.get("/api/plans")).json()["invoices"]) == 2
            assert (await client.get("/api/plans/invoices/pay_2/pdf")).content == b"%PDF-1.4"
            assert (await client.get("/api/plans/invoices/pay_x/pdf")).status_code == 404
            assert (await client.post("/api/plans/portal")).json() == {"url": "https://portal.example/session"}
            assert fake.calls[-1][:2] == ("POST", "/customers/cus_1/customer-portal/session")

            # An add-on is added to the running subscription, and a bigger plan replaces it.
            added = await client.post("/api/plans/checkout", json={"addon": "leads_100", "country": "IN"})
            assert added.json()["status"] == "active" and added.json()["plan"]["limits"]["leads"] == 600
            assert fake.calls[-1] == ("POST", "/subscriptions/sub_1/change-plan", {
                "product_id": "pdt_growth", "quantity": 1, "proration_billing_mode": "prorated_immediately", "on_payment_failure": "prevent_change",
                "addons": [{"addon_id": "adn_leads100", "quantity": 1}], "metadata": {"user_id": str(USER["_id"]), "plan": "growth"}})
            assert (await client.post("/api/plans/checkout", json={"plan": "growth", "country": "IN"})).status_code == 409
            upgraded = await client.post("/api/plans/checkout", json={"plan": "growth_pro", "country": "IN"})
            assert upgraded.json()["plan"]["current"]["plan"] == "growth_pro" and fake.calls[-1][2]["product_id"] == "pdt_pro"

            # A failed renewal keeps the plan until the paid month ends; a cancelled one stops renewing.
            held = signed({"type": "subscription.on_hold", "data": subscription(status="on_hold", product="pdt_pro")}, "evt_3")
            await client.post("/api/plans/dodo/webhook", content=held[0], headers=held[1])
            state = (await client.get("/api/plans")).json()
            assert state["current"]["plan"] == "growth_pro" and state["subscription"]["auto_renew"] is False and state["subscription"]["status"] == "on_hold"
            await db.account_plans.update_one({}, {"$set": {"period_end": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()}})
            assert (await client.get("/api/plans")).json()["current"]["plan"] == "free"
    asyncio.run(isolated(run))


def test_returning_from_the_payment_page_reads_the_subscription_only_for_its_owner(monkeypatch):
    async def run(db):
        async with await client_for(db) as client:
            FakeDodo(monkeypatch, subscription(metadata={"user_id": "someone-else"}, customer={"customer_id": "cus_9", "email": "other@example.com"}))
            assert (await client.post("/api/plans/dodo/sync", json={"subscription_id": "sub_1"})).json()["current"]["plan"] == "free"
            FakeDodo(monkeypatch, subscription(product="pdt_pro"))
            state = (await client.post("/api/plans/dodo/sync", json={"subscription_id": "sub_1"})).json()
            assert state["current"]["plan"] == "growth_pro" and state["subscription"]["auto_renew"] is True
    asyncio.run(isolated(run))


def test_admin_adds_a_region_and_checkout_sends_that_billing_country(monkeypatch):
    fake = FakeDodo(monkeypatch)

    async def run(db):
        try:
            async with await client_for(db, {"cf-ipcountry": "DE"}) as client:
                assert (await client.get("/api/plans")).json()["region"]["code"] == "ROW"
                region = {"code": "eu", "name": "Eurozone", "currency": "eur", "symbol": "€", "growth": 155, "growth_pro": 459, "tax_rate": 19, "tax_name": "VAT", "countries": ["de", "fr"]}
                saved = await client.put("/api/plans/admin/regions", json=region)
                assert saved.status_code == 200 and any(row["code"] == "EU" and row["countries"] == ["DE", "FR"] for row in saved.json()["regions"])
                assert (await client.put("/api/plans/admin/regions", json={**region, "code": "DACH", "countries": ["DE"]})).status_code == 422
                clash = await client.put("/api/plans/admin/regions", json={**region, "code": "DA", "countries": ["DE"]})
                assert clash.status_code == 409 and "DE (EU)" in clash.json()["detail"]
                state = (await client.get("/api/plans")).json()
                assert state["region"]["code"] == "EU" and state["region"]["currency"] == "EUR" and state["payments_enabled"] is True
                assert {plan["id"]: plan["price"] for plan in state["plans"]}["growth"] == 155
                assert (await client.post("/api/plans/checkout", json={"plan": "growth", "country": "DE"})).json()["status"] == "redirect"
                assert fake.calls[-1][2]["billing_address"] == {"country": "DE"}
                assert (await db.plan_orders.find_one({}))["currency"] == "EUR"
            assert plans.minor_units(1500, "JPY") == 1500 and plans.from_minor(12500, "KWD") == 12.5
        finally:
            plans.apply_regions([])
            plans._regions_loaded[0] = 0.0
    asyncio.run(isolated(run))
