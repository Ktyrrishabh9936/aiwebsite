"""Shared CRM opportunity layer for optional vertical inventory modules."""
from bson import ObjectId
from fastapi import APIRouter, Body, HTTPException, Request
from pymongo import ReturnDocument

from crm import db_from, decorate_lead, ensure_crm_settings, lead_query, require_workspace_access
from models import now_iso
from workspace_modules import money_minor, require_module, workspace_currency, workspace_modules

router = APIRouter(prefix="/workspaces/{ws_id}/crm", tags=["CRM opportunities"])


def safe_money_minor(value):
    try:
        return money_minor(value)
    except HTTPException:
        return 0


async def offerings_for(db, ws_id, workspace):
    modules = workspace_modules(workspace)
    items = []
    if modules["real_estate"]:
        unit_property_ids = set(await db.property_units.distinct("property_id", {"workspace_id": ws_id}))
        async for row in db.properties.find({"workspace_id": ws_id, "status": {"$in": ["available", "reserved"]}}).sort("name", 1):
            # A property with generated inventory is sold through its individual units.
            if str(row["_id"]) in unit_property_ids or row.get("subtype") == "Apartment" and row.get("container_kind") == "project":
                continue
            items.append({"id": str(row["_id"]), "module": "real_estate", "kind": "property", "name": row.get("name", "Property"),
                          "description": row.get("location", ""), "price": row.get("price", "0"), "price_minor": safe_money_minor(row.get("price", "0")),
                          "available_quantity": 1})
        projects = {str(row["_id"]): row async for row in db.properties.find({"workspace_id": ws_id}, {"name": 1, "status": 1, "category": 1, "subtype": 1})}
        async for unit in db.property_units.find({"workspace_id": ws_id, "status": "available"}).sort([("tower", 1), ("unit_number", 1)]):
            project = projects.get(unit.get("property_id"))
            if not project or project.get("status") not in {"available", "reserved"}:
                continue
            unit_kind = "Block" if project.get("category") == "land" else "Flat" if project.get("subtype") == "Apartment" else "Unit"
            items.append({"id": str(unit["_id"]), "module": "real_estate", "kind": "unit",
                          "project_id": unit["property_id"], "project_name": project.get("name", "Apartment"),
                          "tower": unit["tower"], "unit_number": unit["unit_number"], "bhk": unit["bhk"],
                          "listing_type": unit.get("listing_type", "sale"),
                          "listing_version": unit.get("listing_version", 1),
                          "name": f"{project.get('name', 'Property')} / {unit['unit_number']} / {unit_kind}",
                          "price_minor": unit.get("asking_price_minor", 0), "available_quantity": 1})
    if modules["agency"] or not modules["real_estate"]:  # other businesses sell products and services too
        query = {"workspace_id": ws_id, "status": "active", "$or": [{"kind": "service"}, {"kind": "product", "stock_quantity": {"$gt": 0}}]}
        async for row in db.catalog_items.find(query).sort("name", 1):
            items.append({"id": str(row["_id"]), "module": "agency", "kind": row["kind"], "name": row["name"],
                          "description": row.get("description", ""), "price": row.get("price", "0"), "price_minor": int(row.get("price_minor") or 0),
                          "available_quantity": row.get("stock_quantity") if row["kind"] == "product" else None})
    return items


@router.get("/offerings")
async def list_offerings(ws_id: str, request: Request):
    _, workspace = await require_workspace_access(request, ws_id)
    items = await offerings_for(db_from(request), ws_id, workspace)
    return {"items": items, "currency": workspace_currency(workspace), "modules": workspace_modules(workspace)}


def business_summary(modules, properties, units, items, linked):
    """Home's business card: stock counts for each module that is on, from stored rows only."""
    out = {"modules": modules}
    if modules["real_estate"]:
        with_units = {unit.get("property_id") for unit in units}
        # A project sold unit by unit is counted by its units; a project without units counts as one listing.
        statuses = [unit.get("status") for unit in units] + [row.get("status") for row in properties if str(row["_id"]) not in with_units]
        out["real_estate"] = {"projects": len(properties), "listings": len([s for s in statuses if s != "inactive"]),
                              "available": statuses.count("available"), "reserved": statuses.count("reserved"),
                              "sold": statuses.count("sold") + statuses.count("rented"), "leads_linked": linked.get("real_estate", 0)}
    if modules["agency"] or not modules["real_estate"]:
        active = [row for row in items if row.get("status") == "active"]
        products = [row for row in active if row.get("kind") == "product"]
        out["agency"] = {"active": len(active), "services": len(active) - len(products), "products": len(products),
                         "out_of_stock": len([row for row in products if int(row.get("stock_quantity") or 0) <= 0]), "leads_linked": linked.get("agency", 0)}
    return out


