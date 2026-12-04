"""SalesMars plans: catalogue, region pricing, coupons, checkout, invoices and usage against plan limits.

A plan belongs to the account owner (``account_plans``, one record per user) and covers all the
workspaces they own. The free trial lives with the voice agent (``managed_voice``): 5 calls or
14 days on Arevei's agent, per workspace.

Calling rules (``require_calls_allowed``, checked before every outbound AI call):
- Free plan: no AI calls, except trial calls on Arevei's agent.
- Paid plan over its monthly lead limit: a 15-day grace period, after which leads that arrive
  later are not called until the owner adds leads or upgrades. Leads are always accepted.

Payments use Razorpay orders when ``RAZORPAY_KEY_ID`` / ``RAZORPAY_KEY_SECRET`` are set. Without
them checkout answers 409 ``payments_unavailable`` and the app sends an upgrade request to Arevei.
"""
import calendar
import hashlib
import hmac
import html
import logging
import os
import re
import time
from copy import deepcopy
from datetime import datetime, timedelta, timezone

import httpx
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from auth import get_current_user
from mailer import _base_email, admin_notify_email, send_email_background

logger = logging.getLogger("plans")
router = APIRouter(prefix="/plans", tags=["Plans"])

GRACE_DAYS = 15
REQUEST_EMAIL = os.environ.get("ONBOARDING_ASSIST_EMAIL", "admin@arevei.com")

# India prices in rupees. Other regions carry their own plan prices; add-ons scale with the Growth price.
PLANS = {
    "free": {"name": "Free", "price": 0, "team": 1, "leads": None, "workspaces": 1},
    "growth": {"name": "Growth", "price": 5000, "team": 3, "leads": 500, "workspaces": 1},
    "growth_pro": {"name": "Growth Pro", "price": 15000, "team": 7, "leads": 900, "workspaces": None},
}
PAID = ("growth", "growth_pro")
ADDONS = {
    "leads_100": {"plan": "growth", "label": "+100 leads", "price": 300, "leads": 100},
    "leads_200": {"plan": "growth", "label": "+200 leads", "price": 450, "leads": 200},
    "member_1": {"plan": "growth", "label": "+1 team member", "price": 500, "team": 1},
    "member_3": {"plan": "growth", "label": "+3 team members", "price": 1100, "team": 3},
    "member_2": {"plan": "growth_pro", "label": "+2 team members", "price": 1300, "team": 2},
    "member_5": {"plan": "growth_pro", "label": "+5 team members", "price": 1700, "team": 5},
}
# Built-in regions. Arevei admin can change any of them, or add regions (a currency and the countries
# billed in it), from Admin > Region pricing; saved rows live in ``plan_regions`` and win over these.
# The non-India prices are the starting figures from the pricing design and are meant to be reviewed.
DEFAULT_REGIONS = {
    "IN": {"name": "India", "currency": "INR", "symbol": "₹", "zone": "IST", "growth": 5000, "growth_pro": 15000, "tax_rate": 18, "tax_name": "GST", "multiplier": 1, "countries": ["IN"], "setup": "₹78K / ₹45K / ₹25K"},
    "US": {"name": "United States", "currency": "USD", "symbol": "$", "zone": "", "growth": 169, "growth_pro": 499, "tax_rate": 0, "tax_name": "", "multiplier": 3, "countries": ["US"]},
    "GB": {"name": "United Kingdom", "currency": "GBP", "symbol": "£", "zone": "", "growth": 135, "growth_pro": 399, "tax_rate": 0, "tax_name": "", "multiplier": 3, "countries": ["GB"]},
    "AE": {"name": "UAE", "currency": "AED", "symbol": "AED ", "zone": "", "growth": 620, "growth_pro": 1850, "tax_rate": 0, "tax_name": "", "multiplier": 3, "countries": ["AE"]},
    "ROW": {"name": "Rest of world", "currency": "USD", "symbol": "$", "zone": "", "growth": 169, "growth_pro": 499, "tax_rate": 0, "tax_name": "", "multiplier": 3, "countries": []},
}
REGIONS = deepcopy(DEFAULT_REGIONS)   # the regions in force; refreshed from the database
COUNTRY_REGION = {}                   # ISO country code -> region code
_regions_loaded = [0.0]
# Payment providers take amounts in the currency's smallest unit, which is not always 1/100.
ZERO_DECIMAL = {"JPY", "KRW", "VND", "CLP", "PYG", "UGX", "RWF", "XAF", "XOF", "XPF", "KMF", "GNF", "DJF", "VUV", "BIF", "MGA"}
THREE_DECIMAL = {"KWD", "BHD", "OMR", "JOD", "TND"}


