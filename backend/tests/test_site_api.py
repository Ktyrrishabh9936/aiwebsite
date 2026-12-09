"""Landing site API: same answers as the site's Next.js routes, rate limits in the database, sheet and Retell calls."""
import asyncio
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import site_api
from tests.fake_mongo import FakeDb

PHONE, EMAIL = "+919820144518", "asha@example.com"
LEAD_ID = "123e4567-e89b-42d3-a456-426614174000"


class FakeResponse:
    def __init__(self, status_code=200, data=None):
        self.status_code, self._data, self.text = status_code, data or {}, json.dumps(data or {})

    def json(self):
        return self._data


class FakeHttp:
    """Stands in for httpx.AsyncClient and records every request."""
    calls, answers = [], {}

    def __init__(self, timeout=None, follow_redirects=False):
        self.follow_redirects = follow_redirects

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, json=None, data=None, headers=None):
        FakeHttp.calls.append({"method": "POST", "url": url, "json": json, "data": data, "headers": headers, "follow": self.follow_redirects})
        return FakeHttp.answers.get(url, FakeResponse(200, {"ok": True}))

    async def get(self, url, headers=None):
        FakeHttp.calls.append({"method": "GET", "url": url, "headers": headers})
        return FakeHttp.answers.get(url, FakeResponse(200, {}))


