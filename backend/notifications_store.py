"""Workspace notifications (the bell): only the newest few are kept.

Every insert goes through `add_notification`, which deletes the older rows right
after writing, so the collection never grows past NOTIFICATION_LIMIT rows per
workspace. The list endpoints also prune, so workspaces that piled up rows
before this change shrink on their first read.
"""
from models import now_iso

NOTIFICATION_LIMIT = 10


async def prune_notifications(db, ws_id, keep=NOTIFICATION_LIMIT):
    """Delete all but the newest `keep` notifications of one workspace."""
    ws_id = str(ws_id)
    newest = await db.notifications.find({"workspace_id": ws_id}).sort("created_at", -1).to_list(keep)
    if len(newest) < keep:
        return 0
    result = await db.notifications.delete_many({"workspace_id": ws_id, "_id": {"$nin": [doc["_id"] for doc in newest]}})
    return getattr(result, "deleted_count", 0) or 0


async def add_notification(db, doc):
    """Insert one notification (a dict or a model with `to_mongo`), then prune its workspace."""
    if hasattr(doc, "to_mongo"):
        doc = doc.to_mongo()
    doc = dict(doc)
    doc["workspace_id"] = str(doc["workspace_id"])
    doc.setdefault("read", False)
    doc.setdefault("created_at", now_iso())
    result = await db.notifications.insert_one(doc)
    await prune_notifications(db, doc["workspace_id"])
    return result


async def latest_notifications(db, ws_id, limit=NOTIFICATION_LIMIT):
    """Prune, then return the newest `limit` rows, newest first."""
    await prune_notifications(db, ws_id)
    return await db.notifications.find({"workspace_id": str(ws_id)}).sort("created_at", -1).to_list(limit)
