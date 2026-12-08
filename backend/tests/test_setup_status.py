"""Setup status strip and AI credits. No database: plain facts in, items out."""
import asyncio
from datetime import datetime, timedelta, timezone

import plans
from setup_status import build_items, sheet_source_query
from tests.fake_mongo import matches

NOW = datetime(2026, 12, 7, 10, tzinfo=timezone.utc)
READY = {"now": NOW, "voice": {"active_type": "dedicated", "calling_enabled": True, "trial": {"status": "unavailable"}},
         "lead_source": True, "brain_status": "ready", "daily_run": True, "manager_line": True,
         "plan": {"plan": "growth", "grace": None, "exempt": False}, "credits": {"state": "ok"}}


def keys(**changes):
    return [row["key"] for row in build_items({**READY, **changes}, "ws1")]


def test_nothing_to_show_when_everything_is_set_up():
    assert build_items(READY, "ws1") == []


def test_missing_voice_agent_is_first_and_cannot_be_hidden():
    items = build_items({**READY, "voice": {"active_type": None, "trial": {"status": "available"}}, "lead_source": False, "daily_run": False, "manager_line": False, "manager_line_enabled": True}, "ws1")
    assert [row["key"] for row in items] == ["voice", "lead_source", "daily_run", "manager_line"]
    assert (items[0]["level"], items[0]["dismissible"], items[0]["href"]) == ("blocking", False, "/app/w/ws1/agents/voice")
    assert "free trial" in items[0]["how"]
    assert all(row["dismissible"] for row in items[1:])


def test_trial_and_plan_states_that_stop_calls():
    ended = {"active_type": "master", "calling_enabled": True, "trial": {"status": "expired", "ended_by": "calls", "calls_total": 5}}
    assert keys(voice=ended, plan={"plan": "free"}) == ["trial_ended"]
    assert "all 5 free AI calls are used" in build_items({**READY, "voice": ended, "plan": {"plan": "free"}}, "ws1")[0]["title"]
    # Own agent on the Free plan: calls are refused by the plan check, so say so.
    assert keys(plan={"plan": "free", "exempt": False}) == ["free_plan"]
    assert keys(plan={"plan": "free", "exempt": True}) == []          # Arevei's own workspaces are not plan-checked
    assert keys(voice={**READY["voice"], "calling_enabled": False}) == ["calling_paused"]
    running = {"active_type": "master", "calling_enabled": True, "trial": {"status": "active", "calls_left": 2}}
    assert keys(voice=running, plan={"plan": "free"}) == ["trial_low"]


def test_lead_limit_grace_then_block():
    during = {"plan": "growth", "exempt": False, "grace": {"active": True, "until": (NOW + timedelta(days=4, hours=1)).isoformat()}}
    items = build_items({**READY, "plan": during}, "ws1")
    assert (items[0]["key"], items[0]["level"]) == ("lead_limit_grace", "warning") and "4 more days" in items[0]["title"]
    after = {**during, "grace": {"active": False, "until": (NOW - timedelta(days=1)).isoformat()}}
    assert keys(plan=after) == ["lead_limit"]


def test_credit_meter_states_and_strip_copy():
    assert plans.credit_state(0, 1000)["state"] == "ok"
    assert plans.credit_state(1, 1000)["used"] == 1                       # a started credit counts
    low = plans.credit_state(800_000, 1000)
    assert (low["used"], low["left"], low["percent"], low["state"], low["enforced"]) == (800, 200, 80, "low", False)
    out = plans.credit_state(2_500_000, 1000)
    assert (out["used"], out["left"], out["percent"], out["state"]) == (2500, 0, 100, "out")
    assert plans.credit_state(0, 0)["state"] == "out"
    rows = build_items({**READY, "credits": out}, "ws1")
    assert (rows[0]["key"], rows[0]["level"]) == ("ai_credits_out", "warning") and "not charged yet" in rows[0]["how"]
    assert keys(credits=low) == ["ai_credits_low"]


