"""Brain learning, version results and schedule-the-plan. Fakes only: no database, no model, no calls."""
import asyncio
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from bson import ObjectId
from fastapi import HTTPException
import pytest

import brain_learning as learning
import brain_versions as versions
import sales_leadership as sales

NOW = datetime(2026, 12, 1, 9, tzinfo=timezone.utc)
WS = ObjectId()
BRAIN = {"audience": {"icps": [{"name": "Funded founders", "objections": ["Too expensive"]}], "buying_triggers": ["New funding round"]},
         "business_profile": {"company_name": "Studio"}}


def lookup(row, key):
    for part in key.split("."):
        row = row.get(part) if isinstance(row, dict) else None
    return row


def matches(row, query):
    for key, expected in query.items():
        value = lookup(row, key)
        if isinstance(expected, dict) and any(str(k).startswith("$") for k in expected):
            if "$in" in expected and value not in expected["$in"]: return False
            if "$ne" in expected and value == expected["$ne"]: return False
            if "$lte" in expected and (value is None or value > expected["$lte"]): return False
            if "$gte" in expected and (value is None or value < expected["$gte"]): return False
        elif value != expected: return False
    return True


class Cursor:
    def __init__(self, rows): self.rows = rows
    def sort(self, key, direction=1): self.rows = sorted(self.rows, key=lambda row: row.get(key) or "", reverse=direction < 0); return self
    async def to_list(self, limit): return deepcopy(self.rows[:limit])


class Collection:
    def __init__(self, rows=()): self.rows = deepcopy(list(rows))
    def find(self, query=None, *_): return Cursor([row for row in self.rows if matches(row, query or {})])
    async def find_one(self, query, *_, sort=None):
        rows = [row for row in self.rows if matches(row, query)]
        if sort and rows: rows = sorted(rows, key=lambda row: row[sort[0][0]], reverse=sort[0][1] < 0)
        return deepcopy(rows[0]) if rows else None
    async def count_documents(self, query): return len([row for row in self.rows if matches(row, query)])
    async def insert_one(self, doc): self.rows.append({"_id": ObjectId(), **deepcopy(doc)})
    async def update_one(self, query, update, upsert=False):
        row = next((r for r in self.rows if matches(r, query)), None)
        if row is None:
            if upsert: self.rows.append({**query, **deepcopy(update.get("$setOnInsert", {}))})
            return SimpleNamespace(matched_count=0)
        for key, value in update.get("$set", {}).items():
            target, parts = row, key.split(".")
            for part in parts[:-1]: target = target.setdefault(part, {})
            target[parts[-1]] = deepcopy(value)
        for key in update.get("$unset", {}):
            target, parts = row, key.split(".")
            for part in parts[:-1]: target = target.get(part) or {}
            target.pop(parts[-1], None)
        return SimpleNamespace(matched_count=1)


def call_lead(days_ago=2, status="qualified", **extra):
    when = (NOW - timedelta(days=days_ago)).isoformat()
    return {"_id": ObjectId(), "workspace_id": str(WS), "status": status, "updated_at": when, "created_at": when,
            "qualification_call": {"summary": "Asked about pricing and timeline", "call_timestamp": when, "engine_result": {"lead_status": "QUALIFIED"}}, **extra}


def database(workspace=None, leads=None):
    ws = {"_id": WS, "brain": deepcopy(BRAIN), "brain_status": "ready", "model_id": "test", **(workspace or {})}
    return SimpleNamespace(workspaces=Collection([ws]), crm_leads=Collection(leads if leads is not None else [call_lead(), call_lead(3, "lost")]),
                           brain_versions=Collection(), brain_proposals=Collection(), notifications=Collection(), ai_ops_actions=Collection(), tasks=Collection())


ANSWER = {"summary": "New objection heard", "changes": [
    {"icp": "funded founders", "field": "objections", "add": ["Too expensive", "Need board sign-off"]},
    {"icp": "Funded founders", "field": "buying_triggers", "add": ["New funding round", "Hiring a sales lead"]},
    {"icp": "Funded founders", "field": "pricing", "add": ["ignored"]}],
    "insights": [{"text": "Leads decide faster when a fixed scope is offered.", "basis": "calls", "count": 9}]}