def minor_units(amount, currency):
    scale = 1 if currency in ZERO_DECIMAL else 1000 if currency in THREE_DECIMAL else 100
    return int(round(amount * scale))


def apply_regions(rows):
    """Put saved regions on top of the built-in ones. India and Rest of world always exist."""
    merged = deepcopy(DEFAULT_REGIONS)
    for row in rows:
        code = row.get("code")
        if code:
            merged[code] = {**merged.get(code, {"zone": ""}), **{key: value for key, value in row.items() if key != "code"}}
    REGIONS.clear()
    REGIONS.update({code: region for code, region in merged.items() if region.get("active", True) or code in ("IN", "ROW")})
    COUNTRY_REGION.clear()
    for code, region in REGIONS.items():
        for country in region.get("countries") or []:
            COUNTRY_REGION[country] = code


apply_regions([])


async def refresh_regions(db, force=False):
    if force or time.monotonic() - _regions_loaded[0] > 30:
        apply_regions(await db.plan_regions.find({}, {"_id": 0}).to_list(300))
        _regions_loaded[0] = time.monotonic()


COUNTRY_HEADERS = ("cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-country-code")
INDIA_ZONES = {"Asia/Kolkata", "Asia/Calcutta"}


def utcnow():
    return datetime.now(timezone.utc)


def _db(request):
    return request.app.state.db


# ---------------------------------------------------------------- region and prices
def ip_region(request):
    """Region of the visitor's IP country when the edge reports one, else None."""
    for header in COUNTRY_HEADERS:
        code = (request.headers.get(header) or "").strip().upper()
        if re.fullmatch(r"[A-Z]{2}", code) and code != "XX":
            return COUNTRY_REGION.get(code, "ROW")
    return None


def ip_country(request):
    """Two-letter country of the visitor's IP when the edge reports one, else an empty string."""
    for header in COUNTRY_HEADERS:
        code = (request.headers.get(header) or "").strip().upper()
        if re.fullmatch(r"[A-Z]{2}", code) and code != "XX":
            return code
    return ""


def country_region(country):
    code = str(country or "").strip().upper()
    if not re.fullmatch(r"[A-Z]{2}", code):
        return None
    return COUNTRY_REGION.get(code, "ROW")


def region_for(request, user=None, billing_country=None):
    """Prices follow the visitor's IP country; the billing country given at checkout confirms it.

    India pricing needs both to agree: a billing country outside India, or an IP outside India,
    gets that country's prices, so neither a VPN nor a typed country unlocks India pricing alone.
    """
    seen = ip_region(request)
    billed = country_region(billing_country)
    if billed and billed != "IN":
        return billed
    if seen:
        return seen
    if billed:
        return billed
    zone = ((user or {}).get("onboarding") or {}).get("timezone") or ""
    return "IN" if not zone or zone in INDIA_ZONES else "ROW"


def plan_price(plan, region):
    return REGIONS[region].get(plan, 0)


def addon_price(addon_id, region):
    """Add-ons follow the region's multiplier, taken from its Growth price."""
    base = ADDONS[addon_id]["price"]
    if region == "IN":
        return base
    return max(1, round(base * REGIONS[region]["growth"] / REGIONS["IN"]["growth"]))


def with_tax(amount, region):
    tax = round(amount * REGIONS[region]["tax_rate"] / 100, 2)
    return tax, round(amount + tax, 2)


def catalogue(region):
    info = REGIONS[region]
    return {
        "region": {"code": region, **{key: info[key] for key in ("name", "currency", "symbol", "zone", "tax_rate", "tax_name")}},
        "plans": [{"id": key, "name": PLANS[key]["name"], "price": plan_price(key, region), "team": PLANS[key]["team"],
                   "leads": PLANS[key]["leads"], "workspaces": PLANS[key]["workspaces"]} for key in PLANS],
        "addons": [{"id": key, "plan": value["plan"], "label": value["label"], "price": addon_price(key, region)}
                   for key, value in ADDONS.items()],
        # Growth Pro can add any number of leads (up to 5,000 a month) at a per-lead price.
        "extra_lead_price": 2 if region == "IN" else round(2 * info["growth"] / REGIONS["IN"]["growth"], 2),
    }


# ---------------------------------------------------------------- account plan
def add_month(moment):
    year, month = (moment.year + 1, 1) if moment.month == 12 else (moment.year, moment.month + 1)
    return moment.replace(year=year, month=month, day=min(moment.day, calendar.monthrange(year, month)[1]))


