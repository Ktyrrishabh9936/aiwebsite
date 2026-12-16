"""Billing: Dodo payments become invoices, the billing page, cancel / resume, coupons on the payment page (in-memory database)."""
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
from fastapi import FastAPI

import plans
from tests.fake_mongo import FakeDb

NOW = datetime(2026, 12, 15, 9, 0, tzinfo=timezone.utc)
USER_ID = ObjectId()
USER = {"_id": USER_ID, "email": "owner@example.com", "name": "Asha Rao", "role": "user"}
SECRET = "whsec_" + base64.b64encode(b"billing-test-secret").decode()

# The shape of a real test-mode payment read from Dodo on 2026-12-15 (ids and names changed).
PAYMENT = {
    "payment_id": "pay_A1", "status": "succeeded", "total_amount": 1770000, "tax": 270000, "currency": "INR",
    "payment_method": "card", "card_last_four": "1450", "card_network": "visa", "customer": {"customer_id": "cus_1", "email": "owner@example.com", "name": "Asha Rao"},
    "created_at": "2026-12-15T08:52:12.576849Z", "subscription_id": "sub_1", "charge_type": "new",
    "service_periods": [{"subscription_id": "sub_1", "starts_at": "2026-12-15T08:52:12Z", "ends_at": "2027-01-15T08:52:23Z"}],
    "metadata": {"plan": "growth_pro", "user_id": str(USER_ID)}, "refunds": [], "refund_status": None,
}
SUBSCRIPTION = {
    "subscription_id": "sub_1", "status": "active", "product_id": "pdt_pro", "currency": "USD", "recurring_pre_tax_amount": 16244,
    "next_billing_date": "2027-01-15T08:52:23Z", "previous_billing_date": "2026-12-15T08:52:12Z", "created_at": "2026-12-15T08:52:12Z",
    "customer": {"customer_id": "cus_1", "email": "owner@example.com", "name": "Asha Rao"}, "metadata": {"plan": "growth_pro", "user_id": str(USER_ID)},
    "cancel_at_next_billing_date": False, "discount_cycles_remaining": None, "billing": {"country": "IN", "zipcode": "560001"},
}


class FakeDodo:
    def __init__(self):
        self.calls = []
        self.subscription = dict(SUBSCRIPTION)
        self.payments = {"pay_A1": dict(PAYMENT)}

    async def __call__(self, method, path, **kwargs):
        self.calls.append((method, path, kwargs.get("json"), kwargs.get("params")))
        body = {}
        if path == "/subscriptions/sub_1":
            if method == "PATCH":
                self.subscription["cancel_at_next_billing_date"] = kwargs["json"]["cancel_at_next_billing_date"]
            body = self.subscription
        elif path == "/payments":
            body = {"items": [{key: value for key, value in row.items() if key not in ("tax", "refunds")} for row in self.payments.values()]}
        elif path.startswith("/payments/"):
            body = self.payments[path.rsplit("/", 1)[1]]
        elif path == "/discounts":
            body = {"discount_id": "dsc_new"}
        elif path == "/checkouts":
            body = {"session_id": "cks_1", "checkout_url": "https://test.checkout.dodopayments.com/session/cks_1"}
        return httpx.Response(200, json=body)


@pytest.fixture(autouse=True)
def environment(monkeypatch):
    monkeypatch.setenv("DODO_PAYMENTS_API_KEY", "dodo_test_key")
    monkeypatch.setenv("DODO_PAYMENTS_WEBHOOK_SECRET", SECRET)
    monkeypatch.setenv("DODO_PRODUCT_GROWTH", "pdt_growth")
    monkeypatch.setenv("DODO_PRODUCT_GROWTH_PRO", "pdt_pro")
    emails = []
    monkeypatch.setattr(plans, "send_email_background", lambda *args: emails.append(args))
    monkeypatch.setattr(plans, "utcnow", lambda: NOW)

    async def current_user(request, db):
        return dict(USER)
    monkeypatch.setattr(plans, "get_current_user", current_user)
    dodo = FakeDodo()
    monkeypatch.setattr(plans, "dodo", dodo)
    yield {"emails": emails, "dodo": dodo}


def run(scenario):
    async def go():
        db = FakeDb()
        await db.users.insert_one(dict(USER))
        app = FastAPI()
        app.state.db = db
        app.include_router(plans.router, prefix="/api")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://app.example") as client:
            await scenario(db, client)
    asyncio.run(go())


def signed(body, event_id="msg_1"):
    raw = json.dumps(body).encode()
    stamp = str(int(time.time()))
    key = base64.b64decode(SECRET.removeprefix("whsec_"))
    signature = base64.b64encode(hmac.new(key, f"{event_id}.{stamp}.".encode() + raw, hashlib.sha256).digest()).decode()
    return raw, {"webhook-id": event_id, "webhook-timestamp": stamp, "webhook-signature": f"v1,{signature}", "content-type": "application/json"}