@pytest.fixture
def model(monkeypatch):
    mocked = AsyncMock(return_value=deepcopy(ANSWER))
    monkeypatch.setattr(learning, "suggest", mocked)
    return mocked


def workspace(db): return db.workspaces.rows[0]


def test_approve_first_writes_nothing_until_the_owner_approves(model):
    async def run():
        db = database()
        assert await learning.run(db, deepcopy(workspace(db)), NOW, manual=True) == "pending"
        assert workspace(db)["brain"] == BRAIN and not db.brain_versions.rows     # nothing was written
        proposal = db.brain_proposals.rows[0]
        assert proposal["status"] == "pending" and proposal["counts"] == {"calls": 2, "won": 0, "lost": 1, "approvals": 0}
        assert proposal["changes"] == [{"icp": "Funded founders", "field": "objections", "add": ["Need board sign-off"]},
                                       {"icp": "Funded founders", "field": "buying_triggers", "add": ["Hiring a sales lead"]}]
        assert proposal["insights"][0]["source"] == "Learned from 2 calls"      # never more evidence than there was
        assert db.notifications.rows[0]["kind"] == "approval"
        # A second update waits for the owner instead of stacking proposals.
        assert await learning.run(db, deepcopy(workspace(db)), NOW) == "waiting"
        assert len(db.brain_proposals.rows) == 1 and model.await_count == 1

        number = await learning.approve(db, deepcopy(workspace(db)), proposal, "Sarah", NOW)
        saved = workspace(db)["brain"]
        assert saved["audience"]["icps"][0]["objections"] == ["Too expensive", "Need board sign-off"]
        assert saved["audience"]["icps"][0]["buying_triggers"] == ["Hiring a sales lead"]
        assert saved["decision_memory"]["learned"][0] == {"text": "Leads decide faster when a fixed scope is offered.", "source": "Learned from 2 calls", "at": NOW.isoformat()}
        assert saved["business_profile"] == BRAIN["business_profile"]
        assert number == 2 and [(row["number"], row["source"]) for row in db.brain_versions.rows] == [(1, "start"), (2, "pipeline")]
        latest = db.brain_versions.rows[-1]
        assert latest["note"] == "learned from 2 calls and 1 lost deal" and latest["meta"] == {"counts": proposal["counts"]} and latest["author"] == "Sarah"
        assert db.brain_proposals.rows[0]["status"] == "approved"
        assert workspace(db)["brain_learning"]["last_summary"] == "added 1 objection, 1 buying trigger, 1 insight"
        with pytest.raises(HTTPException): await learning.approve(db, deepcopy(workspace(db)), proposal, "Sarah", NOW)
        assert len(db.brain_versions.rows) == 2
    asyncio.run(run())


def test_automatic_mode_applies_only_when_the_owner_chose_it(model):
    async def run():
        db = database({"brain_learning": {"frequency": "weekly", "apply": "auto"}})
        assert await learning.run(db, deepcopy(workspace(db)), NOW) == "applied"
        assert workspace(db)["brain"]["audience"]["icps"][0]["objections"][-1] == "Need board sign-off"
        assert db.brain_versions.rows[-1]["source"] == "pipeline" and not db.brain_proposals.rows
        assert db.notifications.rows[0]["kind"] == "info"
    asyncio.run(run())


def test_no_evidence_means_no_model_call_and_no_proposal(model):
    async def run():
        db = database(leads=[call_lead(days_ago=90)])
        assert await learning.run(db, deepcopy(workspace(db)), NOW) == "nothing_new"
        model.assert_not_awaited()
        assert not db.brain_proposals.rows and workspace(db)["brain"] == BRAIN
        db = database({"brain_status": "building"})
        assert await learning.run(db, deepcopy(workspace(db)), NOW) == "busy"
    asyncio.run(run())


