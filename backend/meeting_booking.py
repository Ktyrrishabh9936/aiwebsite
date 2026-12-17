"""Meeting booking pages: a visitor picks a date and a free time on the owner's website and the meeting is booked.

The owner sets a booking page (length, days and hours, buffer, notice, how far ahead, questions). Visitors see only
times that are free: inside those hours, not in the owner's Google Calendar busy times and not over a meeting SalesMars
already holds. Booking finds or creates the lead, saves a confirmed meeting in ``ai_ops_meetings`` and runs the same
booking path as meetings arranged on calls (calendar event with a Meet link, lead email / SMS, Meeting stage, reminders).

``free_slots`` and ``book_slot`` are also used by the website chatbot to book inside a chat.
"""
import asyncio
import logging
import re
import secrets
from datetime import date, datetime, time as dtime, timedelta, timezone
from zoneinfo import ZoneInfo

from bson import ObjectId
from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import Response

from crm import build_manual_lead, db_from, doc_out, ensure_crm_settings, require_workspace_access
from models import now_iso

logger = logging.getLogger("meeting_booking")
router = APIRouter(prefix="/workspaces/{ws_id}/booking-pages", dependencies=[Depends(require_workspace_access)], tags=["Meeting booking"])
public_router = APIRouter(tags=["Meeting booking (public)"])

KEY_PREFIX = "bk_"
MAX_PAGES = 20
MAX_RANGE_DAYS = 45
DURATIONS = (15, 20, 30, 45, 60, 90, 120)
HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
RATE_BOOK_PER_IP = 6        # bookings per minute from one address
RATE_SLOTS_PER_IP = 40      # availability reads per minute from one address (each may read the owner's calendar)
CUSTOM_TYPES = ("short", "long")

DEFAULT_QUESTIONS = {"email_required": False, "note_enabled": True, "note_label": "What would you like to discuss?", "custom": []}
DEFAULT_APPEARANCE = {"title": "Book a meeting", "description": "Pick a day and time that suits you. You will get a confirmation by email.",
                      "accent": "#FF5A1F", "theme": "light"}
DEFAULT_DEFAULTS = {"source_label": "Meeting booking", "tags": [], "trigger_ai_call": False}


def new_key():
    return KEY_PREFIX + secrets.token_urlsafe(18).replace("-", "").replace("_", "")[:24]


def utcnow():
    return datetime.now(timezone.utc)


def zone(name):
    try:
        return ZoneInfo(name or "UTC")
    except Exception:
        return ZoneInfo("UTC")


def minutes(text):
    hours, mins = str(text).split(":")
    return int(hours) * 60 + int(mins)


def text(value, limit):
    if isinstance(value, list):
        value = value[0] if value else ""
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


