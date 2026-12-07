"""Stage history, junk marking, list filters and bulk lead changes. In-memory fakes only: no database."""
import asyncio
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId
from fastapi import HTTPException

import crm
import customer_lifecycle
import google_sheets
import sales_team

WS = "workspace"
OWNER = ({"name": "Sarah", "email": "sarah@example.test"}, {"_id": "workspace"})


def get(doc, path):
    for part in path.split("."):
        doc = doc.get(part) if isinstance(doc, dict) else None
    return doc


def matches(doc, query):
    for key, want in query.items():
        if key == "$or":
            if not any(matches(doc, option) for option in want):
                return False
            continue
        have = get(doc, key)
        if isinstance(want, dict):
            if "$ne" in want and have == want["$ne"]:
                return False
            if "$exists" in want and (have is not None) != want["$exists"]:
                return False
            if "$in" in want and have not in want["$in"]:
                return False
            if "$nin" in want and have in want["$nin"]:
                return False
        elif have != want:
            return False
    return True


def put(doc, path, value):
    parts = path.split(".")
    for part in parts[:-1]:
        doc = doc.setdefault(part, {})
    doc[parts[-1]] = value


class Leads:
    def __init__(self, docs):
        self.docs = docs

    async def find_one(self, query):
        return next((deepcopy(doc) for doc in self.docs if matches(doc, query)), None)

    async def count_documents(self, query):
        return sum(matches(doc, query) for doc in self.docs)

    async def update_one(self, query, change):
        doc = next((doc for doc in self.docs if matches(doc, query)), None)
        if doc:
            for key, value in change.get("$set", {}).items():
                put(doc, key, value)
            for key in change.get("$unset", {}):
                parts = key.split(".")
                (get(doc, ".".join(parts[:-1])) if len(parts) > 1 else doc or {}).pop(parts[-1], None)
            for key, value in change.get("$push", {}).items():
                items = value["$each"] if isinstance(value, dict) and "$each" in value else [value]
                doc.setdefault(key, []).extend(items)
                if isinstance(value, dict) and "$slice" in value:
                    doc[key] = doc[key][value["$slice"]:]
        return SimpleNamespace(matched_count=int(bool(doc)))


def lead(**extra):
    return {"_id": ObjectId(), "workspace_id": WS, "status": "new", "deleted_at": None,
            "field_values": {"phone": "+14155550123", "full_name": "Priya"}, **extra}


@pytest.fixture
def db(monkeypatch):
    database = SimpleNamespace(crm_leads=Leads([]), ai_ops_actions=SimpleNamespace(update_many=AsyncMock()))
    settings = {"states": deepcopy(crm.DEFAULT_STATES), "fields": deepcopy(crm.DEFAULT_FIELDS)}
    monkeypatch.setattr(crm, "db_from", lambda request: database)
    monkeypatch.setattr(sales_team, "db_from", lambda request: database)
    monkeypatch.setattr(crm, "ensure_crm_settings", AsyncMock(return_value=settings))
    monkeypatch.setattr(sales_team, "ensure_crm_settings", AsyncMock(return_value=settings))
    monkeypatch.setattr(google_sheets, "sync_lead_status", AsyncMock())
    return database


def test_stage_change_is_recorded_with_who_and_when(db):
    doc = lead()
    db.crm_leads.docs.append(doc)

    async def run():
        first = await crm.update_lead(WS, str(doc["_id"]), None, {"status": "meeting"}, OWNER)
        assert [(row["from"], row["to"], row["by"], row["source"]) for row in first["stage_history"]] == [("new", "meeting", "Sarah", "manual")]
        assert first["stage_history"][0]["at"]
        # Saving details without moving the stage adds nothing.
        same = await crm.update_lead(WS, str(doc["_id"]), None, {"field_values": {"full_name": "Priya S"}}, OWNER)
        assert len(same["stage_history"]) == 1
        # A caller with no access tuple (internal call) still records the move, with no name.
        third = await crm.update_lead(WS, str(doc["_id"]), None, {"status": "proposal"})
        assert [(row["to"], row["by"]) for row in third["stage_history"]] == [("meeting", "Sarah"), ("proposal", "")]
    asyncio.run(run())


def test_stage_history_keeps_the_last_hundred():
    update = crm.push_stage_change({"from": "new", "to": "meeting"})
    assert update["$push"]["stage_history"]["$slice"] == -100
    assert crm.push_stage_change(None) == {}
    assert crm.stage_change({"status": "meeting"}, "meeting") is None


def test_junk_mark_blocks_ai_work_moves_to_lost_and_can_be_cleared(db):
    doc = lead(qualification_call={"status": "scheduled", "scheduled_for": "2026-12-08T10:00:00+00:00"})
    db.crm_leads.docs.append(doc)

    async def run():
        import plivo_calls
        marked = await crm.set_lead_junk(WS, str(doc["_id"]), None, {"is_junk": True, "reason": "Wrong number"}, OWNER)
        assert plivo_calls.is_junk_lead(marked)
        assert marked["status"] == "lost"
        assert marked["qualification_call"]["status"] == "blocked"
        assert "scheduled_for" not in marked["qualification_call"]
        assert marked["stage_history"][-1]["source"] == "junk"
        assert "Wrong number" in marked["lead_notes"][-1]["body"]
        db.ai_ops_actions.update_many.assert_awaited_once()
        cleared = await crm.set_lead_junk(WS, str(doc["_id"]), None, {"is_junk": False}, OWNER)
        assert not plivo_calls.is_junk_lead(cleared)
        for invalid in ["true", 1, None]:
            with pytest.raises(HTTPException) as error:
                await crm.set_lead_junk(WS, str(doc["_id"]), None, {"is_junk": invalid}, OWNER)
            assert error.value.status_code == 422
        with pytest.raises(HTTPException) as missing:
            await crm.set_lead_junk(WS, str(ObjectId()), None, {"is_junk": True}, OWNER)
        assert missing.value.status_code == 404
    asyncio.run(run())