def test_tick_touches_only_workspaces_whose_owner_set_a_schedule(model, monkeypatch):
    monkeypatch.delenv("BACKGROUND_WORKSPACE_IDS", raising=False)
    async def run():
        db = database()
        db.workspaces.rows.append({"_id": ObjectId(), "brain": deepcopy(BRAIN), "brain_status": "ready",
                                   "brain_learning": {"frequency": "weekly", "apply": "approve", "next_at": (NOW + timedelta(days=2)).isoformat()}})
        assert await learning.tick(db, NOW) == {"learned": 0, "switched": 0}       # no schedule, or not due yet
        model.assert_not_awaited()
        assert not db.brain_proposals.rows and not db.brain_versions.rows
        workspace(db)["brain_learning"] = {"frequency": "15d", "apply": "approve", "next_at": (NOW - timedelta(hours=1)).isoformat()}
        assert (await learning.tick(db, NOW))["learned"] == 1
        assert workspace(db)["brain_learning"]["next_at"] == (NOW + timedelta(days=15)).isoformat()
        assert db.brain_proposals.rows[0]["status"] == "pending" and workspace(db)["brain"] == BRAIN
        assert (await learning.tick(db, NOW))["learned"] == 0                         # not due again
    asyncio.run(run())


def test_settings_default_to_off_and_approve_first():
    assert learning.settings({}) == {"frequency": "off", "custom_days": 10, "apply": "approve", "next_at": None, "last_at": None, "last_summary": ""}
    assert learning.interval_days({"frequency": "custom", "custom_days": 10}) == 10


def test_retraining_keeps_the_owners_edits():
    async def run():
        db = database()
        trained = {"business_profile": {"company_name": "Studio", "pricing_summary": "From the website"}, "audience": {"icps": [{"name": "Founders"}]}}
        edited = {**trained, "business_profile": {"company_name": "Studio", "pricing_summary": "Owner price"}}
        await versions.record(db, WS, trained, "website")
        await versions.record(db, WS, edited, "edit")
        workspace(db)["brain"] = {**edited, "_source_url": "https://old.example"}
        fresh = {"business_profile": {"company_name": "Studio Ltd", "pricing_summary": "New website price"}, "audience": {"icps": [{"name": "New ICP"}]}, "_pages_crawled": ["a"]}
        merged = await learning.keep_owner_edits(db, WS, fresh)
        assert merged["business_profile"] == {"company_name": "Studio Ltd", "pricing_summary": "Owner price"}   # only the owner's field is kept
        assert merged["audience"] == fresh["audience"] and merged["_pages_crawled"] == ["a"] and merged["_trained_at"]
    asyncio.run(run())


# ---------------- version results ----------------
def scored_lead(day, qualified=False, status="new", calls=1):
    created = datetime(2026, 11, day, 12, tzinfo=timezone.utc).isoformat()
    return {"_id": ObjectId(), "created_at": created, "status": status, "phone": "+911234567890",
            "crm_call_logs": [{"_id": ObjectId(), "created_at": created} for _ in range(calls)],
            "qualification_call": {"engine_result": {"lead_status": "QUALIFIED"}} if qualified else {}}


def version(number, day, **extra):
    return {"_id": ObjectId(), "workspace_id": str(WS), "number": number, "brain": {"audience": {"icps": [{"name": "Founders", "objections": [f"v{number} objection"]}]}},
            "source": "edit", "created_at": datetime(2026, 11, day, tzinfo=timezone.utc), **extra}


def test_each_version_is_scored_on_the_leads_of_its_own_window():
    rows = [version(1, 1), version(2, 11)]
    leads = ([scored_lead(2, qualified=True, status="won") for _ in range(2)] + [scored_lead(3, status="proposal") for _ in range(2)]
             + [scored_lead(12, qualified=True) ] + [scored_lead(13, status="proposal") for _ in range(3)])
    figures = versions.score(rows, leads, datetime(2026, 11, 21, tzinfo=timezone.utc))
    first, second = figures[str(rows[0]["_id"])], figures[str(rows[1]["_id"])]
    assert (first["leads"], first["qualified_rate"], first["won_rate"], first["days"]) == (4, 50.0, 50.0, 10)
    assert (second["leads"], second["qualified_rate"], second["won_rate"]) == (4, 25.0, 0.0)
    assert first["calls"] == 4


def figures_for(rows, numbers):
    return {str(row["_id"]): {"calls": calls, "qualified_rate": qualified, "won_rate": won, "leads": calls} for row, (calls, qualified, won) in zip(rows, numbers)}