def effective_plan(doc, now=None):
    """The plan that applies now: a paid plan only while its period runs, otherwise Free."""
    now = now or utcnow()
    if doc and doc.get("plan") in PAID and doc.get("period_end") and datetime.fromisoformat(doc["period_end"]) > now:
        return doc["plan"]
    return "free"


def limits_for(doc, now=None):
    plan = effective_plan(doc, now)
    base = PLANS[plan]
    leads, team = base["leads"], base["team"]
    for addon_id in ((doc or {}).get("addons") or []) if plan != "free" else []:
        addon = ADDONS.get(addon_id) or {}
        if leads is not None:
            leads += addon.get("leads", 0)
        team += addon.get("team", 0)
    return {"leads": leads, "team": team, "workspaces": base["workspaces"]}


async def account_usage(db, user_id, now=None):
    now = now or utcnow()
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()
    workspace_ids = [str(row["_id"]) async for row in db.workspaces.find({"user_id": {"$in": [str(user_id), user_id]}}, {"_id": 1})]
    if not workspace_ids:
        return {"leads": 0, "team": 1, "workspaces": 0}, workspace_ids
    leads = await db.crm_leads.count_documents({"workspace_id": {"$in": workspace_ids}, "created_at": {"$gte": month_start}})
    members = await db.workspace_memberships.distinct("user_id", {"workspace_id": {"$in": workspace_ids}, "active": True})
    return {"leads": leads, "team": 1 + len([m for m in members if str(m) != str(user_id)]), "workspaces": len(workspace_ids)}, workspace_ids


async def grace_state(db, user_id, doc, usage, limits, now=None):
    """Start the 15-day grace period the first time this month's leads reach the limit."""
    now = now or utcnow()
    month = now.strftime("%Y-%m")
    grace = (doc or {}).get("grace") or {}
    over = limits["leads"] is not None and usage["leads"] >= limits["leads"]
    if not over:
        return None
    if grace.get("month") != month:
        grace = {"month": month, "started_at": now.isoformat(), "until": (now + timedelta(days=GRACE_DAYS)).isoformat()}
        await db.account_plans.update_one({"user_id": str(user_id)}, {"$set": {"grace": grace}})
    return {"until": grace["until"], "days": GRACE_DAYS, "active": datetime.fromisoformat(grace["until"]) > now}


async def require_calls_allowed(db, workspace, lead=None, voice_agent=None, now=None):
    """Refuse an outbound AI call the account's plan does not cover (409 with the reason)."""
    owner = (workspace or {}).get("user_id")
    if not owner:
        return  # a workspace without an owner account has no plan to check
    now = now or utcnow()
    user = await db.users.find_one({"_id": ObjectId(str(owner))}, {"role": 1}) if ObjectId.is_valid(str(owner)) else None
    if (user or {}).get("role") == "admin":
        return  # Arevei's own workspaces
    doc = await db.account_plans.find_one({"user_id": str(owner)})
    if effective_plan(doc, now) == "free":
        if (voice_agent or {}).get("agent_type") == "master":
            return  # trial calls on Arevei's agent; managed_voice enforces the 5 calls / 14 days
        raise HTTPException(409, "AI calls are not part of the Free plan. Choose a plan to keep calling.")
    usage, _ = await account_usage(db, owner, now)
    grace = await grace_state(db, str(owner), doc, usage, limits_for(doc, now), now)
    if grace and not grace["active"] and str((lead or {}).get("created_at") or "") > grace["until"]:
        raise HTTPException(409, "This month's lead limit is reached and the grace period has ended. Add more leads or upgrade to call new leads.")


# ---------------------------------------------------------------- renewal reminders
REMINDER_DAYS = 3