def test_list_filters_build_the_expected_query():
    base = crm.lead_query(WS)
    assert crm.apply_lead_filters(base) == base
    query = crm.apply_lead_filters(base, tags="Hot, Funded startup", acquisition_channel="marketing", source="Meta", junk="only", test_leads="hide")
    assert query["sales_assignment.acquisition_channel"] == "marketing"
    assert query["qualification_call.qualification_category"] == "junk"
    assert query["is_test_lead"] == {"$ne": True}
    tag_rules = [rule["tags"]["$regex"] for rule in query["$and"] if "tags" in rule]
    assert tag_rules == ["^Hot$", "^Funded\\ startup$"]
    source_rule = next(rule for rule in query["$and"] if "$or" in rule)
    assert {"source": {"$regex": "Meta", "$options": "i"}} in source_rule["$or"]
    assert {"utm.utm_source": {"$regex": "Meta", "$options": "i"}} in source_rule["$or"]
    hidden = crm.apply_lead_filters(base, junk="hide", test_leads="only", acquisition_channel="direct")
    assert hidden["qualification_call.qualification_category"] == {"$ne": "junk"}
    assert hidden["is_test_lead"] is True
    assert {"sales_assignment.acquisition_channel": {"$in": ["direct", None, ""]}} in hidden["$and"]
    # The campaign box still matches campaign names only; source is its own filter.
    campaign = crm.apply_lead_filters(base, campaign="Spring")
    assert all("source" not in option for option in campaign["$and"][0]["$or"])


def test_bulk_stage_archive_and_assign_use_the_single_lead_rules(db, monkeypatch):
    first, second, customer = lead(), lead(), lead(status="won", customer_status="customer")
    db.crm_leads.docs.extend([first, second, customer])
    ids = [str(first["_id"]), str(second["_id"])]
    monkeypatch.setattr(sales_team, "attribution", AsyncMock(return_value={"sales_agent_id": "agent-1", "sales_agent_name": "Ravi"}))

    async def run():
        moved = await crm.bulk_update_leads(WS, None, {"action": "stage", "lead_ids": ids, "status": "meeting"}, OWNER)
        assert moved == {"updated": 2, "updated_ids": ids, "failed": []}
        assert [doc["status"] for doc in (first, second)] == ["meeting", "meeting"]
        assert first["stage_history"][-1]["source"] == "bulk" and first["stage_history"][-1]["by"] == "Sarah"
        # Sales credit stays locked for a converted customer: that lead is reported, the other is assigned.
        assigned = await crm.bulk_update_leads(WS, None, {"action": "assign", "lead_ids": [ids[0], str(customer["_id"])], "sales_assignment": {"sales_agent_id": "agent-1"}}, OWNER)
        assert assigned["updated_ids"] == [ids[0]]
        assert assigned["failed"] == [{"id": str(customer["_id"]), "detail": "Sales credit is locked after conversion"}]
        assert first["sales_assignment"]["sales_agent_name"] == "Ravi"
        archived = await crm.bulk_update_leads(WS, None, {"action": "archive", "lead_ids": ids + [str(ObjectId())]}, OWNER)
        assert archived["updated"] == 2 and archived["failed"][0]["detail"] == "Lead not found"
        assert first["deleted_at"] and second["delete_after"]
    asyncio.run(run())


def test_bulk_rejects_bad_requests_before_touching_any_lead(db):
    doc = lead()
    db.crm_leads.docs.append(doc)

    async def run():
        for body, code in [({"action": "delete", "lead_ids": [str(doc["_id"])]}, 422), ({"action": "stage", "lead_ids": [], "status": "meeting"}, 422),
                           ({"action": "stage", "lead_ids": ["not-an-id"], "status": "meeting"}, 422), ({"action": "stage", "lead_ids": [str(doc["_id"])], "status": "nope"}, 400),
                           ({"action": "assign", "lead_ids": [str(doc["_id"])]}, 422), ({"action": "archive", "lead_ids": [str(ObjectId()) for _ in range(crm.BULK_LIMIT + 1)]}, 422)]:
            with pytest.raises(HTTPException) as error:
                await crm.bulk_update_leads(WS, None, body, OWNER)
            assert error.value.status_code == code, body
        assert doc["status"] == "new" and "stage_history" not in doc
    asyncio.run(run())


def test_customer_rows_carry_bought_products_and_company():
    root = {"_id": ObjectId(), "status": "won", "customer_status": "customer", "field_values": {"full_name": "Priya", "company": "Lumen Labs"},
            "opportunity": {"name": "Website redesign"}}
    repeat = {"_id": ObjectId(), "status": "new", "customer_id": str(root["_id"]), "repeat_request": "Wants monthly care", "opportunity_kind": "upsell",
              "opportunity": {"name": "Monthly care"}}
    summary = customer_lifecycle.customer_summary(root, [root, repeat], "INR")
    assert summary["company"] == "Lumen Labs"
    assert [deal["product"] for deal in summary["deals"]] == ["Website redesign", "Monthly care"]
    assert summary["open_opportunities"] == 1