class Events:
    def __init__(self, docs):
        self.docs, self.pipeline = docs, None

    def aggregate(self, pipeline):
        self.pipeline = pipeline
        match = pipeline[0]["$match"]
        total = sum(doc["total_tokens"] for doc in self.docs
                    if doc["workspace_id"] in match["workspace_id"]["$in"] and match["day"]["$gte"] <= doc["day"] <= match["day"]["$lte"])
        outer = self

        class Cursor:
            async def to_list(self, _):
                return [{"_id": None, "tokens": total}] if outer.docs else []
        return Cursor()


class Db:
    def __init__(self, docs):
        self.ai_usage_events = Events(docs)


def test_credits_count_this_month_for_the_owners_workspaces_only():
    db = Db([
        {"workspace_id": "a", "day": "2026-12-01", "total_tokens": 600_000},
        {"workspace_id": "b", "day": "2026-12-07", "total_tokens": 400_500},
        {"workspace_id": "a", "day": "2026-11-30", "total_tokens": 9_000_000},     # last month
        {"workspace_id": "other", "day": "2026-12-03", "total_tokens": 9_000_000},  # someone else's workspace
    ])
    growth = {"plan": "growth", "period_end": (NOW + timedelta(days=20)).isoformat()}
    state = asyncio.run(plans.ai_credits(db, growth, ["a", "b"], NOW))
    assert (state["used"], state["limit"], state["state"], state["resets_on"]) == (1001, plans.PLANS["growth"]["ai_credits"], "ok", "2027-01-01")
    free = asyncio.run(plans.ai_credits(db, None, ["a", "b"], NOW))
    assert (free["limit"], free["state"]) == (plans.PLANS["free"]["ai_credits"], "out")
    assert asyncio.run(plans.ai_tokens_used(db, [], NOW)) == 0


def test_plan_catalogue_carries_credits_and_automations_and_admin_can_change_credits():
    try:
        rows = {row["id"]: row for row in plans.catalogue("IN")["plans"]}
        assert [rows[key]["ai_credits"] for key in ("free", "growth", "growth_pro")] == [1000, 10000, 40000]
        assert [rows[key]["automations"] for key in ("free", "growth", "growth_pro")] == [1, 1, None]
        assert "trial calls" in rows["free"]["automation_note"]
        plans.apply_limits([{"plan": "growth", "team": 4, "leads": 650, "workspaces": 2, "ai_credits": 25000}, {"plan": "free", "team": 1, "ai_credits": None}])
        assert plans.PLANS["growth"]["ai_credits"] == 25000 and plans.PLANS["free"]["ai_credits"] == 1000
        # The older limit shape other code relies on is unchanged.
        assert plans.limits_for({"plan": "growth", "period_end": (NOW + timedelta(days=5)).isoformat()}, NOW) == {"leads": 650, "team": 4, "workspaces": 2}
    finally:
        plans.apply_limits([])
    assert plans.PLANS["growth"]["ai_credits"] == 10000


def test_manager_phone_line_is_offered_only_where_it_is_switched_on():
    # The line is a private test behind an Arevei flag: with the flag off nobody is nagged to link a phone.
    assert keys(manager_line=False) == []
    assert keys(manager_line=False, manager_line_enabled=False) == []
    assert keys(manager_line=False, manager_line_enabled=True) == ["manager_line"]
    assert keys(manager_line=True, manager_line_enabled=True) == []


def test_a_google_account_without_a_chosen_sheet_is_not_a_lead_source():
    query = sheet_source_query("ws1")
    assert matches({"workspace_id": "ws1", "spreadsheet_id": "sheet-1"}, query)
    assert not matches({"workspace_id": "ws1"}, query)                           # Google connected, no sheet chosen
    assert not matches({"workspace_id": "ws1", "spreadsheet_id": ""}, query)
    assert not matches({"workspace_id": "other", "spreadsheet_id": "sheet-1"}, query)
    text = build_items({**READY, "lead_source": False}, "ws1")[0]["how"]
    assert text == "Connect a Google Sheet (Meta lead ads or any sheet) or a website form."