@router.get("/business-summary")
async def get_business_summary(ws_id: str, request: Request):
    """Read-only counts for the Home card that follows the workspace's business type."""
    _, workspace = await require_workspace_access(request, ws_id)
    db = db_from(request)
    modules = workspace_modules(workspace)
    estate, agency = modules["real_estate"], modules["agency"] or not modules["real_estate"]
    properties = await db.properties.find({"workspace_id": ws_id}, {"status": 1}).to_list(5000) if estate else []
    units = await db.property_units.find({"workspace_id": ws_id}, {"status": 1, "property_id": 1}).to_list(50000) if estate else []
    items = await db.catalog_items.find({"workspace_id": ws_id}, {"status": 1, "kind": 1, "stock_quantity": 1}).to_list(5000) if agency else []
    linked = {}
    async for row in db.crm_leads.aggregate([{"$match": {"workspace_id": ws_id, "deleted_at": None, "customer_status": {"$ne": "customer"}, "opportunity.item_id": {"$nin": [None, ""]}}},
                                             {"$group": {"_id": "$opportunity.module", "count": {"$sum": 1}}}]):
        linked[row["_id"]] = row["count"]
    return business_summary(modules, properties, units, items, linked)


@router.patch("/leads/{lead_id}/opportunity")
async def set_opportunity(ws_id: str, lead_id: str, request: Request, body: dict = Body(...)):
    _, workspace = await require_workspace_access(request, ws_id)
    db = db_from(request)
    if not ObjectId.is_valid(lead_id):
        raise HTTPException(422, "Invalid lead")
    lead = await db.crm_leads.find_one({**lead_query(ws_id), "_id": ObjectId(lead_id)})
    if not lead:
        raise HTTPException(404, "Lead not found")
    if lead.get("customer_status") == "customer" or (lead.get("opportunity") or {}).get("sale_status") in {"sold", "rented"}:
        raise HTTPException(409, "Sold opportunities cannot be changed")
    item_id = str(body.get("item_id") or "")
    module = str(body.get("module") or "")
    if not item_id or not ObjectId.is_valid(item_id):
        raise HTTPException(400, "Select an inventory item, product, or service")
    if not (module == "agency" and not workspace_modules(workspace)["real_estate"]):
        require_module(workspace, module)
    offerings = await offerings_for(db, ws_id, workspace)
    item = next((row for row in offerings if row["id"] == item_id and row["module"] == module), None)
    if not item:
        raise HTTPException(409, "The selected item is no longer available")
    try:
        quantity = max(1, int(body.get("quantity") or 1))
    except (TypeError, ValueError):
        raise HTTPException(400, "Quantity must be a whole number") from None
    if item["kind"] in {"property", "unit"}:
        quantity = 1
    if item["available_quantity"] is not None and quantity > item["available_quantity"]:
        raise HTTPException(409, "Requested quantity exceeds available stock")
    unit_price_minor = item["price_minor"]
    if str(body.get("amount") or "").strip():
        unit_price_minor = money_minor(body["amount"])
    opportunity = {"module": module, "kind": item["kind"], "item_id": item_id, "name": item["name"],
                   "quantity": quantity, "unit_price_minor": unit_price_minor, "total_minor": unit_price_minor * quantity,
                   "currency": workspace_currency(workspace), "sale_status": "selected", "selected_at": now_iso()}
    if item["kind"] == "unit":
        opportunity.update({key: item[key] for key in ("project_id", "project_name", "tower", "unit_number", "bhk", "listing_type", "listing_version")})
    await db.crm_leads.update_one({"_id": lead["_id"], "workspace_id": ws_id}, {"$set": {"opportunity": opportunity, "updated_at": now_iso()}})
    return decorate_lead(await db.crm_leads.find_one({"_id": lead["_id"]}), await ensure_crm_settings(db, ws_id))


