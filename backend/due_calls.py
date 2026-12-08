"""Place the qualification calls (retries and callbacks) whose time has come, one per tick.

A lead waits here with ``qualification_call.status == "scheduled"``. Every way out of the
wait must change that status, or the same lead is picked again on the next tick (every few
seconds) and keeps every other due lead behind it. So after each try this module checks the
lead: if it is still waiting at the same time, the try is closed as ``skipped`` with the reason.

A call that is far past its time (the scheduler was not running) is not placed late: a lead
should not get a "retry" days after the last try. It is closed as ``skipped`` too.
"""

import logging
from datetime import datetime, timedelta, timezone

logger = logging.getLogger(__name__)

# A retry or callback more than this late is not placed.
STALE_AFTER = timedelta(hours=6)


def _parse(value):
    try:
        when = datetime.fromisoformat(str(value or "").replace("Z", "+00:00"))
    except ValueError:
        return None
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


def due_query(now, scope=None):
    query = {
        "qualification_call.status": "scheduled",
        "qualification_call.scheduled_for": {"$lte": now.isoformat()},
        "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
    }
    if scope:
        query["workspace_id"] = {"$in": list(scope)}
    return query


async def _close(db, lead, at, reason, now):
    """Close the wait only if nothing else moved it meanwhile (same status and time)."""
    await db.crm_leads.update_one(
        {"_id": lead["_id"], "qualification_call.status": "scheduled", "qualification_call.scheduled_for": at},
        {"$set": {"qualification_call.status": "skipped", "qualification_call.skip_reason": reason,
                  "qualification_call.updated_at": now.isoformat(), "updated_at": now.isoformat()}},
    )


async def run_due_call(db, now=None, scope=None, start=None):
    """Try the oldest due call. Returns what happened, or None when nothing is due."""
    now = now or datetime.now(timezone.utc)
    lead = await db.crm_leads.find_one(due_query(now, scope), sort=[("qualification_call.scheduled_for", 1)])
    if not lead:
        return None
    ws_id, lead_id = lead["workspace_id"], str(lead["_id"])
    at = (lead.get("qualification_call") or {}).get("scheduled_for")
    when = _parse(at)
    if when and now - when > STALE_AFTER:
        await _close(db, lead, at, f"The call was due {when.strftime('%d %b %H:%M')} UTC and was not placed late.", now)
        logger.info("Due call too late, closed workspace=%s lead=%s", ws_id, lead_id)
        return {"status": "skipped", "reason": "too_late"}
    if lead.get("auto_qualification_enabled") is False:
        await _close(db, lead, at, "Automatic AI calls are off for this lead.", now)
        logger.info("Due call closed, automatic calls off workspace=%s lead=%s", ws_id, lead_id)
        return {"status": "skipped", "reason": "auto_off"}
    if start is None:
        from plivo_calls import start_qualification_call as start
    request = type("RequestContext", (), {
        "headers": {},
        "url": type("UrlContext", (), {"scheme": "http", "netloc": "", "path": "", "query": ""})(),
    })()
    logger.info("Scheduler starting CRM qualification call workspace=%s lead=%s", ws_id, lead_id)
    try:
        result = await start(db, ws_id, lead_id, request, auto=True, raise_on_error=False) or {}
    except Exception:
        logger.exception("Due call failed workspace=%s lead=%s", ws_id, lead_id)
        result = {"status": "failed", "reason": "The call could not be started."}
    # Still waiting at the same time: the try ended without a call and without a new time.
    await _close(db, lead, at, str(result.get("reason") or result.get("error") or result.get("status") or "Not placed."), now)
    return result