async def renewal_reminders(db, now=None):
    """Email each owner once, three days before their paid month ends. Returns how many were sent."""
    now = now or utcnow()
    soon = (now + timedelta(days=REMINDER_DAYS)).isoformat()
    sent = 0
    for doc in await db.account_plans.find({"plan": {"$in": list(PAID)}, "period_end": {"$gt": now.isoformat(), "$lte": soon}}).to_list(500):
        # Claim the reminder for this period first, so two workers never both send it.
        claimed = await db.account_plans.update_one({"_id": doc["_id"], "reminded_for": {"$ne": doc["period_end"]}},
                                                    {"$set": {"reminded_for": doc["period_end"]}})
        if not claimed.modified_count:
            continue
        user = await db.users.find_one({"_id": ObjectId(doc["user_id"])}) if ObjectId.is_valid(doc["user_id"]) else None
        if not (user or {}).get("email"):
            continue
        ends = datetime.fromisoformat(doc["period_end"]).strftime("%d %B %Y").lstrip("0")
        name = PLANS[doc["plan"]]["name"]
        link = f"{os.environ.get('FRONTEND_URL', 'http://localhost:3000').rstrip('/')}/app/plans"
        body = (f'<p style="margin:0 0 14px">Hi {html.escape(user.get("name") or "there")}, your SalesMars {name} plan ends on <b>{ends}</b>.</p>'
                f'<p style="margin:0 0 14px">Renew it before then to keep your AI calls and follow-ups running. If it is not renewed, your account '
                f'moves to the Free plan: your leads and settings stay, and AI calls stop.</p><p style="margin:0"><a href="{html.escape(link)}">Renew {name}</a></p>')
        send_email_background(user["email"], f"Your SalesMars {name} plan ends on {ends}", _base_email("Time to renew", "Plans", body))
        sent += 1
    return sent


# ---------------------------------------------------------------- coupons
def normal_code(code):
    return re.sub(r"[^A-Z0-9]", "", str(code or "").upper())[:40]


def coupon_label(coupon):
    amount = f"{coupon['value']:g}% off" if coupon["kind"] == "percent" else f"{coupon['value']:g} off"
    plans = coupon.get("plans") or list(PAID)
    names = " and ".join(PLANS[p]["name"] for p in plans if p in PLANS)
    months = int(coupon.get("months") or 1)
    return f"{amount} {names} for {'the first month' if months == 1 else f'{months} months'}"


async def find_coupon(db, code, plan, region, now=None):
    """A coupon that can be used for this plan and region, or a 404/409 that says why not."""
    now = now or utcnow()
    code = normal_code(code)
    coupon = await db.coupons.find_one({"code": code}) if code else None
    if not coupon or not coupon.get("active", True):
        raise HTTPException(404, "That code is not valid")
    if coupon.get("expires_at") and datetime.fromisoformat(coupon["expires_at"]) < now:
        raise HTTPException(409, "That code has expired")
    if coupon.get("max_uses") and int(coupon.get("used") or 0) >= int(coupon["max_uses"]):
        raise HTTPException(409, "That code has been fully used")
    if coupon.get("countries") and region not in coupon["countries"]:
        raise HTTPException(409, "That code is not available in your country")
    if plan and coupon.get("plans") and plan not in coupon["plans"]:
        names = " or ".join(PLANS[p]["name"] for p in coupon["plans"] if p in PLANS)
        raise HTTPException(409, f"That code works on {names} only")
    return coupon


def discount_for(coupon, amount):
    if not coupon:
        return 0
    value = float(coupon["value"])
    cut = amount * value / 100 if coupon["kind"] == "percent" else value
    return round(min(amount, max(0, cut)), 2)


# ---------------------------------------------------------------- payments
def razorpay_keys():
    key, secret = os.environ.get("RAZORPAY_KEY_ID", "").strip(), os.environ.get("RAZORPAY_KEY_SECRET", "").strip()
    return (key, secret) if key and secret else None


async def razorpay_order(amount, currency, receipt, notes):
    key, secret = razorpay_keys()
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post("https://api.razorpay.com/v1/orders", auth=(key, secret),
                                     json={"amount": minor_units(amount, currency), "currency": currency, "receipt": receipt, "notes": notes})
    if response.status_code >= 400:
        logger.error("Razorpay order failed: %s %s", response.status_code, response.text[:300])
        raise HTTPException(502, "The payment provider could not start the payment. Try again.")
    return response.json()["id"]


def valid_signature(order_id, payment_id, signature):
    keys = razorpay_keys()
    if not keys:
        return False
    expected = hmac.new(keys[1].encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, str(signature or ""))


