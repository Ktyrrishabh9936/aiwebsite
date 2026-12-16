"""SalesMars plans: catalogue, region pricing, coupons, checkout, invoices and usage against plan limits.

A plan belongs to the account owner (``account_plans``, one record per user) and covers all the
workspaces they own. The free trial lives with the voice agent (``managed_voice``): 5 calls or
14 days on Arevei's agent, per workspace.

Calling rules (``require_calls_allowed``, checked before every outbound AI call):
- Free plan: no AI calls, except trial calls on Arevei's agent.
- Paid plan over its monthly lead limit: a 15-day grace period, after which leads that arrive
  later are not called until the owner adds leads or upgrades. Leads are always accepted.

Payments run on Dodo Payments subscriptions (they are the merchant of record: they take the card,
add the tax for the customer's country and renew every month on their own). We open their hosted
checkout, and their webhook tells us when a subscription starts, renews, changes or stops. Needs
``DODO_PAYMENTS_API_KEY``, ``DODO_PAYMENTS_WEBHOOK_SECRET`` and one ``DODO_PRODUCT_<PLAN>`` per paid
plan. Without them checkout answers 409 ``payments_unavailable`` and the app sends an upgrade
request to Arevei.
"""
import asyncio
import base64
import calendar
import hashlib
import hmac
import json
import html
import logging
import os
import re
import time
from copy import deepcopy
from datetime import datetime, timedelta, timezone

import httpx
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request, Response
from pymongo.errors import DuplicateKeyError
from pydantic import BaseModel, ConfigDict, Field

from auth import get_current_user
from mailer import _base_email, admin_notify_email, detail_table, send_email_background

logger = logging.getLogger("plans")
router = APIRouter(prefix="/plans", tags=["Plans"])

GRACE_DAYS = 15
REQUEST_EMAIL = os.environ.get("ONBOARDING_ASSIST_EMAIL", "admin@arevei.com")

# India prices in rupees. Other regions carry their own plan prices; add-ons scale with the Growth price.
PLANS = {
    "free": {"name": "Free", "price": 0, "team": 1, "leads": None, "workspaces": 1, "ai_credits": 1000, "automations": 1},
    "growth": {"name": "Growth", "price": 5000, "team": 3, "leads": 500, "workspaces": 1, "ai_credits": 10000, "automations": 1},
    "growth_pro": {"name": "Growth Pro", "price": 15000, "team": 7, "leads": 900, "workspaces": None, "ai_credits": 40000, "automations": None},
}
PAID = ("growth", "growth_pro")
DEFAULT_PLANS = deepcopy(PLANS)       # Arevei admin can change the limits from Admin > Plan limits (``plan_limits``)
LIMIT_FIELDS = ("team", "leads", "workspaces", "ai_credits")   # what Arevei admin can change per plan

# AI credits: what the platform AI (AI Manager, business brain, daily plan, qualification) may use in a
# calendar month, for all the owner's workspaces together. One credit is 1,000 tokens read or written by
# the model, whichever model runs. Voice-call minutes are billed by the voice provider and are not credits.
# Reported only: nothing is blocked or charged when the credits run out.
TOKENS_PER_CREDIT = 1000
CREDITS_LOW_AT = 80                   # percent used at which the app starts warning

# Automations (when to call, message and remind) by plan; None = unlimited. Shown on the Plans page.
AUTOMATION_NOTES = {
    "free": "Email and WhatsApp link steps. AI call steps only while the 5 trial calls last.",
    "growth": "All channels, including your own voice agent.",
    "growth_pro": "Stage-wise flows, exact timings and branches on the call result.",
}


def apply_limits(rows):
    """Put the limits saved by Arevei admin on top of the built-in ones."""
    for key, plan in PLANS.items():
        plan.update({field: DEFAULT_PLANS[key][field] for field in LIMIT_FIELDS})
    for row in rows:
        if row.get("plan") in PLANS:
            PLANS[row["plan"]].update({field: row[field] for field in LIMIT_FIELDS if field in row and (field != "ai_credits" or row[field] is not None)})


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
        apply_limits(await db.plan_limits.find({}, {"_id": 0}).to_list(20))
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
                   "leads": PLANS[key]["leads"], "workspaces": PLANS[key]["workspaces"], "ai_credits": PLANS[key]["ai_credits"],
                   "automations": PLANS[key]["automations"], "automation_note": AUTOMATION_NOTES[key]} for key in PLANS],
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
    leads, members = await asyncio.gather(
        db.crm_leads.count_documents({"workspace_id": {"$in": workspace_ids}, "created_at": {"$gte": month_start}}),
        db.workspace_memberships.distinct("user_id", {"workspace_id": {"$in": workspace_ids}, "active": True}))
    return {"leads": leads, "team": 1 + len([m for m in members if str(m) != str(user_id)]), "workspaces": len(workspace_ids)}, workspace_ids


