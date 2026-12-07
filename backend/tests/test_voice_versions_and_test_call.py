"""Agent versions, re-publish and the owner's test call. Everything here is faked: no database server,
no Sarvam, no telephony."""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from bson import ObjectId
from fastapi import HTTPException

import crm
import plivo_calls
import sarvam_agent_builder as builder
import sarvam_inbound
import voice_api

WS = "ws-1"


def _get(doc, path):
    for part in path.split("."):
        doc = doc.get(part) if isinstance(doc, dict) else None
    return doc


def _put(doc, path, value):
    *parents, last = path.split(".")
    for part in parents:
        doc = doc.setdefault(part, {})
    doc[last] = value


class Collection:
    def __init__(self):
        self.docs = []

    async def find_one(self, query):
        return next((doc for doc in self.docs if all(_get(doc, key) == value for key, value in query.items())), None)

    async def insert_one(self, doc):
        doc.setdefault("_id", ObjectId())
        self.docs.append(doc)

    async def update_one(self, query, change):
        doc = await self.find_one(query)
        if not doc:
            return
        for key, value in (change.get("$set") or {}).items():
            _put(doc, key, value)
        for key, value in (change.get("$inc") or {}).items():
            _put(doc, key, (_get(doc, key) or 0) + value)


class Db:
    def __init__(self):
        self._collections = {}

    def __getattr__(self, name):
        return self._collections.setdefault(name, Collection())


class FakeMcp:
    """Stands in for the Sarvam MCP session: remembers every command and keeps a list of versions."""
    calls = []
    versions = []
    reject_edit = False

    def __init__(self, *args):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def tool(self, name, arguments):
        FakeMcp.calls.append((name, arguments))
        if name == "configure_agent" and "prompt_edits" in arguments and FakeMcp.reject_edit:
            raise builder.SarvamBuilderError(422, "provider_validation", "old_text not found")
        if name == "agents" and arguments["operation"] == "commit":
            FakeMcp.versions.append({"app_version": len(FakeMcp.versions) + 1, "status": "committed",
                                     "app_version_description": arguments["params"]["app_version_description"], "created_at": "2026-12-07T10:00:00+00:00"})
        return {"versions": [*FakeMcp.versions, {"app_version": 99, "status": "draft"}]}


@pytest.fixture
def db(monkeypatch):
    FakeMcp.calls, FakeMcp.reject_edit = [], False
    FakeMcp.versions = [{"app_version": 1, "status": "committed", "created_at": "2026-12-01T10:00:00+00:00"},
                        {"app_version": 2, "status": "committed", "app_version_description": "Second", "created_at": "2026-12-03T10:00:00+00:00"}]
    synced = []

    async def connection(db, ws_id):
        return {"workspace_id": ws_id, "status": "connected"}

    async def sync(db, ws_id):
        synced.append(ws_id)

    monkeypatch.setattr(builder, "SarvamMcpClient", FakeMcp)
    monkeypatch.setattr(builder, "sarvam_connection", connection)
    monkeypatch.setattr(sarvam_inbound, "sync_after_agent_change", sync)
    database = Db()
    database.synced = synced
    asyncio.run(database.workspace_voice_provider_configs.insert_one(
        {"workspace_id": WS, "provider": "sarvam", "revision": 5, "config": {"app_id": "App-1", "app_version": 2, "payload_mode": "legacy"}}))
    return database


def saved(db):
    return db.workspace_voice_provider_configs.docs[0]


def body(**fields):
    return builder.AgentUpdateRequest(**fields)


def test_without_a_sign_in_only_the_version_in_use_is_listed(db):
    result = asyncio.run(builder.list_versions(db, WS))
    assert result == {"current": 2, "versions": [{"app_version": 2, "description": "", "created_at": None}], "needs_sign_in": True}
    assert FakeMcp.calls == []


def test_signed_in_lists_published_versions_newest_first_and_leaves_drafts_out(db):
    asyncio.run(db.sarvam_account_connections.insert_one({"workspace_id": WS, "status": "connected"}))
    result = asyncio.run(builder.list_versions(db, WS))
    assert result["current"] == 2 and result["needs_sign_in"] is False
    assert [row["app_version"] for row in result["versions"]] == [2, 1]
    assert result["versions"][0]["description"] == "Second"


def test_a_workspace_without_its_own_agent_is_refused(db):
    saved(db)["config"] = {}
    with pytest.raises(HTTPException) as error:
        asyncio.run(builder.list_versions(db, WS))
    assert error.value.status_code == 409


def test_use_version_points_calls_at_it_and_refuses_unknown_versions(db):
    result = asyncio.run(builder.use_version(db, WS, 1))
    assert result["current"] == 1
    assert saved(db)["config"]["app_version"] == 1 and saved(db)["revision"] == 6
    assert db.synced == [WS]  # inbound calls follow the version
    with pytest.raises(HTTPException) as error:
        asyncio.run(builder.use_version(db, WS, 99))  # 99 is only a draft
    assert error.value.status_code == 404
    assert saved(db)["config"]["app_version"] == 1