# ---------------------------------------------------------------- owner settings
def clean_page(body, current=None, ws=None):
    """Validate the owner's settings. ``current`` is the stored page (for partial updates)."""
    from ai_ops import settings_of
    base = current or {}
    ops = settings_of(ws or {})
    page = {}
    if "name" in body or not current:
        page["name"] = text(body.get("name") or base.get("name") or "Book a meeting", 80)
    if "status" in body:
        if body["status"] not in {"active", "paused"}:
            raise HTTPException(422, "Status must be active or paused")
        page["status"] = body["status"]
    if "duration_minutes" in body or not current:
        value = int(body.get("duration_minutes") or ops["meeting_duration_minutes"] or 30)
        if value not in DURATIONS:
            raise HTTPException(422, f"Meeting length must be one of {', '.join(map(str, DURATIONS))} minutes")
        page["duration_minutes"] = value
    if "days" in body or not current:
        days = body.get("days", ops["meeting_days"])
        if not isinstance(days, list) or not days or any(not isinstance(d, int) or d < 0 or d > 6 for d in days):
            raise HTTPException(422, "Choose at least one day (0 = Monday … 6 = Sunday)")
        page["days"] = sorted(set(days))
    if "hours" in body or not current:
        hours = body.get("hours") or ops["meeting_hours"]
        start, end = str((hours or {}).get("start", "")), str((hours or {}).get("end", ""))
        if not HHMM.match(start) or not HHMM.match(end) or minutes(end) <= minutes(start):
            raise HTTPException(422, "Hours need a start before the end, like 10:00 to 18:00")
        page["hours"] = {"start": start, "end": end}
    for key, low, high, default in (("buffer_minutes", 0, 120, 0), ("min_notice_hours", 0, 336, 4), ("max_days_ahead", 1, 90, 30)):
        if key in body or not current:
            try:
                value = int(body.get(key, default) if body.get(key) is not None else default)
            except (TypeError, ValueError):
                raise HTTPException(422, f"{key.replace('_', ' ').capitalize()} must be a number")
            if not low <= value <= high:
                raise HTTPException(422, f"{key.replace('_', ' ').capitalize()} must be between {low} and {high}")
            page[key] = value
    if "timezone" in body or not current:
        name = text(body.get("timezone") or ops["timezone"] or "Asia/Kolkata", 64)
        try:
            ZoneInfo(name)
        except Exception:
            raise HTTPException(422, "Unknown timezone")
        page["timezone"] = name
    if "default_country" in body or not current:
        page["default_country"] = text(body.get("default_country") or base.get("default_country") or "IN", 2).upper()
    if "questions" in body or not current:
        raw = body.get("questions") or {}
        custom = []
        for item in (raw.get("custom") or [])[:5]:
            label = text((item or {}).get("label"), 120)
            if not label:
                continue
            kind = item.get("type") if item.get("type") in CUSTOM_TYPES else "short"
            key = text(item.get("key"), 40) or f"q{len(custom) + 1}"
            custom.append({"key": re.sub(r"[^a-z0-9_]", "_", key.lower()), "label": label, "type": kind, "required": bool(item.get("required"))})
        page["questions"] = {"email_required": bool(raw.get("email_required", DEFAULT_QUESTIONS["email_required"])),
                             "note_enabled": bool(raw.get("note_enabled", DEFAULT_QUESTIONS["note_enabled"])),
                             "note_label": text(raw.get("note_label") or DEFAULT_QUESTIONS["note_label"], 120), "custom": custom}
    if "appearance" in body or not current:
        page["appearance"] = clean_appearance(body.get("appearance"), base.get("appearance"))
    if "defaults" in body or not current:
        raw = {**DEFAULT_DEFAULTS, **(base.get("defaults") or {}), **(body.get("defaults") or {})}
        tags = [text(tag, 40) for tag in (raw.get("tags") or []) if text(tag, 40)][:10]
        page["defaults"] = {"source_label": text(raw.get("source_label"), 60) or DEFAULT_DEFAULTS["source_label"], "tags": tags,
                            "trigger_ai_call": bool(raw.get("trigger_ai_call"))}
    return page


def clean_appearance(incoming, stored):
    """Heading, description and the shared embed theme (embed_theme.py). Old pages only had accent + light/dark."""
    from embed_theme import clean_theme, legacy_theme_name
    incoming = incoming if isinstance(incoming, dict) else {}
    stored = stored if isinstance(stored, dict) else {}
    raw = {**DEFAULT_APPEARANCE, **stored, **incoming}
    if not stored and "mode" not in incoming:
        stored = {"mode": "auto"}
    theme = clean_theme(incoming, stored, legacy_accent=stored.get("accent"), legacy_theme=stored.get("theme"))
    return {"title": text(raw.get("title"), 80) or DEFAULT_APPEARANCE["title"], "description": text(raw.get("description"), 300),
            **theme, "theme": legacy_theme_name(theme)}


def public_appearance(page):
    from embed_theme import clean_theme, legacy_theme_name
    stored = {**DEFAULT_APPEARANCE, **(page.get("appearance") or {})}
    theme = clean_theme(None, stored, legacy_accent=stored.get("accent"), legacy_theme=stored.get("theme"))
    return {"title": stored.get("title") or DEFAULT_APPEARANCE["title"], "description": stored.get("description") or "", **theme,
            "theme": legacy_theme_name(theme)}


NO_CALENDAR = "Connect Google Calendar first: it gives the free times, the Google Meet link and the calendar invite for each booking."


async def require_calendar(db, ws_id):
    from connectors import calendar_for
    if not await calendar_for(db, ws_id):
        raise HTTPException(409, NO_CALENDAR)


async def load_ws(db, ws_id):
    ws = await db.workspaces.find_one({"_id": ObjectId(ws_id)}) if ObjectId.is_valid(str(ws_id)) else None
    if not ws:
        raise HTTPException(404, "Workspace not found")
    return ws


async def owned_page(db, ws_id, page_id):
    page = await db.booking_pages.find_one({"_id": ObjectId(page_id), "workspace_id": ws_id}) if ObjectId.is_valid(page_id) else None
    if not page:
        raise HTTPException(404, "Booking page not found")
    return page


def page_out(page):
    out = doc_out(page)
    out["appearance"] = public_appearance(page)  # older pages only had accent + light/dark
    return out


@router.get("")
async def list_pages(ws_id: str, request: Request):
    from connectors import calendar_for
    db = db_from(request)
    pages = await db.booking_pages.find({"workspace_id": ws_id}).sort("created_at", 1).to_list(MAX_PAGES)
    return {"items": [page_out(page) for page in pages], "calendar_connected": bool(await calendar_for(db, ws_id))}