def test_best_version_needs_thirty_calls_and_a_worse_live_version_gets_a_suggestion():
    rows = [version(12, 1), version(13, 8), version(14, 20)]
    now = datetime(2026, 11, 28, tzinfo=timezone.utc)
    settings = versions.best_settings({})
    assert settings == {"trial_days": 15, "judge": "won", "mode": "suggest", "wait_until": None}
    few = figures_for(rows, [(29, 44.0, 36.0), (10, 50.0, 60.0), (40, 41.0, 33.0)])
    assert versions.best_version(rows, few, "won") is None and versions.suggestion(rows, few, settings, now) is None
    enough = figures_for(rows, [(35, 44.0, 36.0), (10, 50.0, 60.0), (40, 41.0, 33.0)])
    assert versions.best_version(rows, enough, "won")["number"] == 12
    idea = versions.suggestion(rows, enough, settings, now)
    assert (idea["best_number"], idea["current_number"], idea["days"], idea["wait_days"], idea["trial_over"]) == (12, 14, 8, 7, False)
    assert idea["best"] == {"qualified_rate": 44.0, "won_rate": 36.0}
    waiting = {**settings, "wait_until": (now + timedelta(days=3)).isoformat()}
    assert versions.suggestion(rows, enough, waiting, now) is None
    better = figures_for(rows, [(35, 44.0, 36.0), (10, 50.0, 60.0), (40, 41.0, 39.0)])
    assert versions.suggestion(rows, better, settings, now) is None


def test_restore_can_keep_the_newer_objections():
    old = {"audience": {"icps": [{"name": "Founders", "objections": ["Price"]}, {"name": "Clinics"}]}, "business_profile": {"pricing_summary": "Old"}}
    new = {"audience": {"icps": [{"name": "founders", "objections": ["Price", "Board sign-off"]}]}, "business_profile": {"pricing_summary": "New"}}
    merged = versions.with_objections(old, new)
    assert merged["audience"]["icps"][0]["objections"] == ["Price", "Board sign-off"]
    assert merged["business_profile"] == {"pricing_summary": "Old"} and old["audience"]["icps"][0]["objections"] == ["Price"]


def test_automatic_switch_happens_only_when_the_owner_picked_it(monkeypatch):
    async def run(mode):
        db = database({"brain_best": {"mode": mode, "trial_days": 7}} if mode else {})
        db.brain_versions.rows = [version(1, 1), version(2, 10)]
        workspace(db)["brain"] = deepcopy(db.brain_versions.rows[1]["brain"])
        rows = db.brain_versions.rows
        monkeypatch.setattr(versions, "results", AsyncMock(return_value=figures_for(rows, [(40, 50.0, 40.0), (40, 30.0, 20.0)])))
        switched = await versions.switch_tick(db, datetime(2026, 11, 25, tzinfo=timezone.utc))
        return db, switched
    for mode in (None, "suggest"):
        db, switched = asyncio.run(run(mode))
        assert switched == 0 and len(db.brain_versions.rows) == 2 and not db.notifications.rows
    db, switched = asyncio.run(run("auto"))
    assert switched == 1 and db.brain_versions.rows[-1]["source"] == "restore"
    assert workspace(db)["brain"]["audience"]["icps"][0]["objections"] == ["v1 objection", "v2 objection"]
    assert "went back to v1" in db.notifications.rows[0]["title"]


# ---------------- schedule the plan ----------------
PLAN = {"generated_at": "2026-12-02T08:00:00+00:00", "strategy_summary": "Grow", "months": [
    {"month_number": 1, "name": "December", "starts_on": "2026-12-01T00:00:00+00:00", "theme": "Fill the pipeline", "goal": "20 qualified leads",
     "initiatives": ["Call every stalled proposal", "Launch the referral offer"]},
    {"month_number": 2, "name": "January", "starts_on": "2027-01-01T00:00:00+00:00", "theme": "Convert", "goal": "Win 5 deals", "initiatives": []}]}


