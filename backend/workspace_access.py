"""Workspace membership, owner permissions, and safe member workspace discovery."""
from bson import ObjectId
from fastapi import HTTPException

MEMBER_ROLES = {"sales_agent", "channel_partner"}
WORKSPACE_LIST_FIELDS = {"name": 1, "user_id": 1, "website_url": 1, "created_at": 1}


async def resolve_access(db, user, workspace):
    if str(workspace.get("user_id")) == str(user["_id"]) or user.get("role") == "admin":
        return {"role": "owner", "user_id": str(user["_id"]), "workspace_id": str(workspace["_id"]), "active": True}
    membership = await db.workspace_memberships.find_one({"workspace_id": str(workspace["_id"]), "user_id": str(user["_id"]), "active": True})
    if not membership or membership.get("role") not in MEMBER_ROLES or not ObjectId.is_valid(membership.get("sales_person_id", "")):
        raise HTTPException(403, "Workspace access has been revoked or is unavailable")
    person = await db.crm_sales_people.find_one({"workspace_id": str(workspace["_id"]), "_id": ObjectId(membership["sales_person_id"]), "active": True, "role": membership["role"]})
    if not person or person.get("user_id") != str(user["_id"]):
        raise HTTPException(403, "Workspace membership is inactive")
    return membership


async def member_context(request, db, ws_id):
    import asyncio
    from auth import access_token_payload
    payload = access_token_payload(request)
    try:
        user_id = ObjectId(payload["sub"])
    except Exception:
        raise HTTPException(401, "Invalid token")
    if not ObjectId.is_valid(ws_id):
        if not await db.users.find_one({"_id": user_id}, {"_id": 1}):
            raise HTTPException(401, "User not found")
        raise HTTPException(404, "Workspace not found")
    # One round trip instead of two: the person and the workspace do not depend on each other.
    user, workspace = await asyncio.gather(db.users.find_one({"_id": user_id}), db.workspaces.find_one({"_id": ObjectId(ws_id)}))
    if not user:
        raise HTTPException(401, "User not found")
    if not workspace:
        raise HTTPException(404, "Workspace not found")
    access = await resolve_access(db, user, workspace)
    from activity_log import record as record_activity   # admin metrics: who used which workspace
    await record_activity(db, ws_id, user["_id"], "active", request)
    return user, workspace, access


async def accessible_workspaces(db, user):
    import asyncio
    # The list needs four small fields; a full workspace document carries the whole business brain.
    owned, memberships = await asyncio.gather(
        db.workspaces.find({"user_id": str(user["_id"])}, WORKSPACE_LIST_FIELDS).sort("created_at", -1).to_list(100),
        db.workspace_memberships.find({"user_id": str(user["_id"]), "active": True}).to_list(100))
    rows = [{"id": str(doc["_id"]), "name": doc.get("name", "Workspace"), "access_role": "owner"} for doc in owned]
    existing = {row["id"] for row in rows}
    shared = {}
    for member in memberships:
        ws_id = member.get("workspace_id", "")
        if ws_id in existing or not ObjectId.is_valid(ws_id):
            continue
        workspace = await db.workspaces.find_one({"_id": ObjectId(ws_id)}, WORKSPACE_LIST_FIELDS)
        if not workspace:
            continue
        try:
            access = await resolve_access(db, user, workspace)
        except HTTPException:
            continue
        rows.append({"id": ws_id, "name": workspace.get("name", "Workspace"), "access_role": access["role"]})
        existing.add(ws_id)
        shared[ws_id] = str(workspace.get("user_id", ""))
    try:
        await describe_workspaces(db, rows, owned, shared)
    except Exception:  # the card details are extra; the list itself must always load
        pass
    return rows


