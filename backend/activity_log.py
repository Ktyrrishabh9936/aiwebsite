"""A small log of who used which workspace, for the Arevei admin metrics.

`activity_events` holds one row per workspace, person, kind and hour, so a busy hour costs one write.
`onboarding_steps` holds the first time each person reached each quick-start step.
Recording never raises and never slows a request by more than one small write an hour.
"""
from datetime import datetime, timezone

_seen = {}          # (workspace, user, kind, hour) already written by this process
_SEEN_LIMIT = 20_000


def device_of(request):
    """'phone' or 'web', from the browser's own description; '' when there is no request."""
    try:
        agent = (request.headers.get("user-agent") or "").lower()
    except Exception:
        return ""
    return "phone" if any(mark in agent for mark in ("mobi", "android", "iphone")) else "web" if agent else ""


COUNTRY_HEADERS = ("cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-country-code")


def country_of(request):
    """Two-letter country of the visitor's IP when the edge reports one, else ''."""
    try:
        for header in COUNTRY_HEADERS:
            code = (request.headers.get(header) or "").strip().upper()
            if len(code) == 2 and code.isalpha() and code != "XX":
                return code
    except Exception:
        pass
    return ""


async def record(db, workspace_id, user_id, kind="active", request=None, now=None):
    """Note that this person used this workspace in this hour. Returns True when a row was written."""
    try:
        now = now or datetime.now(timezone.utc)
        hour = now.strftime("%Y-%m-%dT%H")
        key = (str(workspace_id), str(user_id), str(kind), hour)
        if not key[0] or not key[1] or key in _seen:
            return False
        if len(_seen) >= _SEEN_LIMIT:
            _seen.clear()
        _seen[key] = True
        await db.activity_events.update_one(
            {"workspace_id": key[0], "user_id": key[1], "kind": key[2], "hour": hour},
            {"$setOnInsert": {"day": hour[:10], "at": now.isoformat(), "device": device_of(request), "country": country_of(request)}}, upsert=True)
        return True
    except Exception:
        return False


async def onboarding_step(db, user_id, step, workspace_id=None, now=None):
    """Keep the first time this person reached this quick-start step."""
    try:
        if not step:
            return False
        now = now or datetime.now(timezone.utc)
        await db.onboarding_steps.update_one(
            {"user_id": str(user_id), "step": str(step)},
            {"$setOnInsert": {"at": now.isoformat(), "workspace_id": str(workspace_id or "")}}, upsert=True)
        return True
    except Exception:
        return False
