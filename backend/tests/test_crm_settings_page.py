"""Settings > CRM setup: one workspace maximum for call attempts, and lead tags renamed or deleted everywhere. Fake database only."""
import asyncio
from types import SimpleNamespace

from bson import ObjectId

import crm
import plivo_calls
import qualification_api
import qualification_service
from tests.fake_mongo import FakeDb

WS = str(ObjectId())


def request_for(db):
    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=db)), headers={})


def test_an_existing_workspace_keeps_following_its_profile_until_a_maximum_is_saved(monkeypatch):
    async def run():
        db = FakeDb()
        # Stored before the single maximum existed: no flag, the old default of 3.
        db.plivo_workflow_configs.docs = [{"_id": ObjectId(), "workspace_id": WS, "call_mode": "automatic", "max_attempts": 3}]
        profile_id = ObjectId()
        db.qualification_profiles.docs = [{"_id": profile_id, "workspace_id": WS, "is_default": True, "voice_provider": "plivo",
                                           "retry": {"max_attempts": 6, "retry_rules": []}}]
        workflow = await plivo_calls.ensure_calling_workflow_config(db, WS)
        assert workflow["max_attempts_set"] is False and workflow["max_attempts"] == 3
        profile, _ = await qualification_service.resolve_profile(db, WS, {}, {})
        assert profile.retry.max_attempts == 6                     # unchanged behaviour

        async def access(*_args, **_kwargs):
            return None
        monkeypatch.setattr(qualification_api, "require_workspace_access", access)
        await qualification_api.update_calling_settings(WS, request_for(db), qualification_api.CallingSettings(call_mode="automatic", max_attempts=5))
        stored = await db.plivo_workflow_configs.find_one({"workspace_id": WS})
        assert stored["max_attempts"] == 5 and stored["max_attempts_set"] is True
        profile, _ = await qualification_service.resolve_profile(db, WS, {}, {})
        assert profile.retry.max_attempts == 5                     # one value for every profile now

        # Saving other calling fields later keeps the owner's maximum.
        await qualification_api.update_calling_settings(WS, request_for(db), qualification_api.CallingSettings(call_mode="scheduled"))
        stored = await db.plivo_workflow_configs.find_one({"workspace_id": WS})
        assert stored["max_attempts"] == 5 and stored["max_attempts_set"] is True and stored["call_mode"] == "scheduled"
    asyncio.run(run())


def test_a_new_workspace_starts_with_five_attempts_of_its_own():
    async def run():
        db = FakeDb()
        workflow = await plivo_calls.ensure_calling_workflow_config(db, WS)
        assert workflow["max_attempts"] == 5 and workflow["max_attempts_set"] is True
        assert (await plivo_calls.ensure_calling_workflow_config(db, WS))["max_attempts_set"] is True
    asyncio.run(run())


def tag_db():
    db = FakeDb()
    library = [{"label": "VIP", "color": "violet"}, {"label": "Hot Lead", "color": "orange"}]
    db.crm_settings.docs = [{"_id": ObjectId(), "workspace_id": WS, "tag_library": library}]
    db.crm_leads.docs = [
        {"_id": ObjectId(), "workspace_id": WS, "tags": ["VIP", "Hot Lead"]},
        {"_id": ObjectId(), "workspace_id": WS, "tags": ["VIP"]},
        {"_id": ObjectId(), "workspace_id": WS, "tags": ["VIP"], "deleted_at": "2026-12-01"},
        {"_id": ObjectId(), "workspace_id": "other", "tags": ["VIP"]},
    ]
    return db


def test_tag_usage_counts_live_leads_of_this_workspace(monkeypatch):
    async def run():
        db = tag_db()

        async def settings(_db, _ws):
            return await db.crm_settings.find_one({"workspace_id": WS})
        monkeypatch.setattr(crm, "ensure_crm_settings", settings)
        data = await crm.tag_library_usage(WS, request_for(db))
        assert {tag["label"]: tag["leads"] for tag in data["tags"]} == {"VIP": 2, "Hot Lead": 1}
    asyncio.run(run())


def test_renaming_and_deleting_a_tag_changes_every_lead_in_the_workspace_only(monkeypatch):
    async def run():
        db = tag_db()

        async def settings(_db, _ws):
            return await db.crm_settings.find_one({"workspace_id": WS})
        monkeypatch.setattr(crm, "ensure_crm_settings", settings)
        out = await crm.rename_tag(WS, "vip", request_for(db), {"label": "Priority", "color": "rose"})
        assert out["tags"][0] == {"label": "Priority", "color": "rose"}
        tags = [doc["tags"] for doc in db.crm_leads.docs]
        assert tags[0] == ["Hot Lead", "Priority"] and tags[1] == ["Priority"] and tags[3] == ["VIP"]   # other workspace untouched

        try:
            await crm.rename_tag(WS, "Priority", request_for(db), {"label": "hot lead"})
            raise AssertionError("a duplicate name must be refused")
        except crm.HTTPException as error:
            assert error.status_code == 409

        out = await crm.delete_tag(WS, "Hot Lead", request_for(db))
        assert [tag["label"] for tag in out["tags"]] == ["Priority"] and out["leads_changed"] == 1
        assert db.crm_leads.docs[0]["tags"] == ["Priority"]
    asyncio.run(run())
