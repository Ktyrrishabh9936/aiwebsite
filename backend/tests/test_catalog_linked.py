"""Catalogue cards show how many leads are linked to each item."""
import asyncio
from types import SimpleNamespace

import catalog


class Cursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, _):
        return self.rows


class Leads:
    def __init__(self, rows):
        self.rows, self.query = rows, None

    def find(self, query, projection=None):
        self.query = query
        return Cursor(self.rows)


def test_linked_leads_are_counted_per_item(monkeypatch):
    leads = Leads([{"opportunity": {"item_id": "a"}}, {"opportunity": {"item_id": "a"}}, {"opportunity": {"item_id": "b"}}, {"opportunity": {}}])
    db = SimpleNamespace(crm_leads=leads)

    async def context(request, ws_id):
        return db, {}

    monkeypatch.setattr(catalog, "module_context", context)
    result = asyncio.run(catalog.linked_leads("ws", None))
    assert result == {"counts": {"a": 2, "b": 1}}
    assert leads.query == {"workspace_id": "ws", "deleted_at": None, "opportunity.module": "agency"}