@router.post("")
async def create_page(ws_id: str, request: Request, body: dict = Body(default_factory=dict)):
    db = db_from(request)
    ws = await load_ws(db, ws_id)
    if await db.booking_pages.count_documents({"workspace_id": ws_id}) >= MAX_PAGES:
        raise HTTPException(409, f"A workspace can have up to {MAX_PAGES} booking pages")
    await require_calendar(db, ws_id)
    now = now_iso()
    page = {**clean_page(body, None, ws), "workspace_id": ws_id, "page_key": new_key(), "status": "active",
            "stats": {"bookings": 0, "last_booking_at": None}, "created_at": now, "updated_at": now}
    if body.get("status") in {"active", "paused"}:
        page["status"] = body["status"]
    await db.booking_pages.insert_one(page)
    return page_out(page)


@router.get("/{page_id}")
async def get_page(ws_id: str, page_id: str, request: Request):
    return page_out(await owned_page(db_from(request), ws_id, page_id))


@router.patch("/{page_id}")
async def update_page(ws_id: str, page_id: str, request: Request, body: dict = Body(default_factory=dict)):
    db = db_from(request)
    page = await owned_page(db, ws_id, page_id)
    if body.get("status") == "active" and page.get("status") != "active":
        await require_calendar(db, ws_id)
    changes = clean_page(body, page, await load_ws(db, ws_id))
    changes["updated_at"] = now_iso()
    await db.booking_pages.update_one({"_id": page["_id"]}, {"$set": changes})
    return page_out({**page, **changes})


@router.delete("/{page_id}")
async def delete_page(ws_id: str, page_id: str, request: Request):
    db = db_from(request)
    page = await owned_page(db, ws_id, page_id)
    await db.booking_pages.delete_one({"_id": page["_id"]})
    return {"ok": True}


@router.post("/{page_id}/rotate-key")
async def rotate_key(ws_id: str, page_id: str, request: Request):
    db = db_from(request)
    page = await owned_page(db, ws_id, page_id)
    key = new_key()
    await db.booking_pages.update_one({"_id": page["_id"]}, {"$set": {"page_key": key, "updated_at": now_iso()}})
    return page_out({**page, "page_key": key})


@router.get("/{page_id}/bookings")
async def list_bookings(ws_id: str, page_id: str, request: Request):
    db = db_from(request)
    page = await owned_page(db, ws_id, page_id)
    rows = await db.ai_ops_meetings.find({"workspace_id": ws_id, "booking_page_id": str(page["_id"])}).sort("created_at", -1).to_list(50)
    keep = ("lead_id", "lead_name", "lead_email", "lead_phone", "start", "duration_minutes", "status", "meeting_link", "topic", "answers",
            "calendar_error", "lead_notified", "created_at")
    return {"items": [{"id": str(row["_id"]), **{key: row.get(key) for key in keep}} for row in rows]}


# ---------------------------------------------------------------- availability
def page_settings(page):
    """The fields the slot maths needs, with defaults, from a booking page or a plain dict (the chatbot passes one)."""
    return {"duration_minutes": int(page.get("duration_minutes") or 30), "days": list(page.get("days") or [0, 1, 2, 3, 4]),
            "hours": page.get("hours") or {"start": "10:00", "end": "18:00"}, "buffer_minutes": int(page.get("buffer_minutes") or 0),
            "min_notice_hours": int(page.get("min_notice_hours") if page.get("min_notice_hours") is not None else 4),
            "max_days_ahead": int(page.get("max_days_ahead") or 30), "timezone": page.get("timezone") or "UTC"}


def step_of(duration):
    return 15 if duration < 30 else 30


