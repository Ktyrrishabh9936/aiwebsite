"""Website reading: fast, clear failures; jobs that finish on Lambda; no Brain stuck in "building"."""
import asyncio
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest

import background_jobs
import crawler


def run(coro):
    return asyncio.run(coro)


def fake_site(monkeypatch, routes):
    """routes: path -> (status, content_type, body) or an exception instance."""
    def handler(request):
        route = routes.get(request.url.path, (404, "text/html", "missing"))
        if isinstance(route, Exception):
            raise route
        status, ctype, body = route
        return httpx.Response(status, headers={"content-type": ctype}, text=body)

    real = httpx.AsyncClient
    monkeypatch.setattr(crawler.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))


HOME = "<html><head><title>Acme</title><meta name='description' content='Acme builds solar roofs for homes.'></head><body>" \
       "<p>We design and install solar roofs across Pune with ten years of warranty.</p>" \
       "<a href='/about'>About</a><a href='/pricing'>Pricing</a><a href='https://other.com/x'>Out</a><a href='/brochure.pdf'>PDF</a></body></html>"
PAGE = "<html><body><p>Our team of engineers has installed more than two thousand roofs so far.</p></body></html>"


def test_crawl_reads_home_then_linked_pages_of_the_same_site(monkeypatch):
    fake_site(monkeypatch, {"/": (200, "text/html", HOME), "/about": (200, "text/html", PAGE), "/pricing": (500, "text/html", "x")})
    crawl = run(crawler.crawl_site("acme.com"))
    assert crawl["origin"] == "https://acme.com"
    assert crawl["pages"] == ["https://acme.com", "https://acme.com/about"]
    assert "solar roofs" in crawl["combined_text"] and crawl["page_count"] == 2


@pytest.mark.parametrize("route,words", [
    ((403, "text/html", "no"), "blocks automated reading"),
    ((404, "text/html", "no"), "404"),
    ((200, "application/pdf", "%PDF"), "isn’t a web page"),
    ((200, "text/html", "<html><body><div id='root'></div></body></html>"), "almost no readable text"),
    (httpx.ConnectError("dns"), "couldn’t reach"),
    (httpx.ReadTimeout("slow"), "too long"),
])
def test_check_site_gives_a_plain_reason_at_once(monkeypatch, route, words):
    fake_site(monkeypatch, {"/": route})
    with pytest.raises(crawler.SiteUnreadable) as caught:
        run(crawler.check_site("https://acme.com"))
    assert words in str(caught.value)


def test_a_bad_address_is_refused_before_any_request():
    with pytest.raises(crawler.SiteUnreadable):
        crawler.normalise_url("not a site")


def test_on_lambda_a_job_is_handed_to_its_own_invocation(monkeypatch):
    calls = []

    class Client:
        def invoke(self, **kwargs):
            calls.append(kwargs)

    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "arevei-backend")
    monkeypatch.setattr(background_jobs, "_lambda_client", lambda: Client())
    assert background_jobs.dispatch("build_brain", ws_id="w1", url="https://acme.com", model_id="m") == "invoked"
    assert calls[0]["InvocationType"] == "Event" and calls[0]["FunctionName"] == "arevei-backend"
    assert json.loads(calls[0]["Payload"]) == {"action": "background_job", "job": "build_brain", "kwargs": {"ws_id": "w1", "url": "https://acme.com", "model_id": "m"}}


def test_off_lambda_a_job_runs_as_a_task(monkeypatch):
    monkeypatch.delenv("AWS_LAMBDA_FUNCTION_NAME", raising=False)
    ran = []

    async def fake_run(job, kwargs):
        ran.append((job, kwargs))

    monkeypatch.setattr(background_jobs, "run_job", fake_run)

    async def main():
        assert background_jobs.dispatch("send_email", to_email="a@b.co") == "task"
        await asyncio.sleep(0)

    run(main())
    assert ran == [("send_email", {"to_email": "a@b.co"})]


def test_lambda_handler_runs_a_background_job(monkeypatch):
    import lambda_handler
    seen = []

    async def fake_run(job, kwargs):
        seen.append((job, kwargs))

    monkeypatch.setattr(background_jobs, "run_job", fake_run)
    assert lambda_handler.handler({"action": "background_job", "job": "strategy", "kwargs": {"ws_id": "w1"}}, None) == {"job": "strategy", "ok": True}
    assert seen == [("strategy", {"ws_id": "w1"})]


class FakeWorkspaces:
    def __init__(self):
        self.updates = []

    async def update_one(self, query, update):
        self.updates.append((query, update))


class FakeDb:
    def __init__(self):
        self.workspaces = FakeWorkspaces()


def iso(minutes_ago):
    return (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).isoformat()


def test_a_stuck_brain_becomes_an_error_with_a_reason():
    db = FakeDb()
    ws = run(background_jobs.settle_stale_brain(db, {"_id": "w1", "brain_status": "building", "brain_started_at": iso(10)}))
    assert ws["brain_status"] == "error" and "took too long" in ws["brain_error"]
    assert db.workspaces.updates[0][0]["brain_status"] == "building"


def test_a_recent_build_and_old_stuck_workspaces_without_a_start_time():
    db = FakeDb()
    fresh = {"_id": "w1", "brain_status": "building", "brain_started_at": iso(1)}
    assert run(background_jobs.settle_stale_brain(db, fresh)) is fresh and not db.workspaces.updates
    legacy = run(background_jobs.settle_stale_brain(db, {"_id": "w2", "brain_status": "building", "created_at": iso(60 * 24 * 90)}))
    assert legacy["brain_status"] == "error"