def credit_state(tokens, limit):
    """AI credits used against the plan's monthly allowance: ok, low (80% and over) or out."""
    used = -(-max(0, int(tokens or 0)) // TOKENS_PER_CREDIT)          # round up: a started credit is a used credit
    limit = max(0, int(limit or 0))
    percent = min(100, round(used * 100 / limit)) if limit else (100 if used else 0)
    state = "out" if used >= limit else "low" if percent >= CREDITS_LOW_AT else "ok"
    return {"used": used, "limit": limit, "left": max(0, limit - used), "percent": percent, "state": state,
            "tokens_per_credit": TOKENS_PER_CREDIT, "enforced": False}


async def ai_tokens_used(db, workspace_ids, now=None):
    """Tokens the platform AI used this calendar month in these workspaces."""
    if not workspace_ids:
        return 0
    now = now or utcnow()
    query = {"workspace_id": {"$in": list(workspace_ids)}, "day": {"$gte": now.date().replace(day=1).isoformat(), "$lte": now.date().isoformat()}}
    rows = await db.ai_usage_events.aggregate([{"$match": query}, {"$group": {"_id": None, "tokens": {"$sum": "$total_tokens"}}}]).to_list(1)
    return int(rows[0]["tokens"] or 0) if rows else 0


async def ai_credits(db, doc, workspace_ids, now=None):
    """The account's AI credit meter for this month. The period follows the calendar month, like the lead count."""
    now = now or utcnow()
    state = credit_state(await ai_tokens_used(db, workspace_ids, now), PLANS[effective_plan(doc, now)]["ai_credits"])
    return {**state, "resets_on": add_month(now.replace(day=1)).date().isoformat()}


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
    await refresh_regions(db)  # also loads the plan limits saved by Arevei admin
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
    # Subscriptions renew on their own; the reminder is for plans given or paid outside the app.
    for doc in await db.account_plans.find({"plan": {"$in": list(PAID)}, "auto_renew": {"$ne": True},
                                            "period_end": {"$gt": now.isoformat(), "$lte": soon}}).to_list(500):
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
                f'moves to the Free plan: your leads and settings stay, and AI calls stop.</p>')
        send_email_background(user["email"], f"Your SalesMars {name} plan ends on {ends}", _base_email("Time to renew", "Plans", body, f"Renew {name}", link))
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


# ---------------------------------------------------------------- payments (Dodo Payments)
DODO_HOSTS = {"test": "https://test.dodopayments.com", "live": "https://live.dodopayments.com"}
LIVE_STATUSES = {"active"}                      # the customer is paid up
WEBHOOK_TOLERANCE = 300                         # seconds a webhook timestamp may differ from now


def dodo_key():
    return os.environ.get("DODO_PAYMENTS_API_KEY", "").strip()


def dodo_products():
    """Paid plan -> the subscription product created for it in the Dodo dashboard."""
    return {plan: os.environ.get(f"DODO_PRODUCT_{plan.upper()}", "").strip() for plan in PAID}


def dodo_addons():
    """Our add-on -> the add-on created for it in the Dodo dashboard (only the ones that are set)."""
    found = {addon: os.environ.get(f"DODO_ADDON_{addon.upper()}", "").strip() for addon in ADDONS}
    return {addon: value for addon, value in found.items() if value}


def payments_ready():
    return bool(dodo_key()) and all(dodo_products().values())


def dodo_base():
    mode = os.environ.get("DODO_PAYMENTS_MODE", "").strip().lower() or ("live" if dodo_key().startswith("dodo_live_") else "test")
    return DODO_HOSTS.get(mode, DODO_HOSTS["test"])


async def dodo(method, path, **kwargs):
    """One call to the Dodo API. A refusal becomes a 502 the customer can read; details go to the log."""
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.request(method, dodo_base() + path, headers={"Authorization": f"Bearer {dodo_key()}"}, **kwargs)
    except httpx.HTTPError as error:
        logger.error("Dodo request failed: %s %s %s", method, path, type(error).__name__)
        raise HTTPException(502, "The payment provider could not be reached. Try again in a minute.")
    if response.status_code >= 400:
        logger.error("Dodo refused: %s %s %s %s", method, path, response.status_code, response.text[:300])
        raise HTTPException(502, "The payment provider could not complete this. Try again, or contact the SalesMars team.")
    return response


def webhook_valid(headers, raw, now=None):
    """Standard Webhooks check: HMAC-SHA256 of "id.timestamp.body" with the base64 secret after whsec_."""
    secret = os.environ.get("DODO_PAYMENTS_WEBHOOK_SECRET", "").strip()
    event_id, stamp, given = headers.get("webhook-id", ""), headers.get("webhook-timestamp", ""), headers.get("webhook-signature", "")
    if not secret or not event_id or not stamp.isdigit():
        return False
    if abs((now or utcnow()).timestamp() - int(stamp)) > WEBHOOK_TOLERANCE:
        return False
    try:
        key = base64.b64decode(secret.removeprefix("whsec_"))
    except ValueError:
        return False
    expected = base64.b64encode(hmac.new(key, f"{event_id}.{stamp}.".encode() + raw, hashlib.sha256).digest()).decode()
    return any(hmac.compare_digest(expected, part.split(",", 1)[1]) for part in given.split() if part.startswith("v1,"))


def from_minor(amount, currency):
    scale = 1 if currency in ZERO_DECIMAL else 1000 if currency in THREE_DECIMAL else 100
    return round(float(amount or 0) / scale, 2)


async def subscription_owner(db, data):
    """The account a Dodo subscription belongs to: by its id, then the id we sent, then the email."""
    doc = await db.account_plans.find_one({"dodo_subscription_id": data.get("subscription_id")}) if data.get("subscription_id") else None
    if doc:
        return doc["user_id"]
    user_id = str((data.get("metadata") or {}).get("user_id") or "")
    if ObjectId.is_valid(user_id) and await db.users.find_one({"_id": ObjectId(user_id)}, {"_id": 1}):
        return user_id
    email = str((data.get("customer") or {}).get("email") or "").strip().lower()
    user = await db.users.find_one({"email": email}, {"_id": 1}) if email else None
    return str(user["_id"]) if user else None