def test_payment_webhook_records_the_amount_charged_with_tax_once(environment, monkeypatch):
    monkeypatch.setattr(plans, "utcnow", lambda: datetime.now(timezone.utc))   # the signature check uses the real clock
    async def scenario(db, client):
        await db.account_plans.insert_one({"user_id": str(USER_ID), "plan": "free"})
        raw, headers = signed({"type": "subscription.active", "data": SUBSCRIPTION}, "msg_s")
        assert (await client.post("/api/plans/dodo/webhook", content=raw, headers=headers)).status_code == 200
        for event_id in ("msg_p", "msg_p2"):   # Dodo retries: a second delivery with a new id must not double the invoice
            raw, headers = signed({"type": "payment.succeeded", "data": PAYMENT}, event_id)
            assert (await client.post("/api/plans/dodo/webhook", content=raw, headers=headers)).status_code == 200
        rows = await db.plan_payments.find({}).to_list(10)
        assert len(rows) == 1
        row = rows[0]
        assert (row["total"], row["tax"], row["currency"], row["status"], row["method"]["label"]) == (17700, 2700, "INR", "paid", "Visa •••• 1450")
        assert row["description"].startswith("Growth Pro · 15 Dec – 15 Jan")
        # The receipt goes out once, even though the event came twice.
        assert [email[1] for email in environment["emails"]] == ["Payment received: ₹17,700 for SalesMars"]
        assert await db.plan_invoices.count_documents({}) == 0   # the old, pre-tax USD rows are no longer written
    run(scenario)


def test_failed_payment_is_listed_with_its_reason_and_not_offered_as_invoice(environment):
    async def scenario(db, client):
        await db.account_plans.insert_one({"user_id": str(USER_ID), "plan": "growth_pro", "dodo_subscription_id": "sub_1"})
        failed = {**PAYMENT, "payment_id": "pay_F", "status": "failed", "error_message": "Card declined", "created_at": "2026-12-15T08:00:00Z"}
        await plans.record_payment(db, failed, NOW)
        row = plans.payment_out(await db.plan_payments.find_one({"payment_id": "pay_F"}))
        assert (row["status"], row["status_text"], row["error"], row["invoice"]) == ("failed", "Failed", "Card declined", False)
        assert environment["emails"][0][1] == "Your SalesMars payment did not go through"
        assert (await client.get("/api/plans/invoices/pay_F/pdf")).status_code == 404
    run(scenario)


def test_refund_marks_the_payment_refunded():
    async def scenario(db, client):
        await db.account_plans.insert_one({"user_id": str(USER_ID), "plan": "growth_pro", "dodo_subscription_id": "sub_1"})
        refunded = {**PAYMENT, "refunds": [{"amount": 590000, "status": "succeeded"}], "refund_status": "partial"}
        await plans.record_payment(db, refunded, NOW, notify=False)
        row = await db.plan_payments.find_one({"payment_id": "pay_A1"})
        assert (row["status"], row["refunded"]) == ("partly_refunded", 5900)
    run(scenario)


def test_billing_page_reads_dodo_when_the_webhook_was_missed(environment):
    async def scenario(db, client):
        await db.account_plans.insert_one({"user_id": str(USER_ID), "plan": "growth_pro", "dodo_subscription_id": "sub_1", "dodo_status": "active",
                                           "period_end": "2027-01-15T08:52:23+00:00", "dodo_customer_id": "cus_1"})
        data = (await client.get("/api/plans/billing")).json()
        sub = data["subscription"]
        assert (sub["status_text"], sub["plan_name"], sub["amount"], sub["can_manage"]) == ("Active", "Growth Pro", {"total": 17700, "tax": 2700, "subtotal": 15000, "currency": "INR"}, True)
        assert data["payment_method"]["label"] == "Visa •••• 1450"
        assert data["billing"] == {"name": "Asha Rao", "email": "owner@example.com", "country": "IN", "zipcode": "560001"}
        assert [row["payment_id"] for row in data["payments"]] == ["pay_A1"]
        # The list has no tax, so the full payment was read once; a second visit inside 10 minutes does not call Dodo.
        calls = len(environment["dodo"].calls)
        assert ("GET", "/payments/pay_A1", None, None) in environment["dodo"].calls
        await client.get("/api/plans/billing")
        assert len(environment["dodo"].calls) == calls
        # Old payments found by a sync are recorded without sending a receipt days later.
        plans_state = (await client.get("/api/plans")).json()
        assert plans_state["invoices"][0]["amount"] == 17700 and plans_state["last_payment"]["status"] == "paid"
    run(scenario)


