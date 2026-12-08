"""Duplicate workspace, catalogue pricing, report additions and the activity log (in-memory data only)."""
import asyncio
from datetime import date, datetime, timezone

import pytest
from bson import ObjectId
from fastapi import HTTPException

import activity_log
import catalog
import workspace_duplicate
from crm_performance import PerformanceTotals, date_bounds, performance_pipeline
from tests.fake_mongo import FakeDb

run = asyncio.run


# ---------------------------------------------------------------- duplicate workspace
def seeded():
    db, owner, source_id, profile_id = FakeDb(), ObjectId(), ObjectId(), ObjectId()
    user = {"_id": owner, "role": "user"}
    source = {"_id": source_id, "user_id": str(owner), "name": "Northlight", "website_url": "https://northlight.example", "currency": "USD",
              "modules": {"agency": True, "real_estate": False}, "brain": {"business_profile": {"company_name": "Northlight"}},
              "quick_start": {"questions": ["Budget?"]}, "qualification_profile_id": str(profile_id), "public_key": "old-key",
              "ai_ops": {"enabled": True, "run_at": "09:00", "memory": ["old"], "last_run_at": "2026-12-01"},
              "voice_secret": "never-copied", "strategy_status": "ready"}

    async def fill():
        await db.workspaces.insert_one(source)
        await db.qualification_profiles.insert_one({"_id": profile_id, "workspace_id": str(source_id), "name": "Default"})
        await db.crm_settings.insert_one({"workspace_id": str(source_id), "states": [{"key": "new"}], "templates": [{"id": "t1"}]})
        await db.ai_agents.insert_one({"workspace_id": str(source_id), "name": "Ping", "profile_id": str(profile_id), "stats": {"calls": 9}})
        await db.plivo_workflow_configs.insert_one({"workspace_id": str(source_id), "call_mode": "automatic", "timezone": "Asia/Kolkata",
                                                    "calling_window": {"start": "10:00", "end": "19:00"}, "agent_id": "secret-agent"})
        await db.crm_leads.insert_one({"workspace_id": str(source_id), "name": "A lead"})
        await db.workspace_memberships.insert_one({"workspace_id": str(source_id), "user_id": "member", "active": True})
        await db.workspace_voice_provider_configs.insert_one({"workspace_id": str(source_id), "api_key": "secret"})
    run(fill())
    return db, user, source


def test_duplicate_copies_setup_and_nothing_else():
    db, user, source = seeded()
    doc, copied = run(workspace_duplicate.duplicate_workspace(db, source, user))
    new_id = str(doc["_id"])
    assert doc["name"] == "Northlight copy" and doc["user_id"] == str(user["_id"])
    assert doc["brain"] == source["brain"] and doc["brain_status"] == "ready" and doc["currency"] == "USD"
    assert doc["public_key"] != "old-key" and "voice_secret" not in doc and "strategy_status" not in doc
    assert doc["ai_ops"] == {"run_at": "09:00", "enabled": False}            # no run history, and the daily run starts off
    profile = run(db.qualification_profiles.find_one({"workspace_id": new_id}))
    assert doc["qualification_profile_id"] == str(profile["_id"]) != source["qualification_profile_id"]
    assert run(db.crm_settings.find_one({"workspace_id": new_id}))["templates"] == [{"id": "t1"}]
    agent = run(db.ai_agents.find_one({"workspace_id": new_id}))
    assert agent["name"] == "Ping" and agent["profile_id"] == str(profile["_id"]) and "stats" not in agent
    calling = run(db.plivo_workflow_configs.find_one({"workspace_id": new_id}))
    assert calling["call_mode"] == "manual" and calling["calling_window"]["start"] == "10:00" and "agent_id" not in calling
    for name in ("crm_leads", "workspace_memberships", "workspace_voice_provider_configs"):
        assert run(db[name].count_documents({"workspace_id": new_id})) == 0
    assert copied == {"qualification_profiles": 1, "agents": 1, "crm_settings": True, "calling_hours": True}


def test_duplicate_names_do_not_collide_and_the_plan_limit_counts(monkeypatch):
    db, user, source = seeded()
    run(workspace_duplicate.duplicate_workspace(db, source, user))
    second, _ = run(workspace_duplicate.duplicate_workspace(db, source, user))
    assert second["name"] == "Northlight copy 2"
    assert workspace_duplicate.copy_name("", set()) == "Workspace copy"
    import plans
    async def usage(db, user_id, now=None):
        return {"workspaces": await db.workspaces.count_documents({"user_id": str(user_id)})}, None
    monkeypatch.setattr(plans, "account_usage", usage)
    # The Free plan allows one workspace; this owner now has three.
    assert run(workspace_duplicate.workspace_limit_reached(db, user)) is True
    assert run(workspace_duplicate.workspace_limit_reached(db, {**user, "role": "admin"})) is False