async def apply_subscription(db, data, event="", now=None):
    """Bring our plan record in line with a Dodo subscription. Returns the user id, or None if nobody matches."""
    now = now or utcnow()
    user_id = await subscription_owner(db, data)
    if not user_id:
        logger.warning("Dodo subscription %s matches no account", data.get("subscription_id"))
        return None
    doc = await db.account_plans.find_one({"user_id": user_id}) or {}
    status = str(data.get("status") or "")
    update = {"dodo_subscription_id": data.get("subscription_id"), "dodo_status": status, "updated_at": now.isoformat(),
              "auto_renew": status in LIVE_STATUSES and not data.get("cancel_at_next_billing_date"),
              "cancel_at_period_end": bool(data.get("cancel_at_next_billing_date"))}
    customer = data.get("customer") or {}
    if customer.get("customer_id"):
        update["dodo_customer_id"] = customer["customer_id"]
    # What the billing page shows: who is billed, where, since when, and how many discounted months are left.
    for ours, theirs in (("subscription_started_at", "created_at"), ("cancelled_at", "cancelled_at")):
        if theirs in data:
            update[ours] = (data.get(theirs) or "").replace("Z", "+00:00") or None
    if "discount_cycles_remaining" in data:
        update["discount_cycles_left"] = data.get("discount_cycles_remaining")
    if isinstance(data.get("billing"), dict):
        update["billing_details"] = {"country": data["billing"].get("country") or "", "zipcode": data["billing"].get("zipcode") or ""}
    if customer.get("email") or customer.get("name"):
        update["billing_name"], update["billing_email"] = customer.get("name") or "", customer.get("email") or ""
    if status in LIVE_STATUSES:
        by_product = {product: plan for plan, product in dodo_products().items() if product}
        plan = by_product.get(data.get("product_id")) or (data.get("metadata") or {}).get("plan") or doc.get("plan")
        if plan in PAID and data.get("next_billing_date"):
            if plan != doc.get("plan"):
                update["addons"] = []
            update.update({"plan": plan, "period_end": data["next_billing_date"].replace("Z", "+00:00"),
                           "period_start": (data.get("previous_billing_date") or now.isoformat()).replace("Z", "+00:00")})
        if isinstance(data.get("addons"), list):
            by_addon = {dodo_id: ours for ours, dodo_id in dodo_addons().items()}
            update["addons"] = [by_addon[row["addon_id"]] for row in data["addons"] if row.get("addon_id") in by_addon for _ in range(int(row.get("quantity") or 1))]
    await db.account_plans.update_one({"user_id": user_id}, {"$set": update, "$setOnInsert": {"user_id": user_id, "created_at": now.isoformat()}}, upsert=True)

    if event == "subscription.active" and status in LIVE_STATUSES:
        plan = update.get("plan") or doc.get("plan")
        # The checkout this subscription came from: count its coupon once and close the order. Only the first
        # caller (webhook or the return-page sync) finds the order still "created", so the coupon counts once.
        order = await db.plan_orders.find_one_and_update({"user_id": user_id, "kind": "plan", "status": "created"},
                                                         {"$set": {"status": "paid", "paid_at": now.isoformat(), "subscription_id": data.get("subscription_id")}},
                                                         sort=[("created_at", -1)])
        coupon = (order or {}).get("coupon")
        if coupon:
            await db.coupons.update_one({"code": coupon["code"]}, {"$inc": {"used": 1}})
            await db.account_plans.update_one({"user_id": user_id}, {"$set": {"coupon": {
                "code": coupon["code"], "label": coupon["label"], "plan": plan, "months_left": max(0, int(coupon.get("months") or 1) - 1)}}})
    # Payments and invoices are recorded from Dodo's payment events (``record_payment``), which carry
    # the amount actually charged, in the customer's currency, with the tax.
    return user_id


# ---------------------------------------------------------------- payments and invoices
# Dodo payment status -> ours. A payment that is refunded later keeps "paid" from Dodo and gets its refund state.
PAYMENT_STATUS = {"succeeded": "paid", "failed": "failed", "cancelled": "cancelled", "processing": "processing",
                  "requires_customer_action": "processing", "requires_merchant_action": "processing",
                  "requires_payment_method": "failed", "requires_confirmation": "processing", "requires_capture": "processing",
                  "partially_captured": "paid", "partially_captured_and_capturable": "paid"}
STATUS_TEXT = {"paid": "Paid", "failed": "Failed", "cancelled": "Cancelled", "processing": "Processing",
               "refunded": "Refunded", "partly_refunded": "Partly refunded"}
CHARGE_TEXT = {"new": "", "renewal": "renewal", "subscription_update": "plan change", "on_demand": "extra charge"}
NOTIFY_WITHIN = timedelta(days=2)       # older payments found by a sync are recorded quietly, without an email


def short_day(iso):
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00")).strftime("%d %b").lstrip("0")
    except ValueError:
        return ""


def money_text(amount, currency):
    symbol = {"INR": "₹", "USD": "$", "GBP": "£", "EUR": "€"}.get(currency, f"{currency} ")
    return f"{symbol}{amount:,.2f}".replace(".00", "")


def method_of(data):
    """Card brand and last four digits, or the kind of payment (UPI, bank, wallet)."""
    method = str(data.get("payment_method") or "").lower()
    last4 = data.get("card_last_four") or ""
    brand = str(data.get("card_network") or "").replace("_", " ").title()
    if last4:
        return {"kind": "card", "brand": brand or "Card", "last4": last4, "label": f"{brand or 'Card'} •••• {last4}"}
    if method:
        label = {"upi": "UPI", "card": "Card", "netbanking": "Net banking", "wallet": "Wallet"}.get(method, method.replace("_", " ").title())
        return {"kind": method if method in ("card", "upi") else "other", "brand": "", "last4": "", "label": label}
    return None


async def plan_of_payment(db, data, user_id):
    plan = (data.get("metadata") or {}).get("plan")
    if plan in PAID:
        return plan
    doc = await db.account_plans.find_one({"user_id": user_id}, {"plan": 1}) or {}
    return doc.get("plan") if doc.get("plan") in PAID else ""