async def activate(db, order, now=None):
    """Apply a paid (or fully discounted) order to the account and write its invoice."""
    now = now or utcnow()
    user_id = order["user_id"]
    doc = await db.account_plans.find_one({"user_id": user_id}) or {}
    if order["kind"] == "plan":
        same = effective_plan(doc, now) == order["item"]
        start = datetime.fromisoformat(doc["period_end"]) if same else now
        update = {"plan": order["item"], "period_start": now.isoformat(), "period_end": add_month(start).isoformat()}
        if not same:
            update["addons"] = []
        coupon = order.get("coupon")
        if coupon:
            current = doc.get("coupon") or {}
            first = bool(current.get("pending")) or current.get("code") != coupon["code"]
            left = (int(coupon.get("months") or 1) if first else int(current.get("months_left") or 0)) - 1
            update["coupon"] = {"code": coupon["code"], "label": coupon["label"], "plan": order["item"], "months_left": max(0, left)}
            if first:  # a redemption is counted once, when the code is first used on a payment
                await db.coupons.update_one({"code": coupon["code"]}, {"$inc": {"used": 1}})
        await db.account_plans.update_one({"user_id": user_id}, {"$set": {**update, "updated_at": now.isoformat()},
                                                                "$setOnInsert": {"user_id": user_id, "created_at": now.isoformat()}}, upsert=True)
    else:
        await db.account_plans.update_one({"user_id": user_id}, {"$push": {"addons": order["item"]}, "$set": {"updated_at": now.isoformat()}})
    number = f"SM-{now.strftime('%Y%m')}-{str(order['_id'])[-6:].upper()}"
    await db.plan_invoices.insert_one({
        "user_id": user_id, "order_id": str(order["_id"]), "number": number, "date": now.isoformat(), "description": order["description"],
        "currency": order["currency"], "amount": order["amount"], "discount": order["discount"], "tax": order["tax"],
        "tax_name": order["tax_name"], "total": order["total"], "payment_id": order.get("payment_id") or "",
    })
    await db.plan_orders.update_one({"_id": order["_id"]}, {"$set": {"status": "paid", "paid_at": now.isoformat()}})


# ---------------------------------------------------------------- API
async def plan_state(db, request, user, workspace_id=None, country=None):
    await refresh_regions(db)
    now = utcnow()
    user_id = str(user["_id"])
    doc = await db.account_plans.find_one({"user_id": user_id})
    region = region_for(request, user, country or (doc or {}).get("billing_country"))
    plan = effective_plan(doc, now)
    limits = limits_for(doc, now)
    usage, workspace_ids = await account_usage(db, user["_id"], now)
    trial = None
    if workspace_id and workspace_id in workspace_ids:
        from managed_voice import workspace_trial
        trial = await workspace_trial(db, workspace_id)
    coupon = (doc or {}).get("coupon") or None
    if coupon and int(coupon.get("months_left") or 0) <= 0:
        coupon = None
    invoices = await db.plan_invoices.find({"user_id": user_id}, {"_id": 0, "user_id": 0, "order_id": 0, "payment_id": 0}).sort("date", -1).to_list(24)
    return {
        **catalogue(region),
        "current": {"plan": plan, "name": PLANS[plan]["name"], "price": plan_price(plan, region),
                    "period_end": (doc or {}).get("period_end") if plan != "free" else None,
                    "addons": list((doc or {}).get("addons") or []) if plan != "free" else []},
        "trial": trial, "limits": limits, "usage": usage,
        "grace": await grace_state(db, user_id, doc, usage, limits, now) if doc else None,
        "coupon": {"code": coupon["code"], "label": coupon["label"], "plan": coupon.get("plan")} if coupon else None,
        "invoices": invoices, "payments_enabled": bool(razorpay_keys()), "grace_days": GRACE_DAYS,
        "billing_country": (doc or {}).get("billing_country") or ip_country(request) or ("IN" if region == "IN" else ""),
    }


@router.get("")
async def get_plans(request: Request, workspace_id: str | None = None, country: str | None = None):
    """`country` previews the prices for a billing country before checkout; nothing is saved."""
    db = _db(request)
    user = await get_current_user(request, db)
    return await plan_state(db, request, user, workspace_id, country)


class CouponBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(min_length=1, max_length=40)
    plan: str | None = Field(default=None, pattern=r"^(growth|growth_pro)$")


@router.post("/coupon")
async def apply_coupon(request: Request, body: CouponBody):
    """Check a code and remember it for this account's next checkout."""
    db = _db(request)
    user = await get_current_user(request, db)
    await refresh_regions(db)
    saved_plan = await db.account_plans.find_one({"user_id": str(user["_id"])}) or {}
    region = region_for(request, user, saved_plan.get("billing_country"))
    coupon = await find_coupon(db, body.code, body.plan, region)
    saved = {"code": coupon["code"], "label": coupon_label(coupon), "plan": body.plan, "months_left": int(coupon.get("months") or 1), "pending": True}
    await db.account_plans.update_one({"user_id": str(user["_id"])}, {"$set": {"coupon": saved, "updated_at": utcnow().isoformat()},
                                                                      "$setOnInsert": {"user_id": str(user["_id"]), "plan": "free", "created_at": utcnow().isoformat()}}, upsert=True)
    return {"code": coupon["code"], "label": saved["label"], "plans": coupon.get("plans") or list(PAID)}


class CheckoutBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan: str | None = Field(default=None, pattern=r"^(growth|growth_pro)$")
    addon: str | None = Field(default=None, max_length=40)
    country: str = Field(pattern=r"^[A-Za-z]{2}$")  # billing country, confirmed by the customer


@router.post("/checkout")
async def checkout(request: Request, body: CheckoutBody):
    db = _db(request)
    user = await get_current_user(request, db)
    user_id, now = str(user["_id"]), utcnow()
    await refresh_regions(db)
    region = region_for(request, user, body.country)
    info = REGIONS[region]
    await db.account_plans.update_one({"user_id": user_id}, {"$set": {"billing_country": body.country.upper(), "updated_at": now.isoformat()},
                                                            "$setOnInsert": {"user_id": user_id, "plan": "free", "created_at": now.isoformat()}}, upsert=True)
    doc = await db.account_plans.find_one({"user_id": user_id}) or {}
    if bool(body.plan) == bool(body.addon):
        raise HTTPException(422, "Choose one plan or one add-on")
    coupon = None
    if body.plan:
        kind, item, amount = "plan", body.plan, plan_price(body.plan, region)
        description = f"{PLANS[body.plan]['name']} · {now.strftime('%B')}"
        saved = doc.get("coupon") or {}
        if saved.get("code") and int(saved.get("months_left") or 0) > 0:
            try:
                found = await find_coupon(db, saved["code"], body.plan, region, now)
                coupon = {"code": found["code"], "label": coupon_label(found), "months": found.get("months") or 1,
                          "kind": found["kind"], "value": found["value"]}
            except HTTPException:
                coupon = None
    else:
        addon = ADDONS.get(body.addon)
        if not addon or addon["plan"] != effective_plan(doc, now):
            raise HTTPException(409, "That add-on is not available on your plan")
        kind, item, amount = "addon", body.addon, addon_price(body.addon, region)
        description = f"Extra {addon['label'].lstrip('+')}"
    discount = discount_for(coupon, amount)
    tax, total = with_tax(amount - discount, region)
    order = {"_id": ObjectId(), "user_id": user_id, "kind": kind, "item": item, "description": description, "region": region,
             "billing_country": body.country.upper(),
             "currency": info["currency"], "amount": amount, "discount": discount, "tax": tax, "tax_name": info["tax_name"],
             "total": total, "coupon": coupon, "status": "created", "created_at": now.isoformat()}
    if total <= 0:
        await db.plan_orders.insert_one(order)
        await activate(db, order, now)
        return {"status": "active", "plan": await plan_state(db, request, user)}
    if not razorpay_keys():
        raise HTTPException(409, {"code": "payments_unavailable", "message": "Online payment is not switched on yet. Send a request and the Arevei team will set up your plan."})
    order["provider_order_id"] = await razorpay_order(total, info["currency"], str(order["_id"]), {"user_id": user_id, "item": item})
    await db.plan_orders.insert_one(order)
    return {"status": "payment_required", "key_id": razorpay_keys()[0], "order_id": order["provider_order_id"],
            "amount": minor_units(total, info["currency"]), "currency": info["currency"], "description": description,
            "prefill": {"name": user.get("name") or "", "email": user.get("email") or ""}}


class VerifyBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    order_id: str = Field(min_length=1, max_length=80)
    payment_id: str = Field(min_length=1, max_length=80)
    signature: str = Field(min_length=1, max_length=200)


@router.post("/checkout/verify")
async def verify_payment(request: Request, body: VerifyBody):
    db = _db(request)
    user = await get_current_user(request, db)
    if not valid_signature(body.order_id, body.payment_id, body.signature):
        raise HTTPException(400, "The payment could not be verified")
    # Only an order that is still unpaid can match, so a repeated request never applies it twice.
    order = await db.plan_orders.find_one_and_update(
        {"provider_order_id": body.order_id, "user_id": str(user["_id"]), "status": "created"},
        {"$set": {"status": "verifying", "payment_id": body.payment_id}})
    if order:
        order["payment_id"] = body.payment_id
        await activate(db, order)
    elif not await db.plan_orders.find_one({"provider_order_id": body.order_id, "user_id": str(user["_id"])}):
        raise HTTPException(404, "Order not found")
    return {"status": "active", "plan": await plan_state(db, request, user)}


class RequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: str = Field(pattern=r"^(setup_quote|custom|upgrade)$")
    plan: str | None = Field(default=None, pattern=r"^(growth|growth_pro)$")
    workspace_id: str | None = Field(default=None, max_length=40)
    note: str = Field(default="", max_length=1000)


REQUEST_TITLES = {"setup_quote": "Done-for-you setup quote requested", "custom": "Custom plan requested", "upgrade": "Plan upgrade requested"}


@router.post("/requests")
async def plan_request(request: Request, body: RequestBody):
    """Setup quote, Custom plan or (while online payment is off) an upgrade: tell the Arevei team."""
    db = _db(request)
    user = await get_current_user(request, db)
    await refresh_regions(db)
    region = region_for(request, user, (await db.account_plans.find_one({"user_id": str(user["_id"])}) or {}).get("billing_country"))
    rows = [("Name", user.get("name") or ""), ("Email", user.get("email") or ""), ("Country", REGIONS[region]["name"]),
            ("Plan", PLANS[body.plan]["name"] if body.plan else ""), ("Note", body.note)]
    table = "".join(f'<tr><td style="padding:10px;border-bottom:1px solid #e2e8f0;color:#64748b">{html.escape(k)}</td>'
                    f'<td style="padding:10px;border-bottom:1px solid #e2e8f0;font-weight:700">{html.escape(str(v) or "—")}</td></tr>' for k, v in rows)
    title = REQUEST_TITLES[body.kind]
    email_html = _base_email(title, "Plans", f'<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px">{table}</table>')
    for recipient in {REQUEST_EMAIL, admin_notify_email()}:
        if recipient:
            try:
                send_email_background(recipient, f"SalesMars: {title}", email_html)
            except Exception:
                logger.exception("Failed to queue plan request email")
    await db.plan_requests.insert_one({"user_id": str(user["_id"]), "kind": body.kind, "plan": body.plan, "workspace_id": body.workspace_id,
                                       "note": body.note, "region": region, "status": "new", "created_at": utcnow().isoformat()})
    return {"ok": True}


# ---------------------------------------------------------------- Arevei admin: region pricing
async def admin_user(request):
    db = _db(request)
    user = await get_current_user(request, db)
    if user.get("role") != "admin":
        raise HTTPException(403, "Arevei admin only")
    return db, user


class RegionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(pattern=r"^[A-Za-z]{2,3}$")           # IN, US, EU ... (ROW = every other country)
    name: str = Field(min_length=1, max_length=60)
    currency: str = Field(pattern=r"^[A-Za-z]{3}$")
    symbol: str = Field(min_length=1, max_length=6)
    growth: float = Field(gt=0, le=10_000_000)
    growth_pro: float = Field(gt=0, le=10_000_000)
    tax_rate: float = Field(default=0, ge=0, le=40)
    tax_name: str = Field(default="", max_length=12)
    multiplier: float = Field(default=3, gt=0, le=100)      # shown to admins only
    setup: str = Field(default="", max_length=60)           # internal done-for-you setup prices; never shown to customers
    countries: list[str] = Field(default_factory=list, max_length=60)
    active: bool = True


def regions_out():
    return [{"code": code, **{key: region.get(key) for key in ("name", "currency", "symbol", "growth", "growth_pro", "tax_rate", "tax_name", "multiplier", "countries")},
             "setup": region.get("setup") or "", "active": region.get("active", True), "builtin": code in DEFAULT_REGIONS} for code, region in REGIONS.items()]


@router.get("/admin/regions")
async def list_regions(request: Request):
    db, _ = await admin_user(request)
    await refresh_regions(db, force=True)
    inactive = await db.plan_regions.find({"active": False}, {"_id": 0}).to_list(300)
    return {"regions": regions_out() + [{**row, "builtin": row["code"] in DEFAULT_REGIONS} for row in inactive if row["code"] not in REGIONS],
            "payments_enabled": bool(razorpay_keys())}