def test_schedule_the_plan_creates_each_task_once_and_needs_approval():
    async def run():
        db = database({"sales_strategy": deepcopy(PLAN)})
        now = datetime(2026, 12, 7, 9, tzinfo=timezone.utc)
        result = await sales.schedule_plan(db, deepcopy(workspace(db)), now)
        assert (result["created"], result["months"]) == (5, 2)
        titles = [task["title"] for task in db.tasks.rows]
        assert titles == ["Call every stalled proposal", "Launch the referral offer", "Review December results against the plan",
                          "Win 5 deals", "Review January results against the plan"]
        assert all(task["source"] == "sales_manager" and task["requires_approval"] and task["status"] == "pending" and "lead_id" not in task for task in db.tasks.rows)
        assert db.tasks.rows[0]["scheduled_time"] == now.isoformat() and db.tasks.rows[0]["risk_code"] == "plan_month_1"
        assert db.tasks.rows[2]["scheduled_time"] == "2026-12-31T00:00:00+00:00" and db.tasks.rows[3]["scheduled_time"] == "2027-01-01T00:00:00+00:00"
        assert workspace(db)["sales_strategy"]["scheduled_at"] == now.isoformat()
        again = await sales.schedule_plan(db, deepcopy(workspace(db)), now)
        assert again["created"] == 0 and len(db.tasks.rows) == 5
        with pytest.raises(HTTPException): await sales.schedule_plan(database(), {"_id": WS}, now)
    asyncio.run(run())


def test_plan_gets_calendar_months_and_never_invented_numbers():
    plan = {"strategy_summary": "Grow the pipeline", "months": [{"month_number": 1, "theme": "A", "goal": "B", "kpis": [], "initiatives": []},
                                                    {"month_number": 2, "theme": "C", "goal": "D", "kpis": [], "initiatives": []}]}
    facts = {"current_monthly_revenue": None, "average_deal": None}
    bare = sales.dress_plan(plan, {"monthly_revenue_target": 1200000}, facts, {}, datetime(2026, 12, 2, tzinfo=timezone.utc))
    assert [month["name"] for month in bare["months"]] == ["December", "January"]
    assert bare["months"][0]["target_revenue"] is None and bare["pipeline_needed"] == "" and bare["current_monthly_revenue"] is None
    assert bare["target_monthly_revenue"] == 1200000
    numbers = {"pipeline_needed": "~20 qualified leads/month", "conversion_target": "Proposal → won: 35%", "months": [{"month_number": 1, "target_revenue": 850000}, {"month_number": 2, "target_revenue": "bad"}]}
    full = sales.dress_plan(plan, {"monthly_revenue_target": 1200000}, {**facts, "current_monthly_revenue": 700000.0}, numbers, datetime(2026, 12, 25, tzinfo=timezone.utc))
    assert [month["name"] for month in full["months"]] == ["January", "February"]
    assert full["months"][0]["target_revenue"] == 850000 and full["months"][1]["target_revenue"] is None
    assert full["pipeline_needed"] == "~20 qualified leads/month" and full["current_monthly_revenue"] == 700000.0
    sales.SalesPlan.model_validate(full)


def test_a_required_question_can_be_skipped_and_comes_back_last(monkeypatch):
    async def run():
        ws = {"_id": WS, "name": "Studio", "brain": {"audience": {"icps": [{"name": "Funded startups"}, {"name": "Clinics"}]}}}
        db = SimpleNamespace(workspaces=AsyncMock())
        db.workspaces.update_one.return_value = SimpleNamespace(matched_count=1)
        monkeypatch.setattr(sales, "access", AsyncMock(return_value=(db, ws)))
        polish = AsyncMock()
        monkeypatch.setattr(sales, "polish_sales_answer", polish)
        result = await sales.answer_sales_conversation(str(WS), None, sales.SalesAnswer(field="offerings", revision=0, skip=True))
        polish.assert_not_awaited()
        assert "offerings" not in result["draft"] and result["deferred"] == ["offerings"]
        assert result["question"]["field"] == "ideal_customer"
        assert result["question"]["suggestions"] == ["Funded startups", "Clinics", "Both equally"]
        ws["sales_conversation"] = {"draft": {**{key: "x" for key, _, _ in sales.SALES_QUESTIONS if key != "offerings"}}, "messages": [], "revision": 1, "deferred": ["offerings"]}
        last = sales.conversation_state(ws)
        assert last["question"]["field"] == "offerings" and last["question"]["asked_before"] and not last["ready"]
    asyncio.run(run())
