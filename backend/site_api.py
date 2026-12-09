"""Public API for the SalesMars landing site: live demo call, demo activity, done-for-you setup requests.

Ported from the landing site's Next.js routes (app/api/demo/*, app/api/setup-request) with the same
request and response shapes. Differences, all for running on Lambda:
- rate limits live in MongoDB (``site_rate_limits``), not in one instance's memory;
- the setup request also emails the team (SETUP_REQUEST_TO), which the site had left to do.

Env: LEADS_WEBHOOK_URL, LEADS_WEBHOOK_SECRET (Google Sheet web app, see the site's scripts/leads-sheet.gs),
RETELL_API_KEY, RETELL_AGENT_ID, RETELL_FROM_NUMBER (live demo call; unset = sample call),
TURNSTILE_SECRET_KEY (bot check; unset = skipped), SETUP_REQUEST_TO (team inbox for setup requests).
"""

import json
import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/site", tags=["site"])

E164 = re.compile(r"^\+[1-9]\d{7,14}$")
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
CALL_ID = re.compile(r"^[A-Za-z0-9_-]{5,100}$")
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)
RETELL_API = "https://api.retellai.com/v2"
NO_CONNECT = {"dial_busy", "dial_no_answer", "dial_failed", "invalid_destination", "network_blocked", "user_declined",
              "marked_as_spam", "voicemail_reached"}


def _db(request):
    return request.app.state.db


def client_ip(request):
    """The visitor's address: Cloudflare's header first, then the first forwarded address."""
    raw = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for") or ""
    return raw.split(",")[0].strip() or (request.client.host if request.client else "") or "unknown"


async def allow(db, key, limit, window, now=None):
    """Sliding-window limit shared by every Lambda instance. True when allowed (and the hit is recorded)."""
    now = now or datetime.now(timezone.utc)
    recent = await db.site_rate_limits.count_documents({"key": key, "at": {"$gt": now - window}})
    if recent >= limit:
        return False
    # expires_at feeds a TTL index (migrate_runtime.py), so old hits clean themselves up.
    await db.site_rate_limits.insert_one({"key": key, "at": now, "expires_at": now + window})
    return True


async def verify_turnstile(token, ip):
    """Cloudflare Turnstile. Allowed when TURNSTILE_SECRET_KEY is not set."""
    secret = os.environ.get("TURNSTILE_SECRET_KEY", "")
    if not secret:
        return True
    if not token:
        return False
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            res = await client.post("https://challenges.cloudflare.com/turnstile/v0/siteverify",
                                    data={"secret": secret, "response": token, "remoteip": ip})
        return (res.json() or {}).get("success") is True
    except Exception:
        return False


def clean_activity(value):
    """Untrusted browser activity: a bounded number of seconds and a short list of short strings."""
    data = value if isinstance(value, dict) else {}
    try:
        seconds = round(float(data.get("seconds") or 0))
    except (TypeError, ValueError):
        seconds = 0
    seconds = min(max(seconds, 0), 86400)
    explored = data.get("explored")
    explored = [str(item)[:80] for item in explored[:60]] if isinstance(explored, list) else []
    return {"seconds": seconds, "explored": explored}


async def to_sheet(payload):
    """Posts to the Google Sheet web app. Never raises: a sheet outage must not block the demo."""
    url = os.environ.get("LEADS_WEBHOOK_URL", "")
    if not url:
        return
    try:
        # Apps Script answers with a redirect to the result, so redirects are followed.
        async with httpx.AsyncClient(timeout=8, follow_redirects=True) as client:
            res = await client.post(url, json={**payload, "secret": os.environ.get("LEADS_WEBHOOK_SECRET", "")})
        if res.status_code >= 400:
            logger.error("[lead] sheet responded %s", res.status_code)
    except Exception as exc:
        logger.error("[lead] sheet post failed: %s", type(exc).__name__)