async def finalize_opportunity(db, ws_id, lead, workspace):
    opportunity = dict(lead.get("opportunity") or {})
    if not opportunity or opportunity.get("sale_status") in {"sold", "rented"}:
        return opportunity
    item_id = opportunity.get("item_id", "")
    if not ObjectId.is_valid(item_id):
        raise HTTPException(409, "The selected opportunity is invalid")
    module, kind = opportunity.get("module"), opportunity.get("kind")
    if not (module == "agency" and not workspace_modules(workspace)["real_estate"]):
        require_module(workspace, module)
    lead_id = str(lead["_id"])
    if module == "real_estate" and kind == "unit":
        unit_query = {"_id": ObjectId(item_id), "workspace_id": ws_id, "property_id": opportunity.get("project_id")}
        unit = await db.property_units.find_one(unit_query)
        version = opportunity.get("listing_version", 1)
        # Recover a completed atomic unit sale if the lead update was interrupted.
        previous = next((entry for entry in (unit or {}).get("transactions", [])
                         if entry.get("lead_id") == lead_id and entry.get("listing_version", 1) == version), None)
        if previous:
            opportunity.update(sale_status="rented" if previous["type"] == "rent" else "sold",
                               sold_value_minor=previous["value_minor"], sold_at=previous["at"])
            return opportunity
        project_id = opportunity.get("project_id", "")
        project = await db.properties.find_one({"_id": ObjectId(project_id), "workspace_id": ws_id}) if ObjectId.is_valid(project_id) else None
        if not project or project.get("status") not in {"available", "reserved"}:
            raise HTTPException(409, "This apartment project is not active")
        sale_status = "rented" if opportunity.get("listing_type") == "rent" else "sold"
        result = await db.property_units.find_one_and_update(
            {**unit_query, "status": "available", "listing_type": opportunity.get("listing_type", "sale"),
             "$or": [{"listing_version": version}] + ([{"listing_version": {"$exists": False}}] if version == 1 else [])},
            {"$set": {"status": sale_status, "sold_to_lead_id": lead_id, "sold_at": now_iso(),
                      "sold_value_minor": int(opportunity.get("total_minor") or 0), "updated_at": now_iso()},
             "$push": {"transactions": {"type": opportunity.get("listing_type", "sale"), "lead_id": lead_id,
                                        "listing_version": version, "currency": workspace_currency(workspace),
                                        "value_minor": int(opportunity.get("total_minor") or 0), "at": now_iso()}}},
            return_document=ReturnDocument.AFTER)
        if not result:
            raise HTTPException(409, "The selected flat is no longer available")
        opportunity.update({"sale_status": sale_status, "sold_value_minor": int(opportunity.get("total_minor") or 0)})
    elif module == "real_estate":
        project = await db.properties.find_one({"_id": ObjectId(item_id), "workspace_id": ws_id})
        if project and project.get("subtype") == "Apartment" and project.get("container_kind") == "project":
            raise HTTPException(409, "Select a numbered flat instead of the entire apartment project")
        result = await db.properties.find_one_and_update(
            {"_id": ObjectId(item_id), "workspace_id": ws_id, "status": {"$in": ["available", "reserved"]}},
            {"$set": {"status": "sold", "sold_to_lead_id": lead_id, "sold_at": now_iso(), "updated_at": now_iso()}},
            return_document=ReturnDocument.AFTER)
        if not result:
            raise HTTPException(409, "The selected property is no longer available")
    elif kind == "product":
        quantity = int(opportunity.get("quantity") or 1)
        result = await db.catalog_items.find_one_and_update(
            {"_id": ObjectId(item_id), "workspace_id": ws_id, "kind": "product", "status": "active", "stock_quantity": {"$gte": quantity}},
            {"$inc": {"stock_quantity": -quantity}, "$set": {"last_sold_to_lead_id": lead_id, "last_sold_at": now_iso(), "updated_at": now_iso()}},
            return_document=ReturnDocument.AFTER)
        if not result:
            raise HTTPException(409, "The selected product no longer has enough stock")
        if result.get("stock_quantity", 0) == 0:
            await db.catalog_items.update_one({"_id": result["_id"], "stock_quantity": 0}, {"$set": {"status": "sold_out"}})
    elif kind == "service":
        if not await db.catalog_items.find_one({"_id": ObjectId(item_id), "workspace_id": ws_id, "kind": "service", "status": "active"}):
            raise HTTPException(409, "The selected service is no longer active")
    else:
        raise HTTPException(409, "The selected opportunity type is invalid")
    opportunity.update({"sale_status": opportunity.get("sale_status") if opportunity.get("sale_status") in {"sold", "rented"} else "sold",
                        "sold_at": now_iso(), "currency": workspace_currency(workspace)})
    return opportunity