async def describe_workspaces(db, rows, owned, shared):
    """Card details for the Workspaces screen: lead count and lead sources for the owner, who shared it for a member."""
    by_id = {row["id"]: row for row in rows}
    owned_ids = [str(doc["_id"]) for doc in owned]
    for doc in owned:
        by_id[str(doc["_id"])].update({"website_url": doc.get("website_url", ""), "lead_count": 0, "lead_sources": []})
    if owned_ids:
        import asyncio

        async def rows_of(cursor):
            return [row async for row in cursor]
        # Three independent reads, sent together.
        groups, sheets, forms = await asyncio.gather(
            rows_of(db.crm_leads.aggregate([{"$match": {"workspace_id": {"$in": owned_ids}, "deleted_at": None, "is_test_lead": {"$ne": True}}},
                                            {"$group": {"_id": "$workspace_id", "count": {"$sum": 1}}}])),
            rows_of(db.google_sheet_connections.find({"workspace_id": {"$in": owned_ids}}, {"workspace_id": 1, "spreadsheet_id": 1})),
            rows_of(db.lead_forms.find({"workspace_id": {"$in": owned_ids}, "status": "active"}, {"workspace_id": 1})))
        for group in groups:
            if group["_id"] in by_id:
                by_id[group["_id"]]["lead_count"] = group["count"]
        for sheet in sheets:
            if sheet.get("spreadsheet_id") and sheet.get("workspace_id") in by_id:
                by_id[sheet["workspace_id"]]["lead_sources"].append("Google Sheet")
        for form in forms:
            sources = by_id.get(form.get("workspace_id"), {}).get("lead_sources")
            if sources is not None and "website" not in sources:
                sources.append("website")
    owner_ids = [ObjectId(value) for value in set(shared.values()) if ObjectId.is_valid(value)]
    names = {}
    if owner_ids:
        async for owner in db.users.find({"_id": {"$in": owner_ids}}, {"name": 1, "email": 1}):
            names[str(owner["_id"])] = owner.get("name") or owner.get("email") or ""
    for ws_id, owner_id in shared.items():
        by_id[ws_id]["shared_by"] = names.get(owner_id) or "the workspace owner"


async def workspace_shell(db, workspace, membership):
    """What a shared member may know about the workspace: who shared it, whose leads, and their own sales identity."""
    from crm import DEFAULT_ORGANIZATION, effective_organization
    from workspace_modules import workspace_currency, workspace_modules
    owner = await db.users.find_one({"_id": ObjectId(workspace["user_id"])}, {"name": 1, "email": 1}) if ObjectId.is_valid(str(workspace.get("user_id", ""))) else None
    person = await db.crm_sales_people.find_one({"workspace_id": str(workspace["_id"]), "_id": ObjectId(membership["sales_person_id"])}, {"name": 1}) if ObjectId.is_valid(membership.get("sales_person_id", "")) else None
    settings = await db.crm_settings.find_one({"workspace_id": str(workspace["_id"])}, {"organization": 1})
    company = effective_organization(settings, workspace).get("company_name")
    # The document default is a placeholder, not the owner's organization.
    organization = company if company and company != DEFAULT_ORGANIZATION["company_name"] else workspace.get("name", "Workspace")
    return {"id": str(workspace["_id"]), "name": workspace.get("name", "Workspace"), "access_role": membership["role"], "currency": workspace_currency(workspace),
            "modules": workspace_modules(workspace), "model_id": workspace.get("model_id"), "organization": organization,
            "shared_by": {"name": (owner or {}).get("name") or "Workspace owner", "email": (owner or {}).get("email", "")},
            "member_name": (person or {}).get("name", "")}


def permitted_leads(ws_id, membership):
    query = {"workspace_id": ws_id, "deleted_at": None}
    person_id = membership.get("sales_person_id")
    if membership["role"] == "sales_agent":
        query["sales_assignment.sales_agent_id"] = person_id
    elif membership["role"] == "channel_partner":
        query["$or"] = [{"sales_assignment.channel_partner_id": person_id}, {"sales_assignment.introduced_by_id": person_id}]
    elif membership["role"] != "owner":
        raise HTTPException(403, "Invalid workspace role")
    return query