async def save_lead(lead):
    lead_id = str(uuid.uuid4())
    logger.info("[lead] %s %s", lead_id, lead.get("source"))
    await to_sheet({"kind": "lead", "id": lead_id, "at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), **lead})
    return lead_id


async def update_lead(lead_id, update):
    await to_sheet({"kind": "update", "id": lead_id, **update})


# ---------------------------------------------------------------- Retell
def retell_from_number():
    """Retell wants strict E.164; people often paste "+1 (555) 123-4567"."""
    return re.sub(r"[^\d+]", "", os.environ.get("RETELL_FROM_NUMBER", ""))


def retell_configured():
    return bool(os.environ.get("RETELL_API_KEY") and os.environ.get("RETELL_FROM_NUMBER") and os.environ.get("RETELL_AGENT_ID"))


async def retell(path, body=None):
    headers = {"Authorization": f"Bearer {os.environ.get('RETELL_API_KEY', '')}", "Content-Type": "application/json"}
    async with httpx.AsyncClient(timeout=10) as client:
        res = await (client.post(f"{RETELL_API}{path}", headers=headers, json=body) if body is not None
                     else client.get(f"{RETELL_API}{path}", headers=headers))
    if res.status_code >= 400:
        raise RuntimeError(f"Retell {path} failed: {res.status_code} {res.text[:300]}")
    return res.json()


async def create_demo_call(to, email, requirement, lead_id):
    call = await retell("/create-phone-call", {
        "from_number": retell_from_number(),
        "to_number": to,
        "override_agent_id": os.environ.get("RETELL_AGENT_ID"),
        # Available in the agent prompt as {{requirement}} and {{email}}.
        "retell_llm_dynamic_variables": {"requirement": requirement or "General enquiry", "email": email},
        "metadata": {"source": "Landing live demo", "lead_id": lead_id},
        "idempotency_key": f"demo_{lead_id}",
    })
    return call["call_id"]


def _text(value):
    return None if value is None or value == "" else str(value)


def _bool(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return bool(re.fullmatch(r"true|yes", value, re.I))
    return None


async def get_demo_call(call_id):
    """Status, transcript so far and, after the call, the post-call analysis set up on the Retell agent."""
    from urllib.parse import quote
    call = await retell(f"/get-call/{quote(call_id, safe='')}")
    raw, reason = call.get("call_status"), call.get("disconnection_reason")
    status = ("ringing" if raw == "registered" else "in_call" if raw == "ongoing"
              else ("failed" if reason and reason in NO_CONNECT else "ended") if raw == "ended" else "failed")
    lines = [{"who": "rova" if line.get("role") == "agent" else "you", "text": line["content"].strip()}
             for line in call.get("transcript_object") or [] if str(line.get("content") or "").strip()]
    analysis = call.get("call_analysis")
    data = (analysis or {}).get("custom_analysis_data") or {}
    qualification = {
        "business": _text(data.get("business")),
        "monthlyLeads": _text(data.get("monthly_leads")),
        "conversion": _text(data.get("conversion_rate")),
        "interested": _bool(data.get("interested")),
        "meetingBooked": _bool(data.get("meeting_booked")) is True,
        "meetingTime": _text(data.get("meeting_time")),
        "summary": _text(analysis.get("call_summary")),
    } if status == "ended" and analysis else None
    return {"status": status, "lines": lines, "qualification": qualification}


# ---------------------------------------------------------------- routes
async def _json_body(request):
    try:
        body = json.loads(await request.body())
    except (ValueError, UnicodeDecodeError):
        return None
    return body if isinstance(body, dict) else None


def _bad(error, status=400):
    return JSONResponse({"ok": False, "error": error}, status_code=status)


@router.post("/demo/start")
async def demo_start(request: Request):
    body = await _json_body(request)
    if body is None:
        return _bad("Invalid request.")
    phone = str(body.get("phone") or "").strip()
    email = str(body.get("email") or "").strip()
    requirement = str(body.get("requirement") or "").strip()[:500]
    # Honeypot filled: pretend success so bots learn nothing; place no call.
    if str(body.get("website") or ""):
        return {"ok": True, "simulated": True}
    if not E164.match(phone):
        return _bad("Enter a valid phone number.")
    if not EMAIL.match(email):
        return _bad("Enter a valid email.")
    if body.get("consent") is not True:
        return _bad("Consent is required for the demo call.")
    ip = client_ip(request)
    if not await verify_turnstile(str(body.get("turnstileToken") or ""), ip):
        return _bad("Please complete the security check.")
    db = _db(request)
    if not await allow(db, f"demo:ip:{ip}", 3, HOUR):
        return _bad("Too many demos from your network. Try again in an hour.", 429)
    if not await allow(db, f"demo:phone:{phone}", 1, DAY):
        return _bad("This number already had a demo today. Try again tomorrow.", 429)

    lead_id = await save_lead({"phone": phone, "email": email, "requirement": requirement, "source": "Landing live demo",
                               "meta": {"consent": True, "consentAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                                        **clean_activity(body.get("activity"))}})
    # Real call through Retell AI when configured; otherwise the demo runs with a sample call.
    if retell_configured():
        try:
            call_id = await create_demo_call(phone, email, requirement, lead_id)
            return {"ok": True, "simulated": False, "id": call_id, "leadId": lead_id}
        except Exception as exc:
            logger.error("[demo] Retell call failed: %s", exc)
            return _bad("We couldn’t place the call right now. Please try again in a minute.", 502)
    return {"ok": True, "simulated": True, "id": lead_id, "leadId": lead_id}


@router.get("/demo/status")
async def demo_status(id: str = ""):
    """Polled by the demo page every 3 s until the post-call analysis arrives."""
    if not id or not CALL_ID.match(id):
        return JSONResponse({"error": "Missing or invalid id."}, status_code=400)
    if not retell_configured():
        return {"status": "failed", "lines": [], "qualification": None}
    no_store = {"Cache-Control": "no-store"}
    try:
        return JSONResponse(await get_demo_call(id), headers=no_store)
    except Exception as exc:
        logger.error("[demo] Retell status failed: %s", exc)
        return JSONResponse({"status": "queued", "lines": [], "qualification": None}, headers=no_store)  # keep polling


@router.post("/demo/activity")
async def demo_activity(request: Request):
    """Sent with navigator.sendBeacon when a visitor leaves or finishes the demo. Updates their sheet row."""
    body = await _json_body(request)
    if body is None:
        return Response(status_code=400)
    lead_id = str(body.get("leadId") or "")
    if not UUID_RE.match(lead_id):
        return Response(status_code=400)
    if not await allow(_db(request), f"activity:{client_ip(request)}", 30, HOUR):
        return Response(status_code=429)

    def text(value, limit=300):  # as JavaScript's String(): true -> "true"
        return "" if value is None else ("true" if value else "false") if isinstance(value, bool) else str(value)[:limit]
    q = body.get("qualification") if isinstance(body.get("qualification"), dict) else {}
    await update_lead(lead_id, {
        **clean_activity(body.get("activity")),
        "demoStep": text(body.get("demoStep"), 120),
        "callStatus": text(body.get("callStatus"), 20),
        "business": text(q.get("business")), "monthlyLeads": text(q.get("monthlyLeads"), 60), "conversion": text(q.get("conversion"), 60),
        "interested": text(q.get("interested"), 5), "meetingBooked": text(q.get("meetingBooked"), 5), "meetingTime": text(q.get("meetingTime"), 80),
        "summary": text(q.get("summary"), 1500),
    })
    return Response(status_code=204)


async def email_setup_request(data):
    """Tells the Arevei team about a done-for-you setup request. Skipped when SETUP_REQUEST_TO is not set."""
    to = os.environ.get("SETUP_REQUEST_TO", "").strip()
    if not to:
        logger.info("[setup] SETUP_REQUEST_TO is not set; request saved to the sheet only")
        return
    from mailer import P, _base_email, detail_table, send_email
    import html
    body = f'<p {P}>Someone asked for help setting up SalesMars from the website.</p>' + detail_table([
        ("Subject", data["subject"]), ("Name", data["name"]), ("Email", data["email"]), ("Phone", data["phone"]),
        ("Company", data["company"]), ("Industry", data["industry"]), ("Leads per month", data["leadVolume"])])
    if data["message"]:
        body += f'<p {P}><b>Message</b><br>{html.escape(data["message"]).replace(chr(10), "<br>")}</p>'
    try:
        await send_email(to, f"Setup request: {data['name']}{' · ' + data['company'] if data['company'] else ''}",
                         _base_email("New setup request", "From the website", body))
    except Exception:
        logger.exception("[setup] email to the team failed")


@router.post("/setup-request")
async def setup_request(request: Request):
    body = await _json_body(request)
    if body is None:
        return _bad("Invalid request.")
    if str(body.get("website") or ""):
        return {"ok": True}  # honeypot

    def field(key, limit=200):
        return str(body.get(key) if body.get(key) is not None else "").strip()[:limit]
    data = {"subject": field("subject", 60), "name": field("name"), "email": field("email"), "phone": field("phone", 40),
            "company": field("company"), "industry": field("industry", 40), "leadVolume": field("leadVolume", 40),
            "message": field("message", 2000)}
    if not data["name"] or not EMAIL.match(data["email"]):
        return _bad("Name and a valid email are required.")
    if not await allow(_db(request), f"setup:ip:{client_ip(request)}", 5, HOUR):
        return _bad("Too many requests. Try again later.", 429)

    await save_lead({**data, "requirement": data["message"], "source": f"Landing setup request: {data['subject']}",
                     "meta": clean_activity(body.get("activity"))})
    await email_setup_request(data)
    return {"ok": True}