def compute_slots(settings, busy, now, start, end):
    """Free start times (aware UTC datetimes) between ``start`` and ``end``.

    A time is free when it starts on the step grid inside the day's hours on a chosen weekday, ends by the end of the
    hours, is at least ``min_notice_hours`` from now, is within ``max_days_ahead`` and neither it nor its buffer
    touches a busy period.
    """
    tz = zone(settings["timezone"])
    duration = timedelta(minutes=settings["duration_minutes"])
    buffer = timedelta(minutes=settings["buffer_minutes"])
    step = step_of(settings["duration_minutes"])
    earliest = max(start, now + timedelta(hours=settings["min_notice_hours"]))
    latest_day = (now.astimezone(tz) + timedelta(days=settings["max_days_ahead"])).date()
    open_at, close_at = minutes(settings["hours"]["start"]), minutes(settings["hours"]["end"])
    day = start.astimezone(tz).date()
    last_day = min(end.astimezone(tz).date(), latest_day)
    slots = []
    while day <= last_day:
        if day.weekday() in settings["days"]:
            begin = open_at
            while begin + settings["duration_minutes"] <= close_at:
                local = datetime.combine(day, dtime(begin // 60, begin % 60), tzinfo=tz)
                moment = local.astimezone(timezone.utc)
                # A local time that does not exist (clock moved forward) comes back changed: skip it.
                if moment.astimezone(tz).replace(tzinfo=None) == local.replace(tzinfo=None) and earliest <= moment < end:
                    finish = moment + duration
                    if not any(moment - buffer < b_end and finish + buffer > b_start for b_start, b_end in busy):
                        slots.append(moment)
                begin += step
        day += timedelta(days=1)
    return slots


async def busy_between(db, ws_id, start, end):
    """Owner calendar busy times plus meetings SalesMars already holds. Returns (busy, calendar was read, calendar connected)."""
    from ai_ops_meetings import busy_times
    from connectors import calendar_for
    calendar = await calendar_for(db, ws_id)
    busy, read = await busy_times(db, ws_id, calendar, start - timedelta(hours=12), end + timedelta(hours=12))
    return busy, read, bool(calendar)


async def free_slots(db, ws, page, start, end, now=None):
    """Free meeting times for a booking page (or a settings dict with the same keys) between two aware datetimes.

    Returns {"slots": [ISO UTC text], "timezone", "duration_minutes", "calendar_checked", "calendar_connected"}.
    """
    now = now or utcnow()
    settings = page_settings(page)
    start, end = start.astimezone(timezone.utc), end.astimezone(timezone.utc)
    if end <= start:
        return {"slots": [], "timezone": settings["timezone"], "duration_minutes": settings["duration_minutes"], "calendar_checked": False,
                "calendar_connected": False}
    end = min(end, start + timedelta(days=MAX_RANGE_DAYS))
    busy, read, connected = await busy_between(db, str(ws["_id"]), max(start, now), end)
    slots = compute_slots(settings, busy, now, start, end)
    return {"slots": [slot.isoformat() for slot in slots], "timezone": settings["timezone"], "duration_minutes": settings["duration_minutes"],
            "calendar_checked": read, "calendar_connected": connected}


# ---------------------------------------------------------------- booking
async def find_lead(db, ws_id, phone, email):
    matches = [{"phone": phone}, {"field_values.phone": phone}] if phone else []
    if email:
        matches += [{"email": email}, {"field_values.email": email}]
    if not matches:
        return None
    return await db.crm_leads.find_one({"workspace_id": ws_id, "deleted_at": None, "is_test_lead": {"$ne": True}, "$or": matches},
                                       sort=[("created_at", -1)])


def clean_contact(page, contact):
    """Check the visitor's details against the page's questions. Raises 422 with per-field errors."""
    from lead_forms import to_e164
    questions = {**DEFAULT_QUESTIONS, **(page.get("questions") or {})}
    errors = {}
    name = text(contact.get("name") or contact.get("full_name"), 120)
    email = text(contact.get("email"), 200).lower()
    country = text(contact.get("country_code") or contact.get("country"), 8) or page.get("default_country") or "IN"
    phone = to_e164(contact.get("phone"), country)
    note = str(contact.get("note") or "").strip()[:2000]
    if not name:
        errors["name"] = "Please enter your name"
    if not phone:
        errors["phone"] = "Please enter a valid phone number with country code"
    if questions.get("email_required") and not email:
        errors["email"] = "Please enter your email"
    elif email and not EMAIL_RE.match(email):
        errors["email"] = "Please enter a valid email"
    given = contact.get("answers") if isinstance(contact.get("answers"), dict) else {}
    answers = []
    for item in questions.get("custom") or []:
        value = str(given.get(item["key"]) or "").strip()[:1000]
        if item.get("required") and not value:
            errors[item["key"]] = f"Please answer: {item['label']}"
        if value:
            answers.append({"key": item["key"], "label": item["label"], "answer": value})
    if errors:
        raise HTTPException(422, {"message": "Please check the highlighted fields.", "errors": errors})
    utm = contact.get("utm") if isinstance(contact.get("utm"), dict) else {}
    utm = {key: text(value, 200) for key, value in utm.items() if key in {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"} and text(value, 200)}
    return {"name": name, "email": email, "phone": phone, "note": note if questions.get("note_enabled", True) or contact.get("note") else "",
            "answers": answers, "utm": utm, "page_url": text(contact.get("page_url"), 500), "visitor_timezone": text(contact.get("timezone"), 64)}


async def upsert_lead(db, ws_id, page, person, start_text, via, now):
    """The existing lead for this phone/email, updated, or a new one. Returns (lead, created)."""
    defaults = {**DEFAULT_DEFAULTS, **(page.get("defaults") or {})}
    label = f"Booked a meeting for {start_text}" + (f" via “{page.get('name')}”" if page.get("name") else "")
    entry = {"type": "meeting_booked", "label": label, "detail": person["note"][:500], "created_at": now}
    lead = await find_lead(db, ws_id, person["phone"], person["email"])
    if lead:
        updates = {"updated_at": now}
        values = lead.get("field_values") or {}
        if person["email"] and not (values.get("email") or lead.get("email")):
            updates.update({"field_values.email": person["email"], "email": person["email"]})
        if person["utm"]:
            updates["utm_last_touch"] = person["utm"]
        await db.crm_leads.update_one({"_id": lead["_id"]}, {"$set": updates, "$push": {"timeline": entry}})
        return {**lead, **{k: v for k, v in updates.items() if "." not in k}}, False
    settings = await ensure_crm_settings(db, ws_id)
    relaxed = {**settings, "fields": [{**field, "required": False} for field in settings.get("fields", [])]}
    values = {"phone": person["phone"], "full_name": person["name"], "email": person["email"], "source": defaults["source_label"]}
    if person["note"] and any(field.get("key") == "requirement" for field in settings.get("fields", [])):
        values["requirement"] = person["note"]
    trigger = bool(defaults.get("trigger_ai_call"))
    lead = build_manual_lead(ws_id, {"field_values": {k: v for k, v in values.items() if v}, "trigger_ai_call": trigger,
                                     "status": "new", "tags": defaults.get("tags") or []}, relaxed)
    lead.update({"workflow_kind": "booking_page" if via == "booking_page" else via, "source": "booking" if via == "booking_page" else via,
                 "sheet_row_key": f"booking:{lead['_id']}", "booking_page_id": str(page.get("_id") or ""), "utm": person["utm"] or None,
                 "landing_page_url": person["page_url"],
                 "timeline": [{"type": "created", "label": f"Lead created from a meeting booking" + (f" (“{page.get('name')}”)" if page.get("name") else ""), "created_at": now}, entry]})
    await db.crm_leads.insert_one(lead)
    try:
        from automations import on_lead_event
        await on_lead_event(db, ws_id, str(lead["_id"]), "created")
    except Exception:
        logger.warning("booking_automation_event_failed lead=%s", lead["_id"], exc_info=True)
    if trigger:
        try:
            from plivo_calls import schedule_first_qualification_call
            await schedule_first_qualification_call(db, ws_id, str(lead["_id"]))
        except Exception:
            logger.warning("booking_ai_call_failed lead=%s", lead["_id"], exc_info=True)
    return lead, True


async def tell_owner(db, ws, page, meeting, created):
    """App notification, web push and an email to the owner. Never raises."""
    from ai_ops import owner_email, settings_of
    from ai_ops_emails import simple_email, when_text
    from connectors import send_workspace_email
    from notifications_store import add_notification
    ws_id = str(ws["_id"])
    when = when_text(meeting["start"], page_settings(page)["timezone"])
    title = f"Meeting booked: {meeting['lead_name']}"
    body = f"{meeting['lead_name']} booked {when}" + (f" through “{page.get('name')}”." if page.get("name") else ".")
    link = f"/app/w/{ws_id}/leads/{meeting['lead_id']}"
    try:
        await add_notification(db, {"workspace_id": ws_id, "kind": "success", "title": title, "body": body, "read": False, "created_at": now_iso(), "url": link})
    except Exception:
        logger.warning("booking_notification_failed workspace=%s", ws_id, exc_info=True)
    try:
        from push_notifications import configured, send_push
        if configured():
            subs = await db.push_subscriptions.find({"workspace_ids": ws_id, "active": True}).to_list(20)
            payload = {"title": title, "body": body, "tag": f"booking-{meeting['_id']}", "url": link}
            await asyncio.wait_for(asyncio.gather(*(send_push(s["subscription"], payload) for s in subs), return_exceptions=True), timeout=8)
    except Exception:
        logger.warning("booking_push_failed workspace=%s", ws_id, exc_info=True)
    try:
        recipient = await owner_email(db, ws, settings_of(ws))
        if recipient:
            from mailer import frontend_url
            lines = [body, f"Phone: {meeting.get('lead_phone') or '—'}" + (f" · Email: {meeting['lead_email']}" if meeting.get("lead_email") else "")]
            if meeting.get("topic"):
                lines.append(f"They want to discuss: {meeting['topic']}")
            for answer in meeting.get("answers") or []:
                lines.append(f"{answer['label']}: {answer['answer']}")
            lines.append(f"Video link: {meeting['meeting_link']}" if meeting.get("meeting_link") else
                         "No video link was created (Google Calendar is not connected or the event could not be saved).")
            lines.append("This is a new lead." if created else "This person was already a lead; the meeting was added to their record.")
            await send_workspace_email(db, ws, recipient, title, simple_email("A meeting was booked", "Meeting booking", lines, "Open the lead", f"{frontend_url()}{link}"),
                                       to_owner=True)
    except Exception:
        logger.warning("booking_owner_email_failed workspace=%s", ws_id, exc_info=True)


async def book_slot(db, ws, page, start, contact, now=None, via="booking_page"):
    """Book ``start`` (aware datetime) for a visitor. ``contact``: name, phone, email, country_code, note, answers{key: text},
    utm{…}, page_url, timezone. ``via`` is "booking_page" or e.g. "website_chat" (kept on the lead and meeting).

    Raises HTTPException 422 (bad details / not an open time) or 409 (the time was just taken).
    Returns {"meeting_id", "lead_id", "lead_created", "start", "end", "meeting_link", "timezone", "duration_minutes"}.
    """
    from ai_ops import parse, stable_id
    from ai_ops_emails import when_text
    from ai_ops_meetings import book, lead_details, meeting_progress
    from connectors import calendar_for
    now = now or utcnow()
    ws_id = str(ws["_id"])
    settings = page_settings(page)
    start = parse(start) if not isinstance(start, datetime) else start.astimezone(timezone.utc)
    if not start:
        raise HTTPException(422, "Choose a time")
    person = clean_contact(page, contact or {})
    window = await free_slots(db, ws, page, start - timedelta(minutes=1), start + timedelta(minutes=1), now)
    if start.isoformat() not in window["slots"]:
        raise HTTPException(409, "That time is no longer free. Please pick another time.")
    # One booking per time: the meeting id is fixed by the page, the time and how many bookings at that time were cancelled.
    cancelled = await db.ai_ops_meetings.count_documents({"workspace_id": ws_id, "start": start.isoformat(), "status": "cancelled", "source": {"$in": ["booking_page", via]}})
    meeting_id = stable_id("booking", ws_id, start.isoformat(), cancelled)
    stamp = now.isoformat()
    claimed = await db.ai_ops_meetings.update_one({"_id": meeting_id}, {"$setOnInsert": {
        "workspace_id": ws_id, "status": "booking", "start": start.isoformat(), "duration_minutes": settings["duration_minutes"],
        "source": via, "created_at": stamp, "updated_at": stamp}}, upsert=True)
    if not claimed.upserted_id:
        raise HTTPException(409, "That time was just booked by someone else. Please pick another time.")
    try:
        start_text = when_text(start, settings["timezone"])
        lead, created = await upsert_lead(db, ws_id, page, person, start_text, via, stamp)
        lead_id = str(lead["_id"])
        topic = person["note"][:200]
        meeting = {"_id": meeting_id, "workspace_id": ws_id, "lead_id": lead_id, "lead_name": person["name"], "lead_email": person["email"],
                   "lead_phone": person["phone"], "requested_text": topic, "topic": topic, "requested_start": start.isoformat(),
                   "options": [start.isoformat()], "start": start.isoformat(), "duration_minutes": settings["duration_minutes"],
                   "status": "confirmed", "slot_note": "", "mode": via, "calendar_checked": window["calendar_checked"], "lead_notified": False,
                   "source": via, "booking_page_id": str(page.get("_id") or ""), "booking_page_name": page.get("name") or "", "answers": person["answers"],
                   "visitor_timezone": person["visitor_timezone"], "lead_confirmed": True, **await lead_details(db, ws_id, lead),
                   "history": [{"at": stamp, "by": "the lead, on the booking page" if via == "booking_page" else f"the lead, via {via.replace('_', ' ')}",
                                "event": "booked", "start": start.isoformat()}],
                   "created_at": stamp, "updated_at": stamp, "confirmed_at": stamp, "reminder_sent_at": None, "after_done_at": None}
        calendar = await calendar_for(db, ws_id)
        updates = await book(db, ws, meeting, calendar, "booked")
        meeting.update(updates)
        await db.ai_ops_meetings.update_one({"_id": meeting_id}, {"$set": {k: v for k, v in meeting.items() if k != "_id"}})
        await meeting_progress(db, ws_id, lead, booked=True)
        said = ([f"They want to discuss: {person['note']}"] if person["note"] else []) + [f"{a['label']}: {a['answer']}" for a in person["answers"]]
        if said:
            from ai_ops import add_lead_note
            await add_lead_note(db, ws_id, lead_id, "From the meeting booking: " + " · ".join(said), "Meeting booking details")
    except Exception:
        await db.ai_ops_meetings.delete_one({"_id": meeting_id, "status": "booking"})
        raise
    if page.get("_id"):
        await db.booking_pages.update_one({"_id": page["_id"]}, {"$inc": {"stats.bookings": 1}, "$set": {"stats.last_booking_at": stamp}})
    await tell_owner(db, ws, page, meeting, created)
    end = start + timedelta(minutes=settings["duration_minutes"])
    return {"meeting_id": str(meeting_id), "lead_id": lead_id, "lead_created": created, "start": start.isoformat(), "end": end.isoformat(),
            "meeting_link": meeting.get("meeting_link") or "", "timezone": settings["timezone"], "duration_minutes": settings["duration_minutes"]}


# ---------------------------------------------------------------- public endpoints
async def public_page(db, key):
    if not key or not key.startswith(KEY_PREFIX):
        raise HTTPException(404, "Booking page not found")
    page = await db.booking_pages.find_one({"page_key": key})
    if not page:
        raise HTTPException(404, "Booking page not found")
    return page


async def limit(db, key, cap):
    stamp = utcnow()
    row = await db.lead_form_rate.find_one_and_update({"_id": f"{key}:{stamp.strftime('%Y%m%d%H%M')}"},
                                                      {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": stamp + timedelta(minutes=5)}},
                                                      upsert=True, return_document=True)
    if (row or {}).get("count", 0) > cap:
        raise HTTPException(429, "Too many requests. Please wait a minute and try again.")


def public_config(page, ws):
    from countries import BY_ISO, COUNTRIES
    settings = page_settings(page)
    return {"name": page.get("name"), "status": page.get("status"), "business": ws.get("name") or "", "duration_minutes": settings["duration_minutes"],
            "timezone": settings["timezone"], "max_days_ahead": settings["max_days_ahead"], "min_notice_hours": settings["min_notice_hours"],
            "days": settings["days"], "questions": {**DEFAULT_QUESTIONS, **(page.get("questions") or {})},
            "appearance": public_appearance(page), "default_country": page.get("default_country") or "IN",
            "countries": [BY_ISO[iso] for iso, _, _ in COUNTRIES]}


def parse_moment(value, name):
    from ai_ops import parse
    moment = parse(value)
    if not moment:
        raise HTTPException(422, f"{name} must be a date and time with a timezone")
    return moment


@public_router.get("/public/booking/{key}")
async def get_public_booking(key: str, request: Request):
    db = db_from(request)
    page = await public_page(db, key)
    return public_config(page, await load_ws(db, page["workspace_id"]))


@public_router.get("/public/booking/{key}/slots")
async def get_public_slots(key: str, request: Request, start: str = "", end: str = "", month: str = ""):
    """Free times between ``start`` and ``end`` (ISO instants), or for ``month`` (YYYY-MM, in the page's timezone)."""
    from lead_forms import client_ip
    db = db_from(request)
    page = await public_page(db, key)
    await limit(db, f"bkslots:{page['_id']}:{client_ip(request)}", RATE_SLOTS_PER_IP)
    if page.get("status") != "active":
        return {"slots": [], "timezone": page_settings(page)["timezone"], "duration_minutes": page_settings(page)["duration_minutes"], "paused": True}
    now = utcnow()
    if month:
        match = re.match(r"^(\d{4})-(\d{2})$", month)
        if not match or not 1 <= int(match.group(2)) <= 12:
            raise HTTPException(422, "Month must look like 2026-12")
        tz = zone(page_settings(page)["timezone"])
        first = date(int(match.group(1)), int(match.group(2)), 1)
        after = date(first.year + (first.month == 12), first.month % 12 + 1, 1)
        begin, finish = datetime.combine(first, dtime(0), tzinfo=tz), datetime.combine(after, dtime(0), tzinfo=tz)
    else:
        begin, finish = (parse_moment(start, "start") if start else now), (parse_moment(end, "end") if end else now + timedelta(days=31))
    if (finish - begin).days > MAX_RANGE_DAYS:
        raise HTTPException(422, f"Ask for at most {MAX_RANGE_DAYS} days at a time")
    result = await free_slots(db, await load_ws(db, page["workspace_id"]), page, max(begin, now), finish, now)
    result.pop("calendar_connected", None)
    return result


@public_router.post("/public/booking/{key}/book")
async def post_public_booking(key: str, request: Request):
    from lead_forms import client_ip, read_payload
    db = db_from(request)
    page = await public_page(db, key)
    if page.get("status") != "active":
        raise HTTPException(409, "This booking page is not taking bookings right now")
    await limit(db, f"bkbook:{page['_id']}:{client_ip(request)}", RATE_BOOK_PER_IP)
    payload, _ = await read_payload(request)
    if text(payload.get("_hp") or payload.get("_gotcha"), 200):
        return {"ok": True, "start": text(payload.get("start"), 40), "end": "", "meeting_link": ""}  # honeypot: pretend success, book nothing
    ws = await load_ws(db, page["workspace_id"])
    result = await book_slot(db, ws, page, parse_moment(payload.get("start"), "start"), payload)
    return {"ok": True, "start": result["start"], "end": result["end"], "meeting_link": result["meeting_link"], "timezone": result["timezone"],
            "duration_minutes": result["duration_minutes"], "business": ws.get("name") or ""}


RATE_CHAT_PER_IP = 20      # chat messages per minute from one address


@public_router.post("/public/booking/{key}/chat")
async def post_public_booking_chat(key: str, request: Request):
    """"Book by chat": one visitor message in, the assistant's reply out ({reply, slots?, booked?, ask?}).

    The conversation itself is run by the website chat engine (``website_chat.booking_chat_turn``), which books through
    ``free_slots`` / ``book_slot`` above.
    """
    from lead_forms import client_ip, read_payload
    db = db_from(request)
    page = await public_page(db, key)
    if page.get("status") != "active":
        raise HTTPException(409, "This booking page is not taking bookings right now")
    await limit(db, f"bkchat:{page['_id']}:{client_ip(request)}", RATE_CHAT_PER_IP)
    payload, _ = await read_payload(request)
    session_id, message = text(payload.get("session_id"), 80), str(payload.get("message") or "").strip()[:2000]
    if not session_id or not message:
        raise HTTPException(422, "Send a session_id and a message")
    try:
        from website_chat import booking_chat_turn
    except ImportError:
        raise HTTPException(503, "Chat booking is being set up")
    ws = await load_ws(db, page["workspace_id"])
    return await booking_chat_turn(db, ws, page, session_id, message, request)


BOOKING_JS = r"""
(function(){
  var APP = "__APP__";
  var KEYS = ["utm_source","utm_medium","utm_campaign","utm_term","utm_content","gclid","fbclid"];
  var frames = [];
__HOST_LOOK__
  function setup(box){
    if (box.__smBooking) return; box.__smBooking = true;
    var key = box.getAttribute("data-salesmars-booking"); if (!key) return;
    var url = new URL(APP + "/book/" + encodeURIComponent(key)), query = new URLSearchParams(location.search);
    KEYS.forEach(function(name){ var value = query.get(name); if (value) url.searchParams.set(name, value); });
    url.searchParams.set("embed", "1");
    url.searchParams.set("page_url", location.href);
    smAddLook(url, box);
    var frame = document.createElement("iframe");
    frame.src = url.toString(); frame.title = box.getAttribute("data-title") || "Book a meeting"; frame.loading = "lazy";
    frame.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    frame.style.cssText = "width:100%;min-height:560px;border:0;display:block;background:transparent";
    // The box can shrink to its content inside a centred flex or grid parent, which squeezed the
    // booking page into a narrow strip on phones. Give it the full width unless the site set one.
    if (!box.style.width) box.style.width = "100%";
    if (!box.style.maxWidth) box.style.maxWidth = "100%";
    frame.__smOrigin = url.origin; box.innerHTML = ""; box.appendChild(frame); frames.push(frame);
  }
  function boot(){ Array.prototype.forEach.call(document.querySelectorAll("[data-salesmars-booking]"), setup); }
  window.addEventListener("message", function(event){
    var data = event.data || {}; if (data.type !== "salesmars:booking-resize" && data.type !== "salesmars:booked") return;
    frames.forEach(function(frame){
      if (event.source !== frame.contentWindow || event.origin !== frame.__smOrigin) return;
      if (data.type === "salesmars:booked") { try { frame.parentNode.dispatchEvent(new CustomEvent("salesmars:booked", {bubbles: true, detail: data.booking || {}})); } catch(e) {} return; }
      var height = Math.max(420, Math.min(1800, Number(data.height) || 0)); if (height) frame.style.height = height + "px";
    });
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  try { new MutationObserver(boot).observe(document.documentElement, {childList: true, subtree: true}); } catch(e) {}
})();
"""


@public_router.get("/embed/booking.js")
async def embed_booking_js(request: Request):
    from mailer import frontend_url
    from embed_theme import HOST_LOOK_JS
    return Response(BOOKING_JS.replace("__APP__", frontend_url()).replace("__HOST_LOOK__", HOST_LOOK_JS), media_type="application/javascript",
                    headers={"Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*"})
