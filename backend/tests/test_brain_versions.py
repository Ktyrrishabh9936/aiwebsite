import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock
from bson import ObjectId
import brain_versions as versions

WS = ObjectId()


class Cursor:
    def __init__(self, rows): self.rows = rows
    def sort(self, key, direction): self.rows = sorted(self.rows, key=lambda row: row[key], reverse=direction < 0); return self
    async def to_list(self, limit): return self.rows[:limit]


class Versions:
    def __init__(self): self.rows = []
    async def find_one(self, query, sort=None):
        rows = [row for row in self.rows if all(row.get(key) == value for key, value in query.items())]
        return max(rows, key=lambda row: row["number"]) if rows and sort else (rows[0] if rows else None)
    async def insert_one(self, doc): self.rows.append({"_id": ObjectId(), **doc})
    def find(self, query): return Cursor([row for row in self.rows if row["workspace_id"] == query["workspace_id"]])
    async def count_documents(self, query): return len(self.rows)


def database(): return SimpleNamespace(brain_versions=Versions(), workspaces=AsyncMock())


def test_first_change_keeps_the_earlier_brain_and_skips_unchanged_saves():
    async def run():
        db = database()
        old = {"business_profile": {"company_name": "Studio"}, "_pages_crawled": ["a"]}
        new = {"business_profile": {"company_name": "Studio", "industry": "Design"}, "_pages_crawled": ["a"], "sales_context": {"x": 1}}
        assert await versions.record(db, WS, new, "edit", "Sarah", previous=old) == 2
        assert [(row["number"], row["source"]) for row in db.brain_versions.rows] == [(1, "start"), (2, "edit")]
        assert db.brain_versions.rows[1]["brain"] == {"business_profile": {"company_name": "Studio", "industry": "Design"}}
        assert db.brain_versions.rows[1]["author"] == "Sarah"
        assert await versions.record(db, WS, {**new, "_pages_crawled": ["a", "b"]}, "website") == 2
        assert len(db.brain_versions.rows) == 2
    asyncio.run(run())


def test_a_failed_recording_never_breaks_the_save():
    async def run():
        assert await versions.record(SimpleNamespace(), WS, {"business_profile": {"company_name": "Studio"}}, "edit") is None
    asyncio.run(run())


def test_listing_and_restoring_a_version(monkeypatch):
    async def run():
        db = database()
        first = {"business_profile": {"pricing_summary": "Old price"}}
        second = {"business_profile": {"pricing_summary": "New price"}}
        await versions.record(db, WS, second, "edit", previous=first)
        ws = {"_id": WS, "brain_status": "ready", "brain": {**second, "_source_url": "https://example.com", "sales_context": {"kept": True}}}
        monkeypatch.setattr(versions, "access", AsyncMock(return_value=(db, ws)))
        listed = await versions.list_versions(str(WS), None)
        assert [row["number"] for row in listed["versions"]] == [2, 1]
        assert listed["versions"][0]["source_label"] == "Your edit" and listed["total"] == 2
        result = await versions.restore_version(str(WS), listed["versions"][1]["id"], None)
        assert result == {"ok": True, "number": 3, "restored": 1}
        saved = db.workspaces.update_one.call_args.args[1]["$set"]["brain"]
        assert saved == {"business_profile": {"pricing_summary": "Old price"}, "_source_url": "https://example.com", "sales_context": {"kept": True}}
        assert db.brain_versions.rows[-1]["source"] == "restore" and db.brain_versions.rows[-1]["note"] == "v1"
    asyncio.run(run())