async def record_payment(db, data, now=None, notify=True):
    """Save (or update) one Dodo payment for its account. Returns the saved row, or None if no account matches.

    Each payment is one row in ``plan_payments`` keyed by its id, so a webhook and a sync can both see it safely.
    A paid payment is the customer's invoice: Dodo, the merchant of record, issues the tax invoice PDF for it.
    """
    now = now or utcnow()
    payment_id = str(data.get("payment_id") or "")
    if not payment_id:
        return None
    user_id = await subscription_owner(db, data)
    if not user_id:
        logger.warning("Dodo payment %s matches no account", payment_id)
        return None
    currency = str(data.get("currency") or "").upper()
    status = PAYMENT_STATUS.get(str(data.get("status") or ""), "processing")
    refunded = sum(from_minor(row.get("amount"), currency) for row in (data.get("refunds") or []) if str(row.get("status") or "") == "succeeded")
    total = from_minor(data.get("total_amount"), currency)
    if status == "paid" and (refunded or data.get("refund_status")):
        status = "refunded" if refunded >= total or data.get("refund_status") == "full" else "partly_refunded"
    plan = await plan_of_payment(db, data, user_id)
    period = (data.get("service_periods") or [{}])[0] or {}
    when = f" · {short_day(period['starts_at'])} – {short_day(period['ends_at'])}" if period.get("starts_at") and period.get("ends_at") else ""
    charge = CHARGE_TEXT.get(str(data.get("charge_type") or ""), "")
    row = {"user_id": user_id, "payment_id": payment_id, "subscription_id": data.get("subscription_id") or "",
           "status": status, "dodo_status": str(data.get("status") or ""), "currency": currency, "total": total, "refunded": round(refunded, 2),
           "date": (data.get("created_at") or now.isoformat()).replace("Z", "+00:00"), "plan": plan,
           "description": f"{PLANS.get(plan, {}).get('name', 'SalesMars plan')}{f' {charge}' if charge else ''}{when}",
           "period_start": (period.get("starts_at") or "").replace("Z", "+00:00"), "period_end": (period.get("ends_at") or "").replace("Z", "+00:00"),
           "method": method_of(data), "error": str(data.get("error_message") or "")[:300] if status == "failed" else "",
           "discount_id": data.get("discount_id") or "", "updated_at": now.isoformat()}
    if data.get("tax") is not None:   # the payment list leaves tax out; never overwrite a known tax with nothing
        row["tax"] = from_minor(data.get("tax"), currency)
    saved = await db.plan_payments.find_one_and_update(
        {"payment_id": payment_id}, {"$set": row, "$setOnInsert": {"created_at": now.isoformat()}}, upsert=True, return_document=True)
    saved = saved or {**row}
    if notify and status in ("paid", "failed") and now - datetime.fromisoformat(row["date"]) < NOTIFY_WITHIN:
        # Claim the email for this status first, so a webhook and a sync never both send it.
        claimed = await db.plan_payments.update_one({"payment_id": payment_id, "emailed": {"$ne": status}}, {"$set": {"emailed": status}})
        if claimed.modified_count:
            await payment_email(db, saved)
    return saved


async def payment_email(db, payment):
    """Receipt for a paid charge, or a heads-up that a charge failed, to the account owner."""
    user = await db.users.find_one({"_id": ObjectId(payment["user_id"])}, {"email": 1, "name": 1}) if ObjectId.is_valid(payment["user_id"]) else None
    if not (user or {}).get("email"):
        return
    amount = money_text(payment["total"], payment["currency"])
    name = html.escape(user.get("name") or "there")
    link = app_url("/app/plans")
    method = (payment.get("method") or {}).get("label") or ""
    if payment["status"] == "paid":
        rows = [("Amount paid", amount), ("Tax included", money_text(payment.get("tax") or 0, payment["currency"])), ("For", payment["description"]),
                ("Paid with", method), ("Payment id", payment["payment_id"])]
        body = (f'<p style="margin:0 0 14px">Hi {name}, thank you. We received your payment of <b>{amount}</b>.</p>'
                + detail_table(rows) + '<p style="margin:14px 0 0">Your tax invoice is ready to download in SalesMars under Settings › Billing.</p>')
        send_email_background(user["email"], f"Payment received: {amount} for SalesMars", _base_email("Payment received", "Billing", body, "View billing", link))
    else:
        reason = html.escape(payment.get("error") or "Your bank or card provider declined it.")
        body = (f'<p style="margin:0 0 14px">Hi {name}, a payment of <b>{amount}</b> for {html.escape(payment["description"])} did not go through.</p>'
                f'<p style="margin:0 0 14px">{reason} Nothing was charged. Update your payment method in SalesMars under Settings › Billing so your plan keeps running.</p>')
        send_email_background(user["email"], "Your SalesMars payment did not go through", _base_email("Payment failed", "Billing", body, "Update payment method", link))


SYNC_EVERY = timedelta(minutes=10)