# ---------------------------------------------------------------- catalogue pricing and access
def test_catalogue_price_range_and_period():
    item = catalog.clean_item({"name": "Website", "kind": "service", "price": "180000", "details": {"price_max": "300000", "price_period": "", "timeline": "6 weeks"}})
    assert item["details"] == {"price_max": "300000.00", "price_period": "", "timeline": "6 weeks", "price_max_minor": 30000000}
    care = catalog.clean_item({"name": "Care", "kind": "service", "price": "15000", "details": {"price_period": "Month"}})
    assert care["details"]["price_period"] == "month" and care["details"]["price_max"] == ""
    with pytest.raises(HTTPException):
        catalog.clean_item({"name": "X", "kind": "service", "price": "500", "details": {"price_max": "100"}})
    with pytest.raises(HTTPException):
        catalog.clean_item({"name": "X", "kind": "service", "price": "500", "details": {"price_period": "fortnight"}})


def test_catalogue_is_open_to_agencies_and_other_businesses_but_not_real_estate_only():
    assert catalog.catalog_enabled({"modules": {"agency": True, "real_estate": True}})
    assert catalog.catalog_enabled({"modules": {"agency": False, "real_estate": False}})
    assert not catalog.catalog_enabled({"modules": {"agency": False, "real_estate": True}})
    assert not catalog.catalog_enabled({})          # a new workspace is real estate by default


# ---------------------------------------------------------------- reports
def test_performance_reports_sources_first_response_won_value_and_time_in_stage():
    lower, upper = date_bounds(date(2026, 9, 1), date(2026, 9, 30))
    def lead(source, minutes=None, **extra):
        doc = {"_id": ObjectId(), "created_at": "2026-09-20T10:00:00+00:00", "status": "new", "source": source, **extra}
        if minutes is not None:
            doc["plivo_call_sessions"] = [{"_id": ObjectId(), "created_at": f"2026-09-20T10:{minutes:02d}:00+00:00", "status": "completed", "call_uuid": f"call-{minutes}"}]
        return doc
    totals = PerformanceTotals()
    totals.add(lead("meta", 2, lead_status="QUALIFIED"), lower, upper)
    totals.add(lead("meta", 4), lower, upper)
    totals.add(lead("landing_form", status="won", opportunity={"total_minor": 500000},
                    stage_history=[{"from": "new", "to": "proposal", "at": "2026-09-22T10:00:00+00:00"},
                                   {"from": "proposal", "to": "won", "at": "2026-09-23T10:00:00+00:00"}, "broken"]), lower, upper)
    out = totals.output()
    assert [{k: v for k, v in row.items() if k != "won"} for row in out["sources"]] == [{"source": "meta", "leads": 2, "qualified": 1, "qualified_rate": 50.0},
                              {"source": "landing_form", "leads": 1, "qualified": 0, "qualified_rate": 0.0}]
    assert all(isinstance(row["won"], int) for row in out["sources"])
    assert out["sales"]["first_response_seconds"] == 180 and out["sales"]["first_response_sample"] == 2
    assert out["sales"]["won_value_minor"] == 500000
    assert out["stage_days"] == [{"key": "new", "days": 2.0, "moves": 1}, {"key": "proposal", "days": 1.0, "moves": 1}]


def test_performance_can_be_limited_to_one_sales_agent():
    lower, upper = date_bounds(date(2026, 9, 1), date(2026, 9, 30))
    assert "sales_assignment.sales_agent_id" not in performance_pipeline("ws", lower, upper)[0]["$match"]
    assert performance_pipeline("ws", lower, upper, None, "agent-1")[0]["$match"]["sales_assignment.sales_agent_id"] == "agent-1"


# ---------------------------------------------------------------- activity log
def test_activity_is_recorded_once_an_hour_and_never_raises():
    activity_log._seen.clear()
    db, now = FakeDb(), datetime(2026, 12, 7, 10, 15, tzinfo=timezone.utc)
    assert run(activity_log.record(db, "ws", "user", now=now)) is True
    assert run(activity_log.record(db, "ws", "user", now=now.replace(minute=50))) is False     # same hour
    assert run(activity_log.record(db, "ws", "user", now=now.replace(hour=11))) is True
    assert run(activity_log.record(db, "ws", "other", now=now)) is True
    assert run(db.activity_events.count_documents({})) == 3
    row = run(db.activity_events.find_one({"user_id": "user", "hour": "2026-12-07T10"}))
    assert row["day"] == "2026-12-07" and row["kind"] == "active"
    assert run(activity_log.record(object(), "ws", "user", now=now.replace(hour=12))) is False  # a broken database is swallowed
    assert run(activity_log.record(db, "", "user", now=now)) is False


def test_onboarding_step_keeps_the_first_time():
    db = FakeDb()
    first, later = datetime(2026, 12, 1, tzinfo=timezone.utc), datetime(2026, 12, 5, tzinfo=timezone.utc)
    run(activity_log.onboarding_step(db, "user", "source", "ws", now=first))
    run(activity_log.onboarding_step(db, "user", "source", "ws", now=later))
    assert run(db.onboarding_steps.count_documents({})) == 1
    assert run(db.onboarding_steps.find_one({"user_id": "user"}))["at"] == first.isoformat()
