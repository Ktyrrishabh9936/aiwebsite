"""Catalogue of products and services: Projects for agencies, Products & services for other businesses."""
from bson import ObjectId
from fastapi import APIRouter, Body, HTTPException, Query, Request

from crm import db_from, require_workspace_access
from models import now_iso
from workspace_modules import money_minor, minor_to_price, require_module, workspace_currency, workspace_modules

router = APIRouter(prefix="/workspaces/{ws_id}/catalog", tags=["agency catalog"])
KINDS = {"product", "service"}
STATUSES = {"active", "inactive", "sold_out"}
PERIODS = {"", "month", "quarter", "year", "hour", "day"}   # "" = one-time price


def output(doc):
    result = dict(doc)
    result["id"] = str(result.pop("_id"))
    return result


def clean_item(body, existing=None):
    existing, body = existing or {}, body or {}
    name = str(body.get("name", existing.get("name", ""))).strip()
    if not name:
        raise HTTPException(400, "Product or service name is required")
    kind = str(body.get("kind", existing.get("kind", "product"))).lower().strip()
    if kind not in KINDS:
        raise HTTPException(400, "Kind must be product or service")
    status = str(body.get("status", existing.get("status", "active"))).lower().strip()
    if status not in STATUSES or kind == "service" and status == "sold_out":
        raise HTTPException(400, "Invalid catalog status")
    price_minor = money_minor(body.get("price", existing.get("price", "0")))
    try:
        stock = max(0, int(body.get("stock_quantity", existing.get("stock_quantity", 0)) or 0))
    except (TypeError, ValueError):
        raise HTTPException(400, "Stock quantity must be a whole number") from None
    if kind == "service":
        stock = 0
    elif stock == 0 and status == "active":
        status = "sold_out"
    details = body.get("details", existing.get("details", {}))
    details = dict(details) if isinstance(details, dict) else {}
    # A price can be a range ("1.8L - 3L") and can repeat ("15K / month"); both live in details.
    period = str(details.get("price_period") or "").lower().strip()
    if period not in PERIODS:
        raise HTTPException(400, "Price period must be month, quarter, year, hour or day")
    details["price_period"] = period
    top = details.get("price_max")
    top_minor = money_minor(top) if str(top or "").strip() else 0
    if top_minor and top_minor < price_minor:
        raise HTTPException(400, "The upper price must be higher than the starting price")
    details["price_max"] = minor_to_price(top_minor) if top_minor > price_minor else ""
    details["price_max_minor"] = top_minor if top_minor > price_minor else 0
    return {"name": name, "kind": kind, "description": str(body.get("description", existing.get("description", ""))).strip(),
            "sku": str(body.get("sku", existing.get("sku", ""))).strip(), "price": minor_to_price(price_minor),
            "price_minor": price_minor, "stock_quantity": stock, "status": status,
            "details": details,
            "updated_at": now_iso()}


async def module_context(request, ws_id):
    _, workspace = await require_workspace_access(request, ws_id)
    if not catalog_enabled(workspace):
        raise HTTPException(403, "This workspace lists properties, not products and services")
    return db_from(request), workspace


def catalog_enabled(workspace):
    """Agencies list projects here; a business that is neither an agency nor real estate lists products and services."""
    modules = workspace_modules(workspace)
    return modules["agency"] or not modules["real_estate"]


@router.get("")
async def list_items(ws_id: str, request: Request, search: str = Query(""), kind: str = Query(""), status: str = Query("")):
    db, workspace = await module_context(request, ws_id)
    query = {"workspace_id": ws_id}
    if kind in KINDS:
        query["kind"] = kind
    if status in STATUSES:
        query["status"] = status
    if search.strip():
        query["$or"] = [{"name": {"$regex": search.strip(), "$options": "i"}}, {"sku": {"$regex": search.strip(), "$options": "i"}}]
    docs = await db.catalog_items.find(query).sort("created_at", -1).to_list(500)
    return {"items": [output(doc) for doc in docs], "currency": workspace_currency(workspace)}


@router.get("/linked")
async def linked_leads(ws_id: str, request: Request):
    """How many leads (not in Trash) have each catalogue item as their opportunity."""
    db, _ = await module_context(request, ws_id)
    rows = await db.crm_leads.find({"workspace_id": ws_id, "deleted_at": None, "opportunity.module": "agency"},
                                   {"opportunity.item_id": 1}).to_list(20000)
    counts = {}
    for row in rows:
        item_id = (row.get("opportunity") or {}).get("item_id")
        if item_id:
            counts[item_id] = counts.get(item_id, 0) + 1
    return {"counts": counts}


@router.get("/linked-properties")
async def linked_property_leads(ws_id: str, request: Request):
    """How many leads (not in Trash) are interested in each property project."""
    _, workspace = await require_workspace_access(request, ws_id)
    require_module(workspace, "real_estate")
    rows = await db_from(request).crm_leads.find({"workspace_id": ws_id, "deleted_at": None, "opportunity.project_id": {"$nin": [None, ""]}},
                                                 {"opportunity.project_id": 1}).to_list(20000)
    counts = {}
    for row in rows:
        project_id = (row.get("opportunity") or {}).get("project_id")
        if project_id:
            counts[project_id] = counts.get(project_id, 0) + 1
    return {"counts": counts}


@router.post("")
async def create_item(ws_id: str, request: Request, body: dict = Body(...)):
    db, _ = await module_context(request, ws_id)
    doc = {"_id": ObjectId(), "workspace_id": ws_id, **clean_item(body), "created_at": now_iso()}
    await db.catalog_items.insert_one(doc)
    return output(doc)


@router.patch("/{item_id}")
async def update_item(ws_id: str, item_id: str, request: Request, body: dict = Body(...)):
    db, _ = await module_context(request, ws_id)
    if not ObjectId.is_valid(item_id):
        raise HTTPException(422, "Invalid catalog item")
    query = {"_id": ObjectId(item_id), "workspace_id": ws_id}
    current = await db.catalog_items.find_one(query)
    if not current:
        raise HTTPException(404, "Catalog item not found")
    await db.catalog_items.update_one(query, {"$set": clean_item(body, current)})
    return output(await db.catalog_items.find_one(query))


@router.delete("/{item_id}")
async def delete_item(ws_id: str, item_id: str, request: Request):
    db, _ = await module_context(request, ws_id)
    if not ObjectId.is_valid(item_id):
        raise HTTPException(422, "Invalid catalog item")
    if await db.crm_leads.find_one({"workspace_id": ws_id, "opportunity.item_id": item_id}):
        raise HTTPException(409, "This item is linked to a CRM lead and cannot be deleted; mark it inactive instead")
    result = await db.catalog_items.delete_one({"_id": ObjectId(item_id), "workspace_id": ws_id})
    if not result.deleted_count:
        raise HTTPException(404, "Catalog item not found")
    return {"ok": True}