async def sync_account(db, user_id, now=None, force=False):
    """Read the account's subscription and payments from Dodo, so the app never waits on a missed webhook."""
    now = now or utcnow()
    doc = await db.account_plans.find_one({"user_id": str(user_id)}) or {}
    subscription = doc.get("dodo_subscription_id")
    if not subscription or not dodo_key():
        return doc
    if not force and doc.get("synced_at") and now - datetime.fromisoformat(doc["synced_at"]) < SYNC_EVERY:
        return doc
    await db.account_plans.update_one({"_id": doc["_id"]}, {"$set": {"synced_at": now.isoformat()}})
    try:
        data = (await dodo("GET", f"/subscriptions/{subscription}")).json()
        await apply_subscription(db, {**data, "metadata": {**(data.get("metadata") or {}), "user_id": str(user_id)}}, "subscription.updated", now)
        listed = (await dodo("GET", "/payments", params={"subscription_id": subscription, "page_size": 50})).json().get("items") or []
        known = {row["payment_id"]: row for row in await db.plan_payments.find({"user_id": str(user_id)}, {"payment_id": 1, "tax": 1, "dodo_status": 1}).to_list(500)}
        for item in listed:
            seen = known.get(item.get("payment_id"))
            if seen and "tax" in seen and seen.get("dodo_status") == item.get("status") and not item.get("refund_status"):
                continue
            # The list leaves out the tax and refunds; read the full payment once.
            full = (await dodo("GET", f"/payments/{item['payment_id']}")).json()
            await record_payment(db, {**full, "metadata": {**(full.get("metadata") or {}), "user_id": str(user_id)}}, now)
    except HTTPException:
        pass   # Dodo unreachable: show what we have; the webhook brings it in line
    return await db.account_plans.find_one({"user_id": str(user_id)}) or {}


def payment_out(row):
    total, tax = float(row.get("total") or 0), float(row.get("tax") or 0)
    return {"payment_id": row["payment_id"], "date": row.get("date"), "description": row.get("description") or "", "plan": row.get("plan") or "",
            "total": total, "tax": tax, "subtotal": round(total - tax, 2), "currency": row.get("currency") or "",
            "status": row.get("status") or "processing", "status_text": STATUS_TEXT.get(row.get("status"), "Processing"),
            "method_label": (row.get("method") or {}).get("label") or "", "error": row.get("error") or "", "refunded": row.get("refunded") or 0,
            "invoice": row.get("status") in ("paid", "refunded", "partly_refunded")}


def invoice_row(row):
    """The short invoice line used on Plan & usage."""
    out = payment_out(row)
    return {"number": out["payment_id"], "payment_id": out["payment_id"], "date": out["date"], "description": out["description"],
            "amount": out["total"], "tax": out["tax"], "currency": out["currency"]}