def test_cancel_keeps_the_plan_until_the_paid_month_ends_and_resume_undoes_it(environment):
    async def scenario(db, client):
        await db.account_plans.insert_one({"user_id": str(USER_ID), "plan": "growth_pro", "dodo_subscription_id": "sub_1", "dodo_status": "active",
                                           "period_end": "2027-01-15T08:52:23+00:00", "dodo_customer_id": "cus_1", "auto_renew": True})
        data = (await client.post("/api/plans/subscription/cancel", json={"reason": "Too expensive"})).json()
        assert ("PATCH", "/subscriptions/sub_1", {"cancel_at_next_billing_date": True}, None) in environment["dodo"].calls
        sub = data["subscription"]
        assert (sub["cancel_at_period_end"], sub["auto_renew"], sub["status_text"], data["plan"]["id"]) == (True, False, "Cancels on 15 Jan 2027", "growth_pro")
        data = (await client.post("/api/plans/subscription/resume")).json()
        assert (data["subscription"]["cancel_at_period_end"], data["subscription"]["auto_renew"], data["subscription"]["status_text"]) == (False, True, "Active")
    run(scenario)


def test_checkout_sends_the_coupon_as_discount_code(environment):
    async def scenario(db, client):
        await db.coupons.insert_one({"code": "LAUNCH30", "kind": "percent", "value": 30, "months": 3, "plans": [], "active": True, "used": 0})
        assert (await client.post("/api/plans/coupon", json={"code": "launch30"})).status_code == 200
        response = await client.post("/api/plans/checkout", json={"plan": "growth", "country": "IN"})
        assert response.json()["status"] == "redirect"
        checkout = next(call for call in environment["dodo"].calls if call[1] == "/checkouts")[2]
        assert checkout["discount_code"] == "LAUNCH30" and "discount_codes" not in checkout
        # A coupon made before payments were switched on is created on Dodo the first time it is used.
        created = next(call for call in environment["dodo"].calls if call[1] == "/discounts")[2]
        assert (created["amount"], created["subscription_cycles"], created["restricted_to"]) == (3000, 3, ["pdt_growth", "pdt_pro"])
        assert (await db.coupons.find_one({"code": "LAUNCH30"}))["dodo_discount_id"] == "dsc_new"
        # The code can be taken off again before paying.
        state = (await client.request("DELETE", "/api/plans/coupon")).json()
        assert state["coupon"] is None
    run(scenario)


def test_switching_a_coupon_off_expires_it_on_the_payment_page(environment, monkeypatch):
    async def scenario(db, client):
        monkeypatch.setattr(plans, "get_current_user", lambda request, db: _admin())
        await db.coupons.insert_one({"code": "DIWALI20", "kind": "percent", "value": 20, "months": 1, "plans": ["growth"], "active": True, "used": 0, "dodo_discount_id": "dsc_9"})
        body = {"code": "DIWALI20", "kind": "percent", "value": 25, "plans": ["growth"], "months": 2, "active": False}
        assert (await client.put("/api/plans/admin/coupons", json=body)).status_code == 200
        patch = next(call for call in environment["dodo"].calls if call[0] == "PATCH")
        assert patch[1] == "/discounts/dsc_9"
        assert (patch[2]["amount"], patch[2]["subscription_cycles"], patch[2]["expires_at"], patch[2]["restricted_to"]) == (2500, 2, NOW.isoformat(), ["pdt_growth"])
    run(scenario)


async def _admin():
    return {**USER, "role": "admin"}


def test_fixed_amount_coupons_are_refused_while_online_payment_is_on(environment, monkeypatch):
    async def scenario(db, client):
        monkeypatch.setattr(plans, "get_current_user", lambda request, db: _admin())
        response = await client.put("/api/plans/admin/coupons", json={"code": "FLAT500", "kind": "fixed", "value": 500})
        assert response.status_code == 422
    run(scenario)


def test_subscription_event_alone_brings_in_the_payment_and_invoice(environment, monkeypatch):
    # On 2026-12-16 a live test payment arrived as subscription events only; its payment row was missing.
    monkeypatch.setattr(plans, "utcnow", lambda: datetime.now(timezone.utc))
    async def scenario(db, client):
        raw, headers = signed({"type": "subscription.active", "data": SUBSCRIPTION}, "msg_only_sub")
        assert (await client.post("/api/plans/dodo/webhook", content=raw, headers=headers)).status_code == 200
        row = await db.plan_payments.find_one({"payment_id": "pay_A1"})
        assert (row["total"], row["tax"], row["status"]) == (17700, 2700, "paid")
    run(scenario)


def test_a_failed_webhook_can_be_retried(environment, monkeypatch):
    monkeypatch.setattr(plans, "utcnow", lambda: datetime.now(timezone.utc))
    async def scenario(db, client):
        async def broken(*args, **kwargs):
            raise RuntimeError("database hiccup")
        monkeypatch.setattr(plans, "record_payment", broken)
        raw, headers = signed({"type": "payment.succeeded", "data": PAYMENT}, "msg_retry")
        with pytest.raises(RuntimeError):
            await client.post("/api/plans/dodo/webhook", content=raw, headers=headers)
        assert await db.dodo_events.count_documents({"_id": "msg_retry"}) == 0   # the retry is not skipped
    run(scenario)