@pytest.fixture
def site(monkeypatch):
    for key in ("LEADS_WEBHOOK_URL", "LEADS_WEBHOOK_SECRET", "RETELL_API_KEY", "RETELL_AGENT_ID", "RETELL_FROM_NUMBER",
                "TURNSTILE_SECRET_KEY", "SETUP_REQUEST_TO"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("LEADS_WEBHOOK_URL", "https://script.google.com/macros/s/x/exec")
    monkeypatch.setenv("LEADS_WEBHOOK_SECRET", "s3cret")
    FakeHttp.calls, FakeHttp.answers = [], {}
    monkeypatch.setattr(site_api.httpx, "AsyncClient", FakeHttp)
    app = FastAPI()
    app.include_router(site_api.router, prefix="/api")
    app.state.db = FakeDb()
    return TestClient(app), app.state.db


def start(client, **extra):
    return client.post("/api/site/demo/start", json={"phone": PHONE, "email": EMAIL, "requirement": "Villa leads", "consent": True, **extra},
                       headers={"x-forwarded-for": "9.9.9.9, 10.0.0.1"})


def sheet_posts():
    return [call["json"] for call in FakeHttp.calls if "script.google.com" in call["url"]]


def test_demo_start_checks_input_like_the_site(site):
    client, _ = site
    assert client.post("/api/site/demo/start", content="not json").json() == {"ok": False, "error": "Invalid request."}
    assert start(client, phone="98201").json() == {"ok": False, "error": "Enter a valid phone number."}
    assert start(client, email="nope").json()["error"] == "Enter a valid email."
    response = start(client, consent=False)
    assert response.status_code == 400 and response.json()["error"] == "Consent is required for the demo call."
    # Honeypot: pretend success, place nothing, save nothing.
    assert start(client, website="spam.com").json() == {"ok": True, "simulated": True}
    assert FakeHttp.calls == []


def test_demo_without_retell_is_a_sample_call_and_the_lead_goes_to_the_sheet(site):
    client, _ = site
    response = start(client, activity={"seconds": 95.4, "explored": ["Pricing", "x" * 200]})
    body = response.json()
    assert response.status_code == 200 and body["ok"] and body["simulated"] is True and body["id"] == body["leadId"]
    [posted] = sheet_posts()
    assert posted["kind"] == "lead" and posted["id"] == body["leadId"] and posted["secret"] == "s3cret"
    assert posted["phone"] == PHONE and posted["email"] == EMAIL and posted["requirement"] == "Villa leads" and posted["source"] == "Landing live demo"
    assert posted["meta"]["consent"] is True and posted["meta"]["seconds"] == 95 and posted["meta"]["explored"] == ["Pricing", "x" * 80]
    assert posted["at"].endswith("Z")
    assert FakeHttp.calls[0]["follow"] is True   # Apps Script answers with a redirect


def test_demo_rate_limits_are_kept_in_the_database(site):
    client, db = site
    assert start(client).status_code == 200
    again = start(client)
    assert again.status_code == 429 and again.json()["error"] == "This number already had a demo today. Try again tomorrow."
    for number in ("+919820144519", "+919820144520"):
        assert start(client, phone=number).status_code in (200, 429)
    blocked = start(client, phone="+919820144521")
    assert blocked.status_code == 429 and blocked.json()["error"] == "Too many demos from your network. Try again in an hour."
    assert asyncio.run(db.site_rate_limits.count_documents({"key": "demo:ip:9.9.9.9"})) == 3


def test_an_old_hit_no_longer_counts():
    db = FakeDb()
    now = datetime.now(timezone.utc)
    assert asyncio.run(site_api.allow(db, "k", 1, timedelta(hours=1), now=now - timedelta(hours=2)))
    assert asyncio.run(site_api.allow(db, "k", 1, timedelta(hours=1), now=now))
    assert not asyncio.run(site_api.allow(db, "k", 1, timedelta(hours=1), now=now))


def test_retell_places_the_call_with_the_lead_details(site, monkeypatch):
    client, _ = site
    monkeypatch.setenv("RETELL_API_KEY", "rk")
    monkeypatch.setenv("RETELL_AGENT_ID", "agent_1")
    monkeypatch.setenv("RETELL_FROM_NUMBER", "+1 (555) 123-4567")
    FakeHttp.answers["https://api.retellai.com/v2/create-phone-call"] = FakeResponse(201, {"call_id": "call_abc123"})
    body = start(client).json()
    assert body == {"ok": True, "simulated": False, "id": "call_abc123", "leadId": body["leadId"]}
    [call] = [c for c in FakeHttp.calls if "retellai" in c["url"]]
    assert call["headers"]["Authorization"] == "Bearer rk"
    assert call["json"] == {"from_number": "+15551234567", "to_number": PHONE, "override_agent_id": "agent_1",
                            "retell_llm_dynamic_variables": {"requirement": "Villa leads", "email": EMAIL},
                            "metadata": {"source": "Landing live demo", "lead_id": body["leadId"]}, "idempotency_key": f"demo_{body['leadId']}"}


def test_a_retell_failure_answers_502(site, monkeypatch):
    client, _ = site
    for key, value in (("RETELL_API_KEY", "rk"), ("RETELL_AGENT_ID", "a"), ("RETELL_FROM_NUMBER", "+15551234567")):
        monkeypatch.setenv(key, value)
    FakeHttp.answers["https://api.retellai.com/v2/create-phone-call"] = FakeResponse(422, {"error": "bad"})
    response = start(client)
    assert response.status_code == 502 and response.json()["error"].startswith("We couldn")


def test_demo_status_reads_the_call_and_its_analysis(site, monkeypatch):
    client, _ = site
    assert client.get("/api/site/demo/status?id=x").status_code == 400
    assert client.get("/api/site/demo/status?id=call_abc123").json() == {"status": "failed", "lines": [], "qualification": None}
    for key, value in (("RETELL_API_KEY", "rk"), ("RETELL_AGENT_ID", "a"), ("RETELL_FROM_NUMBER", "+15551234567")):
        monkeypatch.setenv(key, value)
    FakeHttp.answers["https://api.retellai.com/v2/get-call/call_abc123"] = FakeResponse(200, {
        "call_status": "ended", "disconnection_reason": "user_hangup",
        "transcript_object": [{"role": "agent", "content": " Hi, this is Rova. "}, {"role": "user", "content": "Hello"}, {"role": "user", "content": " "}],
        "call_analysis": {"call_summary": "Wants a demo.", "custom_analysis_data": {"business": "Realty", "monthly_leads": 300,
                          "conversion_rate": "", "interested": "Yes", "meeting_booked": True, "meeting_time": "Fri 4 PM"}}})
    response = client.get("/api/site/demo/status?id=call_abc123")
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"status": "ended", "lines": [{"who": "rova", "text": "Hi, this is Rova."}, {"who": "you", "text": "Hello"}],
                               "qualification": {"business": "Realty", "monthlyLeads": "300", "conversion": None, "interested": True,
                                                 "meetingBooked": True, "meetingTime": "Fri 4 PM", "summary": "Wants a demo."}}
    FakeHttp.answers["https://api.retellai.com/v2/get-call/call_abc123"] = FakeResponse(200, {"call_status": "ended", "disconnection_reason": "dial_no_answer"})
    assert client.get("/api/site/demo/status?id=call_abc123").json() == {"status": "failed", "lines": [], "qualification": None}
    FakeHttp.answers["https://api.retellai.com/v2/get-call/call_abc123"] = FakeResponse(500, {})
    assert client.get("/api/site/demo/status?id=call_abc123").json()["status"] == "queued"   # keep polling