# ---------------------------------------------------------------- API
async def plan_state(db, request, user, workspace_id=None, country=None):
    now = utcnow()
    user_id = str(user["_id"])
    # Prices, the account's plan, its usage and its invoices do not depend on each other: one round trip, not four.
    _, doc, (usage, workspace_ids), payments = await asyncio.gather(
        refresh_regions(db),
        db.account_plans.find_one({"user_id": user_id}),
        account_usage(db, user["_id"], now),
        db.plan_payments.find({"user_id": user_id}).sort("date", -1).to_list(24))
    region = region_for(request, user, country or (doc or {}).get("billing_country"))
    plan = effective_plan(doc, now)
    limits = limits_for(doc, now)

    async def trial_of():
        if workspace_id and workspace_id in workspace_ids:
            from managed_voice import workspace_trial
            return await workspace_trial(db, workspace_id)
        return None

    async def grace_of():
        return await grace_state(db, user_id, doc, usage, limits, now) if doc else None
    trial, credits, grace = await asyncio.gather(trial_of(), ai_credits(db, doc, workspace_ids, now), grace_of())
    coupon = (doc or {}).get("coupon") or None
    if coupon and int(coupon.get("months_left") or 0) <= 0:
        coupon = None
    coupon_doc = await db.coupons.find_one({"code": coupon["code"]}, {"kind": 1, "value": 1, "plans": 1}) if coupon else None
    subscribed = bool((doc or {}).get("dodo_subscription_id")) and plan != "free"
    return {
        **catalogue(region),
        "current": {"plan": plan, "name": PLANS[plan]["name"], "price": plan_price(plan, region),
                    "period_end": (doc or {}).get("period_end") if plan != "free" else None,
                    "addons": list((doc or {}).get("addons") or []) if plan != "free" else []},
        "trial": trial, "limits": limits, "usage": usage,
        "ai_credits": credits,
        "grace": grace,
        "coupon": {"code": coupon["code"], "label": coupon["label"], "plan": coupon.get("plan"), "pending": bool(coupon.get("pending")),
                   "percent": float(coupon_doc["value"]) if (coupon_doc or {}).get("kind") == "percent" else None,
                   "plans": (coupon_doc or {}).get("plans") or list(PAID)} if coupon else None,
        "invoices": [invoice_row(row) for row in payments if row.get("status") in ("paid", "refunded", "partly_refunded")],
        "last_payment": payment_out(payments[0]) if payments else None, "payments_enabled": payments_ready(), "grace_days": GRACE_DAYS,
        # A subscription renews by itself until the customer cancels it in the billing portal.
        "subscription": {"status": doc.get("dodo_status") or "", "auto_renew": bool(doc.get("auto_renew")),
                         "can_manage": bool(doc.get("dodo_customer_id"))} if subscribed else None,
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


@router.delete("/coupon")
async def remove_coupon(request: Request):
    """Take off a code the customer applied but has not paid with yet."""
    db = _db(request)
    user = await get_current_user(request, db)
    await db.account_plans.update_one({"user_id": str(user["_id"]), "coupon.pending": True}, {"$unset": {"coupon": ""}})
    return await plan_state(db, request, user)


class CheckoutBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan: str | None = Field(default=None, pattern=r"^(growth|growth_pro)$")
    addon: str | None = Field(default=None, max_length=40)
    country: str = Field(pattern=r"^[A-Za-z]{2}$")  # billing country, confirmed by the customer


def app_url(path):
    return f"{os.environ.get('FRONTEND_URL', 'http://localhost:3000').rstrip('/')}{path}"


def addon_cart(addon_ids):
    """Our add-on ids as Dodo's [{addon_id, quantity}], one row per add-on."""
    mapped = dodo_addons()
    counts = {}
    for addon in addon_ids:
        counts[mapped[addon]] = counts.get(mapped[addon], 0) + 1
    return [{"addon_id": addon_id, "quantity": quantity} for addon_id, quantity in counts.items()]


@router.post("/checkout")
async def checkout(request: Request, body: CheckoutBody):
    """Start a subscription (hosted checkout), or change the plan / add an add-on on the running one."""
    db = _db(request)
    user = await get_current_user(request, db)
    user_id, now = str(user["_id"]), utcnow()
    if bool(body.plan) == bool(body.addon):
        raise HTTPException(422, "Choose one plan or one add-on")
    await refresh_regions(db)
    region = region_for(request, user, body.country)
    country = body.country.upper()
    await db.account_plans.update_one({"user_id": user_id}, {"$set": {"billing_country": country, "updated_at": now.isoformat()},
                                                            "$setOnInsert": {"user_id": user_id, "plan": "free", "created_at": now.isoformat()}}, upsert=True)
    doc = await db.account_plans.find_one({"user_id": user_id}) or {}
    current = effective_plan(doc, now)
    subscription = doc.get("dodo_subscription_id") if current != "free" and doc.get("dodo_status") in LIVE_STATUSES else None
    if body.addon:
        addon = ADDONS.get(body.addon)
        if not addon or addon["plan"] != current:
            raise HTTPException(409, "That add-on is not available on your plan")
    if body.plan and subscription and body.plan == current:
        raise HTTPException(409, "You are already on this plan. It renews automatically every month.")
    if not payments_ready():
        raise HTTPException(409, {"code": "payments_unavailable", "message": "Online payment is not switched on yet. Send a request and the SalesMars team will set up your plan."})

    if subscription:
        # The card is already on file: change the running subscription and charge the difference now.
        addons = [] if body.plan else [*(doc.get("addons") or []), body.addon]
        if any(item not in dodo_addons() for item in addons):
            raise HTTPException(409, "That add-on cannot be bought online yet. Send a request and the SalesMars team will add it.")
        plan = body.plan or current
        change = (await dodo("POST", f"/subscriptions/{subscription}/change-plan", json={
            "product_id": dodo_products()[plan], "quantity": 1, "proration_billing_mode": "prorated_immediately",
            "on_payment_failure": "prevent_change", "addons": addon_cart(addons), "metadata": {"user_id": user_id, "plan": plan}})).json()
        if (change or {}).get("payment_link"):
            return {"status": "redirect", "url": change["payment_link"]}
        await db.account_plans.update_one({"user_id": user_id}, {"$set": {"plan": plan, "addons": addons, "updated_at": now.isoformat()}})
        return {"status": "active", "plan": await plan_state(db, request, user)}

    if body.addon:
        raise HTTPException(409, "Add-ons need a running subscription. Choose your plan first.")
    coupon = None
    saved = doc.get("coupon") or {}
    if saved.get("code") and int(saved.get("months_left") or 0) > 0:
        try:
            found = await find_coupon(db, saved["code"], body.plan, region, now)
            if await ensure_dodo_discount(db, found):
                coupon = {"code": found["code"], "label": coupon_label(found), "months": found.get("months") or 1}
        except HTTPException:
            pass
    session = {"product_cart": [{"product_id": dodo_products()[body.plan], "quantity": 1}],
               "customer": {"email": user.get("email") or "", "name": user.get("name") or user.get("email") or ""},
               "return_url": app_url("/app/plans"), "metadata": {"user_id": user_id, "plan": body.plan}}
    if COUNTRY_REGION.get(country) or re.fullmatch(r"[A-Z]{2}", country) and country != "ZZ":
        session["billing_address"] = {"country": country}
    if coupon:
        session["discount_code"] = coupon["code"]   # Dodo checks the code and takes it off on its payment page
    created = (await dodo("POST", "/checkouts", json=session)).json()
    if not created.get("checkout_url"):
        raise HTTPException(502, "The payment page could not be opened. Try again.")
    price = plan_price(body.plan, region)
    await db.plan_orders.insert_one({"user_id": user_id, "kind": "plan", "item": body.plan, "region": region, "billing_country": country,
                                     "currency": REGIONS[region]["currency"], "amount": price, "coupon": coupon,
                                     "discount": discount_for(await db.coupons.find_one({"code": coupon["code"]}), price) if coupon else 0,
                                     "session_id": created.get("session_id"), "status": "created", "created_at": now.isoformat()})
    return {"status": "redirect", "url": created["checkout_url"]}


class SyncBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subscription_id: str = Field(pattern=r"^[A-Za-z0-9_-]{4,80}$")


@router.post("/dodo/sync")
async def sync_subscription(request: Request, body: SyncBody):
    """The customer is back from the payment page: read their subscription now instead of waiting for the webhook."""
    db = _db(request)
    user = await get_current_user(request, db)
    if payments_ready():
        try:
            data = (await dodo("GET", f"/subscriptions/{body.subscription_id}")).json()
            mine = str((data.get("metadata") or {}).get("user_id") or "") == str(user["_id"]) \
                or str((data.get("customer") or {}).get("email") or "").lower() == str(user.get("email") or "").lower()
            if mine:
                await apply_subscription(db, {**data, "metadata": {**(data.get("metadata") or {}), "user_id": str(user["_id"])}},
                                         "subscription.active" if data.get("status") in LIVE_STATUSES else "subscription.updated")
                await sync_account(db, str(user["_id"]), force=True)
        except HTTPException:
            pass  # the webhook will bring the plan in line
    return await plan_state(db, request, user)


async def handle_dodo_event(db, kind, data):
    if kind.startswith("subscription.") and data.get("subscription_id"):
        user_id = await apply_subscription(db, data, kind)
        # Read the account's payments as well, so the charge, its tax and the invoice appear even when the
        # Dodo webhook is not subscribed to payment events (or one of them is lost).
        if user_id:
            await sync_account(db, user_id, force=True)
    elif kind.startswith("payment.") and data.get("payment_id"):
        await record_payment(db, data)
    elif (kind.startswith("refund.") or kind.startswith("dispute.")) and data.get("payment_id"):
        # A refund or dispute changes what was paid: read the payment again with its refunds.
        try:
            await record_payment(db, (await dodo("GET", f"/payments/{data['payment_id']}")).json(), notify=False)
        except HTTPException:
            pass


@router.post("/dodo/webhook")
async def dodo_webhook(request: Request):
    """Dodo tells us when a subscription starts, renews, changes or stops. Each event is applied once."""
    raw = await request.body()
    if not webhook_valid(request.headers, raw):
        raise HTTPException(401, "Invalid signature")
    db = _db(request)
    try:
        await db.dodo_events.insert_one({"_id": request.headers["webhook-id"], "received_at": utcnow().isoformat()})
    except DuplicateKeyError:
        return {"ok": True, "duplicate": True}
    try:
        event = json.loads(raw)
    except ValueError:
        raise HTTPException(400, "Invalid body")
    try:
        await handle_dodo_event(db, str(event.get("type") or ""), event.get("data") or {})
    except Exception:
        # Forget the event so Dodo's retry is processed instead of being skipped as a duplicate.
        await db.dodo_events.delete_one({"_id": request.headers["webhook-id"]})
        raise
    return {"ok": True}


@router.post("/portal")
async def billing_portal(request: Request):
    """A link to Dodo's billing page: change the card, cancel, download invoices."""
    db = _db(request)
    user = await get_current_user(request, db)
    doc = await db.account_plans.find_one({"user_id": str(user["_id"])}) or {}
    if not doc.get("dodo_customer_id") or not dodo_key():
        raise HTTPException(409, "There is no subscription to manage yet")
    link = (await dodo("POST", f"/customers/{doc['dodo_customer_id']}/customer-portal/session", params={"return_url": app_url("/app/plans")})).json()
    return {"url": link.get("link")}


SUBSCRIPTION_TEXT = {"active": ("Active", "ok"), "on_hold": ("Payment failed", "error"), "past_due": ("Payment overdue", "error"),
                     "failed": ("Payment failed", "error"), "pending": ("Waiting for payment", "warn"), "paused": ("Paused", "muted"),
                     "cancelled": ("Cancelled", "muted"), "expired": ("Ended", "muted")}


def day_text(iso):
    try:
        return datetime.fromisoformat(str(iso)).strftime("%d %b %Y").lstrip("0")
    except ValueError:
        return ""


async def billing_state(db, user, now=None):
    """Everything the Billing page shows: the subscription, the card, the billing details and every payment."""
    now = now or utcnow()
    user_id = str(user["_id"])
    doc = await sync_account(db, user_id, now)
    payments = await db.plan_payments.find({"user_id": user_id}).sort("date", -1).to_list(100)
    plan = effective_plan(doc, now)
    subscription = None
    if doc.get("dodo_subscription_id"):
        status = doc.get("dodo_status") or ""
        text, tone = SUBSCRIPTION_TEXT.get(status, (status.replace("_", " ").title() or "Unknown", "muted"))
        if status == "active" and doc.get("cancel_at_period_end"):
            text, tone = f"Cancels on {day_text(doc.get('period_end'))}", "warn"
        paid = next((row for row in payments if row.get("status") == "paid" and row.get("subscription_id") == doc["dodo_subscription_id"]), None)
        coupon = doc.get("coupon") if (doc.get("coupon") or {}).get("code") and not doc["coupon"].get("pending") else None
        cycles = doc.get("discount_cycles_left")
        subscription = {
            "id": doc["dodo_subscription_id"], "status": status, "status_text": text, "tone": tone,
            "plan": doc.get("plan") or "", "plan_name": PLANS.get(doc.get("plan"), {}).get("name", ""),
            "started_at": doc.get("subscription_started_at") or doc.get("period_start"), "period_start": doc.get("period_start"),
            "period_end": doc.get("period_end"), "cancel_at_period_end": bool(doc.get("cancel_at_period_end")), "auto_renew": bool(doc.get("auto_renew")),
            "amount": {key: value for key, value in payment_out(paid).items() if key in ("total", "tax", "subtotal", "currency")} if paid else None,
            "coupon": {"code": coupon["code"], "label": coupon.get("label") or "", "cycles_left": cycles if cycles is not None else coupon.get("months_left")} if coupon else None,
            "can_manage": bool(doc.get("dodo_customer_id"))}
    granted = None
    if plan != "free" and not subscription:
        granted = {"plan": plan, "plan_name": PLANS[plan]["name"], "period_end": doc.get("period_end")}
    method = next((row.get("method") for row in payments if row.get("status") == "paid" and row.get("method")), None)
    details = doc.get("billing_details") or {}
    return {"payments_enabled": payments_ready(), "plan": {"id": plan, "name": PLANS[plan]["name"]},
            "subscription": subscription, "granted": granted, "payment_method": method,
            "billing": {"name": doc.get("billing_name") or user.get("name") or "", "email": doc.get("billing_email") or user.get("email") or "",
                        "country": details.get("country") or doc.get("billing_country") or "", "zipcode": details.get("zipcode") or ""},
            "payments": [payment_out(row) for row in payments]}


@router.get("/billing")
async def get_billing(request: Request):
    db = _db(request)
    user = await get_current_user(request, db)
    return await billing_state(db, user)


class CancelBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str = Field(default="", max_length=500)


async def running_subscription(db, user):
    doc = await db.account_plans.find_one({"user_id": str(user["_id"])}) or {}
    if not doc.get("dodo_subscription_id") or not dodo_key():
        raise HTTPException(409, "There is no subscription to change")
    return doc


@router.post("/subscription/cancel")
async def cancel_subscription(request: Request, body: CancelBody):
    """Stop the renewal. The plan keeps running until the end of the month already paid for."""
    db = _db(request)
    user = await get_current_user(request, db)
    doc = await running_subscription(db, user)
    data = (await dodo("PATCH", f"/subscriptions/{doc['dodo_subscription_id']}", json={"cancel_at_next_billing_date": True})).json()
    await apply_subscription(db, {**data, "metadata": {**(data.get("metadata") or {}), "user_id": str(user["_id"])}}, "subscription.updated")
    await db.account_plans.update_one({"_id": doc["_id"]}, {"$set": {"cancel_reason": body.reason.strip(), "cancel_requested_at": utcnow().isoformat()}})
    if body.reason.strip():
        send_email_background(REQUEST_EMAIL, "SalesMars: subscription cancelled", _base_email("Subscription cancelled", "Billing", detail_table(
            [("Name", user.get("name") or ""), ("Email", user.get("email") or ""), ("Plan", PLANS.get(doc.get("plan"), {}).get("name", "")),
             ("Ends on", day_text(doc.get("period_end"))), ("Reason", body.reason.strip())])))
    return await billing_state(db, user)


@router.post("/subscription/resume")
async def resume_subscription(request: Request):
    """Undo a cancellation before the month ends: the plan renews again as before."""
    db = _db(request)
    user = await get_current_user(request, db)
    doc = await running_subscription(db, user)
    if doc.get("dodo_status") not in LIVE_STATUSES:
        raise HTTPException(409, "This subscription has ended. Choose a plan again on the Plans page.")
    data = (await dodo("PATCH", f"/subscriptions/{doc['dodo_subscription_id']}", json={"cancel_at_next_billing_date": False})).json()
    await apply_subscription(db, {**data, "metadata": {**(data.get("metadata") or {}), "user_id": str(user["_id"])}}, "subscription.updated")
    return await billing_state(db, user)


@router.get("/invoices/{payment_id}/pdf")
async def invoice_pdf(payment_id: str, request: Request):
    db = _db(request)
    user = await get_current_user(request, db)
    if not re.fullmatch(r"[A-Za-z0-9_-]{4,80}", payment_id) or not await db.plan_payments.find_one({"user_id": str(user["_id"]), "payment_id": payment_id, "status": {"$in": ["paid", "refunded", "partly_refunded"]}}):
        raise HTTPException(404, "Invoice not found")
    pdf = await dodo("GET", f"/invoices/payments/{payment_id}")
    return Response(pdf.content, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="salesmars-{payment_id}.pdf"'})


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
    title = REQUEST_TITLES[body.kind]
    email_html = _base_email(title, "Plans", detail_table(rows))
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
        raise HTTPException(403, "Admin only")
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
            "payments_enabled": payments_ready()}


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
    if dodo_key() and body.kind != "percent":
        # The payment page applies the discount, and one fixed amount cannot fit every currency.
        raise HTTPException(422, "Online checkout takes percentage discounts only. Write the discount as a percentage, for example 30%.")
    existing = await db.coupons.find_one({"code": code}) or {}
    coupon = {**existing, **fields}
    await ensure_dodo_discount(db, coupon, save=False)   # create it on Dodo, or bring the Dodo copy in line
    if coupon.get("dodo_discount_id"):
        fields["dodo_discount_id"] = coupon["dodo_discount_id"]
    await db.coupons.update_one({"code": code}, {"$set": fields, "$setOnInsert": {"used": 0, "created_at": utcnow().isoformat(),
                                                                                "created_by": str(user["_id"])}}, upsert=True)
    return await db.coupons.find_one({"code": code}, {"_id": 0})


def dodo_discount_body(coupon, now=None):
    """Our coupon as a Dodo discount. A coupon that is off expires on Dodo now, so its code stops working there too."""
    products = [dodo_products()[plan] for plan in (coupon.get("plans") or PAID) if dodo_products().get(plan)]
    expires = coupon.get("expires_at") or None
    if not coupon.get("active", True):
        expires = (now or utcnow()).isoformat()
    return {"type": "percentage", "amount": int(round(float(coupon["value"]) * 100)), "code": coupon["code"], "name": coupon["code"],
            "subscription_cycles": int(coupon.get("months") or 1), "restricted_to": products,
            "usage_limit": coupon.get("max_uses") or None, "expires_at": expires}


async def ensure_dodo_discount(db, coupon, save=True):
    """Make sure the payment page knows this code with the same terms. Returns False when it cannot be used online."""
    if not dodo_key() or coupon.get("kind") != "percent":
        return False
    body = dodo_discount_body(coupon)
    if coupon.get("dodo_discount_id") and coupon["dodo_discount_id"] != "created":
        await dodo("PATCH", f"/discounts/{coupon['dodo_discount_id']}", json={key: value for key, value in body.items() if key != "code"})
    else:
        coupon["dodo_discount_id"] = (await dodo("POST", "/discounts", json={key: value for key, value in body.items() if value is not None})).json().get("discount_id")
        if save and coupon.get("dodo_discount_id"):
            await db.coupons.update_one({"code": coupon["code"]}, {"$set": {"dodo_discount_id": coupon["dodo_discount_id"]}})
    return bool(coupon.get("dodo_discount_id"))