def test_republish_writes_the_changes_publishes_and_moves_calls_to_the_new_version(db):
    result = asyncio.run(builder.republish_agent(db, WS, body(offer="Villas in Pune", objective="Book a site visit", instructions="Never quote prices.",
                                                               initial_language="Hindi", supported_languages=["Hindi", "English"], voice_id="0A1B2C3D-1111-2222-3333-444455556666", intro_message="Namaste {{lead_name}}")))
    assert result["current"] == 3 and result["intro_skipped"] is False and [row["app_version"] for row in result["versions"]] == [3, 2, 1]
    assert saved(db)["config"]["app_version"] == 3
    config = next(args for name, args in FakeMcp.calls if name == "configure_agent" and "config" in args)
    assert config["agent_id"] == "App-1"
    assert config["config"]["language_config"] == {"initial_language_name": "Hindi", "supported_languages": ["Hindi", "English"]}
    assert config["config"]["intro_message_config"] == {"audio": "Namaste {{lead_name}}"}
    assert config["config"]["text_to_speech_config"]["internal_id"] == "0a1b2c3d-1111-2222-3333-444455556666"
    appended = next(args for name, args in FakeMcp.calls if "prompt_append" in args)
    assert all(text in appended["prompt_append"] for text in ("Villas in Pune", "Book a site visit", "Never quote prices."))
    order = [args.get("operation") or ("prompt" if "prompt_append" in args else "config") for _, args in FakeMcp.calls]
    assert order.index("config") < order.index("prompt") < order.index("commit")
    assert saved(db)["owner_section"] == appended["prompt_append"]

    # The next publish replaces the owner's block; it does not pile a second one on top.
    FakeMcp.calls = []
    again = asyncio.run(builder.republish_agent(db, WS, body(offer="Villas in Pune", objective="Book a site visit", instructions="Quote the starting price.")))
    assert again["current"] == 4
    edit = next(args for name, args in FakeMcp.calls if "prompt_edits" in args)
    assert edit["prompt_edits"][0]["old_text"] == appended["prompt_append"] and "Quote the starting price." in edit["prompt_edits"][0]["new_text"]
    assert not any("prompt_append" in args for _, args in FakeMcp.calls)


def test_republish_adds_the_block_again_when_sarvam_no_longer_has_the_old_one(db):
    asyncio.run(builder.republish_agent(db, WS, body(instructions="First.")))
    FakeMcp.calls, FakeMcp.reject_edit = [], True
    asyncio.run(builder.republish_agent(db, WS, body(instructions="Second.")))
    assert any("prompt_append" in args and "Second." in args["prompt_append"] for _, args in FakeMcp.calls)
    assert saved(db)["config"]["app_version"] == 4


def test_republish_with_nothing_new_changes_nothing(db):
    asyncio.run(builder.republish_agent(db, WS, body(instructions="Same.")))
    FakeMcp.calls = []
    with pytest.raises(HTTPException) as error:
        asyncio.run(builder.republish_agent(db, WS, body(instructions="Same.")))
    assert error.value.status_code == 422 and FakeMcp.calls == [] and saved(db)["config"]["app_version"] == 3


def test_republish_keeps_the_per_caller_opening_line_of_inbound_agents(db):
    saved(db)["config"]["opening_line_ready"] = True
    result = asyncio.run(builder.republish_agent(db, WS, body(intro_message="Hello there", instructions="Be brief.")))
    assert result["intro_skipped"] is True
    assert not any("intro_message_config" in (args.get("config") or {}) for _, args in FakeMcp.calls)


# --- the owner's test call -------------------------------------------------------------------------------

@pytest.fixture
def calling(monkeypatch):
    database, started = Db(), []
    user = {"_id": ObjectId(), "name": "Sarah Owner"}

    async def access(request, ws_id):
        return user, {"_id": ws_id}

    async def settings(db, ws_id):
        return {"states": [{"key": "new"}], "fields": []}

    async def start(db, ws_id, lead_id, request, **kwargs):
        started.append((ws_id, lead_id, kwargs))
        return {"status": "queued"}

    monkeypatch.setattr(voice_api, "require_workspace_access", access)
    monkeypatch.setattr(voice_api, "db_from", lambda request: database)
    monkeypatch.setattr(crm, "ensure_crm_settings", settings)
    monkeypatch.setattr(plivo_calls, "start_qualification_call", start)
    return database, started, user


def test_test_call_places_one_normal_call_to_the_owner_as_a_marked_test_lead(calling):
    db, started, user = calling
    result = asyncio.run(voice_api.place_test_call(WS, object(), voice_api.TestCallRequest(phone="+919876543210")))
    lead = db.crm_leads.docs[0]
    assert result == {"status": "queued", "reason": None, "lead_id": str(lead["_id"]), "phone": "+919876543210"}
    assert lead["is_test_lead"] is True and lead["test_call_for"] == str(user["_id"]) and lead["source"] == "test_call" and lead["workspace_id"] == WS
    assert started == [(WS, str(lead["_id"]), {})]  # the same call start as any lead, with no special options


def test_a_second_test_call_straight_away_is_refused_and_later_reuses_the_same_lead(calling):
    db, started, _ = calling
    asyncio.run(voice_api.place_test_call(WS, object(), voice_api.TestCallRequest(phone="+919876543210")))
    with pytest.raises(HTTPException) as error:
        asyncio.run(voice_api.place_test_call(WS, object(), voice_api.TestCallRequest(phone="+919876543210")))
    assert error.value.status_code == 429 and len(started) == 1
    db.crm_leads.docs[0]["test_call_at"] = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    asyncio.run(voice_api.place_test_call(WS, object(), voice_api.TestCallRequest(phone="+919811111111")))
    assert len(db.crm_leads.docs) == 1 and db.crm_leads.docs[0]["phone"] == "+919811111111" and len(started) == 2


def test_test_call_needs_a_full_international_number():
    with pytest.raises(ValueError):
        voice_api.TestCallRequest(phone="9876543210")