def test_demo_activity_updates_the_sheet_row(site):
    client, _ = site
    assert client.post("/api/site/demo/activity", content=json.dumps({"leadId": "nope"})).status_code == 400
    response = client.post("/api/site/demo/activity", content=json.dumps({
        "leadId": LEAD_ID, "demoStep": "Pipeline", "callStatus": "ended", "activity": {"seconds": 61, "explored": ["Demo"]},
        "qualification": {"business": "Realty", "interested": True, "summary": "s" * 2000}}), headers={"content-type": "text/plain"})
    assert response.status_code == 204
    [posted] = sheet_posts()
    assert posted["kind"] == "update" and posted["id"] == LEAD_ID and posted["secret"] == "s3cret"
    assert posted["demoStep"] == "Pipeline" and posted["business"] == "Realty" and posted["interested"] == "true"
    assert posted["meetingBooked"] == "" and len(posted["summary"]) == 1500 and posted["seconds"] == 61


def test_setup_request_saves_and_emails_the_team(site, monkeypatch):
    client, _ = site
    sent = []

    async def send_email(to, subject, html_body):
        sent.append((to, subject, html_body))
    import mailer
    monkeypatch.setattr(mailer, "send_email", send_email)
    request = {"subject": "Done-for-you setup", "name": "Asha", "email": EMAIL, "company": "Lumen", "message": "Help <b>us</b>"}
    assert client.post("/api/site/setup-request", json={**request, "email": "bad"}).json() == {"ok": False, "error": "Name and a valid email are required."}
    assert client.post("/api/site/setup-request", json={**request, "website": "x"}).json() == {"ok": True}
    assert client.post("/api/site/setup-request", json=request).json() == {"ok": True}
    assert sent == []   # SETUP_REQUEST_TO not set: sheet only
    [posted] = sheet_posts()
    assert posted["source"] == "Landing setup request: Done-for-you setup" and posted["requirement"] == "Help <b>us</b>"

    monkeypatch.setenv("SETUP_REQUEST_TO", "team@example.com")
    assert client.post("/api/site/setup-request", json=request).json() == {"ok": True}
    [(to, subject, html_body)] = sent
    assert to == "team@example.com" and subject == "Setup request: Asha · Lumen"
    assert "Help &lt;b&gt;us&lt;/b&gt;" in html_body and "Lumen" in html_body
    for _ in range(3):
        client.post("/api/site/setup-request", json=request)
    limited = client.post("/api/site/setup-request", json=request)
    assert limited.status_code == 429 and limited.json()["error"] == "Too many requests. Try again later."


def test_turnstile_is_checked_when_configured(site, monkeypatch):
    client, _ = site
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "ts")
    assert start(client).json()["error"] == "Please complete the security check."
    FakeHttp.answers["https://challenges.cloudflare.com/turnstile/v0/siteverify"] = FakeResponse(200, {"success": True})
    assert start(client, turnstileToken="tok").json()["ok"] is True
    [check] = [c for c in FakeHttp.calls if "turnstile" in c["url"]]
    assert check["data"] == {"secret": "ts", "response": "tok", "remoteip": "9.9.9.9"}
