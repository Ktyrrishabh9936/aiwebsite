"""Admin metrics: the country filter and the per-person retention table (in-memory data only)."""
import asyncio
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

import activity_log
import admin_metrics
from tests.fake_mongo import FakeDb

NOW = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)   # a Monday


class Request:
    def __init__(self, headers):
        self.headers = headers


def test_country_is_read_from_the_edge_headers_and_stored_with_the_visit():
    assert activity_log.country_of(Request({"cf-ipcountry": "in"})) == "IN"
    assert activity_log.country_of(Request({"cf-ipcountry": "XX", "x-vercel-ip-country": "us"})) == "US"
    assert activity_log.country_of(Request({})) == ""
    assert activity_log.country_of(None) == ""
    db = FakeDb()
    activity_log._seen.clear()
    assert asyncio.run(activity_log.record(db, "ws", "user", request=Request({"x-vercel-ip-country": "AE", "user-agent": "Mozilla iPhone"}), now=NOW)) is True
    row = asyncio.run(db.activity_events.find_one({"workspace_id": "ws"}))
    assert (row["country"], row["device"]) == ("AE", "phone")


def test_workspace_country_prefers_billing_then_visits_then_an_india_timezone():
    spaces = {"a": {"owner": "u1", "country": "GB", "zone": "Asia/Kolkata"}, "b": {"owner": "u2", "country": "", "zone": "Asia/Kolkata"},
              "c": {"owner": "u3", "country": "", "zone": "Asia/Kolkata"}, "d": {"owner": "u4", "country": "", "zone": "Europe/Berlin"}}
    data = {"spaces": spaces, "seen_country": {"u2": Counter({"US": 3, "IN": 1})}}
    admin_metrics.set_countries(data)
    assert [spaces[key]["country"] for key in "abcd"] == ["GB", "US", "IN", ""]


def test_user_cohorts_count_only_weeks_the_activity_log_covers():
    monday = NOW.replace(hour=0)
    early, late = monday - timedelta(days=20), monday - timedelta(days=13)      # signed up 3 and 2 weeks ago
    users = {"u1": {"email": "a@x.example", "created_at": early.isoformat()}, "u2": {"email": "b@x.example", "created_at": late.isoformat()},
             "u3": {"email": "c@x.example", "created_at": late.isoformat()}, "staff": {"email": "qa@arevei.com", "created_at": late.isoformat()}}
    data = {"users": users, "spaces": {"w2": {"owner": "u2"}}, "log_start": (monday - timedelta(days=10)).date(),
            "user_days": defaultdict(set, {"u2": {(late + timedelta(days=8)).date()}, "u1": {(early + timedelta(days=15)).date()}})}
    table = admin_metrics.user_cohorts(data, ["w2"], NOW, True, True)
    by_week = {row["week"]: row for row in table}
    first = by_week[(monday - timedelta(days=21)).date().isoformat()]
    second = by_week[(monday - timedelta(days=14)).date().isoformat()]
    assert first["signups"] == 1 and first["weeks"] == [100, None, 100, None, None]       # week 1 ended before the log started
    assert second["signups"] == 2 and second["weeks"] == [100, 50, None, None, None]      # the Arevei account is left out
    filtered = admin_metrics.user_cohorts(data, ["w2"], NOW, True, False)                  # with a filter: owners of the matching workspaces only
    assert sum(row["signups"] for row in filtered) == 1
