"""Duplicate a workspace: a new campaign that starts with the setup of an existing one.

Copied: workspace settings, the business brain, sales strategy, CRM setup (stages, fields, templates,
organisation details, tags), qualification profiles, the AI crew's configuration and calling hours.
Never copied: leads, calls, payments, team access, lead sources, catalogue, voice agent or any credential.
The copy starts quiet: its daily AI run is off and new leads are not called until the owner turns that on.
"""
import os
from copy import deepcopy

from bson import ObjectId
from fastapi import APIRouter, Body, HTTPException, Request

from models import now_iso

router = APIRouter(tags=["workspaces"])

# Settings that live on the workspace record itself.
WORKSPACE_KEYS = ("website_url", "model_id", "ai_qualification_config", "modules", "currency", "brain", "roadmap",
                  "sales_profile", "sales_strategy", "strategy_summary", "sales_review_day", "quick_start",
                  "qualification_voice_provider", "allowed_blog_origins")
AI_OPS_SKIP = {"memory", "last_run_at", "last_run_id", "enabled"}        # run history stays with the original
CALLING_KEYS = ("initial_delay_seconds", "timezone", "calling_window", "retry_delay_minutes", "max_attempts", "max_attempts_set")
AGENT_SKIP = {"_id", "workspace_id", "created_at", "updated_at", "stats", "last_at", "last_run_at"}


def copy_name(name, taken):
    """'Northlight' -> 'Northlight copy', then 'Northlight copy 2' when that is taken."""
    base = f"{(name or 'Workspace').strip()[:100]} copy"
    candidate, number = base, 2
    while candidate.lower() in taken:
        candidate, number = f"{base} {number}", number + 1
    return candidate


def workspace_copy(source, user_id, name):
    """The new workspace record. Its brain is ready when the source had one; nothing is re-read from the website."""
    doc = {key: deepcopy(source[key]) for key in WORKSPACE_KEYS if key in source}
    ai_ops = {key: deepcopy(value) for key, value in (source.get("ai_ops") or {}).items() if key not in AI_OPS_SKIP}
    if ai_ops:
        doc["ai_ops"] = {**ai_ops, "enabled": False}
    doc.update({"_id": ObjectId(), "user_id": str(user_id), "name": name, "public_key": os.urandom(8).hex(),
                "brain_status": "ready" if source.get("brain") else "pending", "created_at": now_iso(),
                "duplicated_from": str(source["_id"])})
    return doc


async def workspace_limit_reached(db, user):
    """True when the owner's plan allows no further workspace. Arevei admins are not limited."""
    if user.get("role") == "admin":
        return False
    import plans
    account = await db.account_plans.find_one({"user_id": str(user["_id"])})
    limit = plans.limits_for(account).get("workspaces")
    if limit is None:
        return False
    usage, _ = await plans.account_usage(db, user["_id"])
    return usage["workspaces"] >= limit


async def duplicate_workspace(db, source, user, name=""):
    source_id = str(source["_id"])
    taken = {str(row.get("name", "")).lower() for row in await db.workspaces.find({"user_id": str(user["_id"])}, {"name": 1}).to_list(500)}
    doc = workspace_copy(source, user["_id"], name.strip()[:120] or copy_name(source.get("name"), taken))
    new_id = str(doc["_id"])

    # Qualification profiles get new ids; the default profile pointer follows its copy.
    profile_ids = {}
    profiles = await db.qualification_profiles.find({"workspace_id": source_id}).to_list(200)
    for profile in profiles:
        copy = {**deepcopy(profile), "_id": ObjectId(), "workspace_id": new_id, "created_at": now_iso(), "updated_at": now_iso()}
        profile_ids[str(profile["_id"])] = str(copy["_id"])
        await db.qualification_profiles.insert_one(copy)
    doc["qualification_profile_id"] = profile_ids.get(str(source.get("qualification_profile_id") or ""))
    await db.workspaces.insert_one(doc)

    settings = await db.crm_settings.find_one({"workspace_id": source_id})
    if settings:
        await db.crm_settings.insert_one({**{key: deepcopy(value) for key, value in settings.items() if key != "_id"},
                                          "workspace_id": new_id, "created_at": now_iso(), "updated_at": now_iso()})
    else:
        from crm import ensure_crm_settings
        await ensure_crm_settings(db, new_id)

    agents = await db.ai_agents.find({"workspace_id": source_id}).to_list(100)
    for agent in agents:
        copy = {key: deepcopy(value) for key, value in agent.items() if key not in AGENT_SKIP}
        if copy.get("profile_id") in profile_ids:
            copy["profile_id"] = profile_ids[copy["profile_id"]]
        await db.ai_agents.insert_one({**copy, "_id": ObjectId(), "workspace_id": new_id, "created_at": now_iso(), "updated_at": now_iso()})

    # Calling hours and pacing come across; the copy never calls new leads by itself until the owner says so.
    calling = await db.plivo_workflow_configs.find_one({"workspace_id": source_id})
    if calling:
        await db.plivo_workflow_configs.insert_one({**{key: deepcopy(calling[key]) for key in CALLING_KEYS if key in calling},
                                                    "_id": ObjectId(), "workspace_id": new_id, "call_mode": "manual",
                                                    "created_at": now_iso(), "updated_at": now_iso()})
    return doc, {"qualification_profiles": len(profiles), "agents": len(agents), "crm_settings": bool(settings), "calling_hours": bool(calling)}


@router.post("/workspaces/{ws_id}/duplicate")
async def duplicate(ws_id: str, request: Request, body: dict = Body(default={})):
    from auth import get_current_user
    db = request.app.state.db
    user = await get_current_user(request, db)
    source = await db.workspaces.find_one({"_id": ObjectId(ws_id)}) if ObjectId.is_valid(ws_id) else None
    if not source:
        raise HTTPException(404, "Workspace not found")
    if str(source.get("user_id")) != str(user["_id"]) and user.get("role") != "admin":
        raise HTTPException(403, "Only the workspace owner can duplicate it")
    if await workspace_limit_reached(db, user):
        raise HTTPException(402, "Your plan has no workspace left. Upgrade your plan to add another campaign.")
    doc, copied = await duplicate_workspace(db, source, user, str((body or {}).get("name") or ""))
    return {"id": str(doc["_id"]), "name": doc["name"], "copied": copied,
            "not_copied": ["leads", "calls", "payments", "team access", "lead sources", "catalogue", "voice agent"]}
