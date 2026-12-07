"""Business brain version history: every change is kept so the owner can compare and restore."""
import logging
from datetime import datetime, timezone
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from sales_leadership import access

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/workspaces/{ws_id}/brain/versions", tags=["Brain versions"])
SOURCES = {"start": "Starting point", "edit": "Your edit", "website": "Re-trained from website", "conversation": "Brain conversation",
           "manager": "AI Manager update", "restore": "Restored"}
KEEP = 50  # versions returned to the screen


def content(brain):
    """The knowledge the owner sees and edits; crawl details and working context are left out."""
    return {key: value for key, value in (brain or {}).items() if not key.startswith("_") and key != "sales_context"}


async def record(db, ws_id, brain, source, author="", previous=None, note=""):
    """Save the brain as a new version when it differs from the last one. Never blocks the save that called it."""
    try:
        ws_id, new = str(ws_id), content(brain)
        latest = await db.brain_versions.find_one({"workspace_id": ws_id}, sort=[("number", -1)])
        now = datetime.now(timezone.utc)
        number = (latest or {}).get("number", 0)
        if not latest and content(previous):
            number = 1
            await db.brain_versions.insert_one({"workspace_id": ws_id, "number": 1, "brain": content(previous), "source": "start",
                                                "author": "", "note": "", "created_at": now})
            if content(previous) == new: return 1
        elif latest and latest.get("brain") == new:
            return number
        elif not new:
            return number
        await db.brain_versions.insert_one({"workspace_id": ws_id, "number": number + 1, "brain": new, "source": source,
                                            "author": author or "", "note": note, "created_at": now})
        return number + 1
    except Exception:
        logger.exception("brain version was not recorded")
        return None


def out(doc):
    created = doc.get("created_at")
    if created and created.tzinfo is None: created = created.replace(tzinfo=timezone.utc)
    return {"id": str(doc["_id"]), "number": doc["number"], "source": doc.get("source", "edit"),
            "source_label": SOURCES.get(doc.get("source"), "Update"), "author": doc.get("author", ""), "note": doc.get("note", ""),
            "created_at": created.isoformat() if created else None, "brain": doc.get("brain") or {}}


@router.get("")
async def list_versions(ws_id: str, request: Request):
    db, ws = await access(request, ws_id)
    rows = await db.brain_versions.find({"workspace_id": str(ws["_id"])}).sort("number", -1).to_list(KEEP)
    total = await db.brain_versions.count_documents({"workspace_id": str(ws["_id"])})
    return {"versions": [out(row) for row in rows], "total": total, "current": content(ws.get("brain"))}


@router.post("/{version_id}/restore")
async def restore_version(ws_id: str, version_id: str, request: Request):
    db, ws = await access(request, ws_id)
    if ws.get("access_role") not in (None, "owner"): raise HTTPException(403, "Only the workspace owner can restore the brain")
    if ws.get("brain_status") == "building": raise HTTPException(409, "Website training is running. Wait for it to finish, then restore.")
    try: version = await db.brain_versions.find_one({"_id": ObjectId(version_id), "workspace_id": str(ws["_id"])})
    except Exception: version = None
    if not version: raise HTTPException(404, "Version not found")
    current = ws.get("brain") or {}
    brain = {**{key: value for key, value in current.items() if key.startswith("_") or key == "sales_context"}, **(version.get("brain") or {})}
    await db.workspaces.update_one({"_id": ws["_id"]}, {"$set": {"brain": brain, "brain_status": "ready"}})
    number = await record(db, ws["_id"], brain, "restore", previous=current, note=f"v{version['number']}")
    return {"ok": True, "number": number, "restored": version["number"]}