@router.put("/admin/regions")
async def save_region(request: Request, body: RegionInput):
    db, user = await admin_user(request)
    code = body.code.upper()
    countries = sorted({country.strip().upper() for country in body.countries if country.strip()})
    if any(not re.fullmatch(r"[A-Z]{2}", country) for country in countries):
        raise HTTPException(422, "Countries must be two-letter country codes, for example DE, FR")
    if code == "ROW":
        countries = []
    elif not countries:
        if len(code) != 2:
            raise HTTPException(422, "List the countries billed in this region")
        countries = [code]
    if code in ("IN", "ROW") and not body.active:
        raise HTTPException(422, "India and Rest of world cannot be switched off")
    await refresh_regions(db, force=True)
    taken = {country: owner for country, owner in COUNTRY_REGION.items() if country in countries and owner != code}
    if taken:
        raise HTTPException(409, "Already in another region: " + ", ".join(f"{country} ({owner})" for country, owner in sorted(taken.items())))
    symbol = body.symbol.strip()
    fields = {**body.model_dump(), "code": code, "currency": body.currency.upper(), "countries": countries, "tax_name": body.tax_name.strip(),
              "symbol": symbol + (" " if symbol.isalpha() else ""), "setup": body.setup.strip(), "updated_at": utcnow().isoformat(), "updated_by": str(user["_id"])}
    await db.plan_regions.update_one({"code": code}, {"$set": fields}, upsert=True)
    await refresh_regions(db, force=True)
    return await list_regions(request)


# ---------------------------------------------------------------- Arevei admin: coupons
class CouponInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(min_length=3, max_length=40)
    kind: str = Field(default="percent", pattern=r"^(percent|fixed)$")
    value: float = Field(gt=0)
    plans: list[str] = Field(default_factory=list)
    months: int = Field(default=1, ge=1, le=36)
    max_uses: int | None = Field(default=None, ge=1)
    expires_at: str | None = None
    countries: list[str] = Field(default_factory=list)
    partner: str = Field(default="", max_length=120)
    active: bool = True


def coupon_status(coupon, now):
    if not coupon.get("active", True):
        return "off"
    expired = coupon.get("expires_at") and datetime.fromisoformat(coupon["expires_at"]) < now
    used_up = coupon.get("max_uses") and int(coupon.get("used") or 0) >= int(coupon["max_uses"])
    return "ended" if expired or used_up else "active"


async def coupons_out(db, now=None):
    """Every coupon with its status, plus the totals the admin screen shows (from paid orders)."""
    now = now or utcnow()
    coupons = await db.coupons.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    for coupon in coupons:
        coupon["status"] = coupon_status(coupon, now)
    partner_codes = {coupon["code"] for coupon in coupons if coupon.get("partner")}
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()
    orders = await db.plan_orders.find({"status": "paid", "coupon.code": {"$exists": True}},
                                       {"user_id": 1, "coupon.code": 1, "discount": 1, "currency": 1, "paid_at": 1}).to_list(20000)
    discount = {}
    for order in orders:
        discount[order["currency"]] = round(discount.get(order["currency"], 0) + float(order.get("discount") or 0), 2)
    return {"coupons": coupons, "stats": {
        "active": sum(1 for coupon in coupons if coupon["status"] == "active"),
        "redemptions_this_month": sum(1 for order in orders if str(order.get("paid_at") or "") >= month_start),
        "partner_signups": len({order["user_id"] for order in orders if order["coupon"]["code"] in partner_codes}),
        "discount_given": discount}}


@router.get("/admin/coupons")
async def list_coupons(request: Request):
    db, _ = await admin_user(request)
    return await coupons_out(db)


@router.put("/admin/coupons")
async def save_coupon(request: Request, body: CouponInput):
    db, user = await admin_user(request)
    code = normal_code(body.code)
    if len(code) < 3:
        raise HTTPException(422, "Use at least 3 letters or numbers in the code")
    if body.kind == "percent" and body.value > 100:
        raise HTTPException(422, "A percentage discount cannot be more than 100")
    if any(plan not in PAID for plan in body.plans):
        raise HTTPException(422, "Plans must be growth or growth_pro")
    if body.expires_at:
        try:
            datetime.fromisoformat(body.expires_at)
        except ValueError:
            raise HTTPException(422, "expires_at must be an ISO date")
    await refresh_regions(db, force=True)
    regions = sorted({region.strip().upper() for region in body.countries if region.strip()})
    if any(region not in REGIONS for region in regions):
        raise HTTPException(422, "Choose regions from Region pricing, for example IN or US")
    fields = {**body.model_dump(), "code": code, "countries": regions, "partner": body.partner.strip(), "updated_at": utcnow().isoformat()}
    await db.coupons.update_one({"code": code}, {"$set": fields, "$setOnInsert": {"used": 0, "created_at": utcnow().isoformat(),
                                                                                "created_by": str(user["_id"])}}, upsert=True)
    return await db.coupons.find_one({"code": code}, {"_id": 0})
