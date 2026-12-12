"""AWS Lambda entry point for the Arevei FastAPI application."""

import asyncio

from mangum import Mangum

from push_notifications import dispatch_due
from google_sheets import retry_sheet_statuses, sync_active_sheet_connections
from sarvam_inbound import sweep as sarvam_inbound_sweep
from ai_ops import tick as ai_ops_tick
from automations import tick as automations_tick
from due_calls import run_due_calls
from server import app, db


# ``server.startup`` normally attaches these values.  With the Lambda lifespan
# disabled, attach the shared Mongo client explicitly without starting local
# scheduler loops or closing the client after every request.
app.state.db = db
app.state.voice_storage_ready = True

asgi_handler = Mangum(app, lifespan="off")


def _run_scheduled_maintenance(context=None):
    """Run the scheduled coroutine without closing Lambda's shared event loop.

    Mangum reuses the current thread's event loop for Function URL requests.
    ``asyncio.run`` creates and closes a new loop, which leaves Motor bound to a
    closed loop after a scheduled invocation.  Keeping one loop for both paths
    lets the scheduled push dispatcher and HTTP API safely share the Mongo
    client in a warm Lambda environment.
    """
    try:
        loop = asyncio.get_event_loop()
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)

    if loop.is_closed():
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)

    async def run():
        push = await dispatch_due(db)
        await retry_sheet_statuses(db)
        sheets = await sync_active_sheet_connections(db)
        try:  # inbound calls: retry failed results, recover missed webhooks, keep deployments in sync
            await sarvam_inbound_sweep(db)
            inbound = "ok"
        except Exception as exc:  # never block push or sheet maintenance
            inbound = type(exc).__name__
        try:  # retries and callbacks whose time has come (no answer → break → call again)
            # Before the daily AI run, which may use the rest of the minute: a call that is due cannot wait.
            due = await run_due_calls(db, budget_seconds=15)
        except Exception as exc:  # never block the other maintenance work
            due = type(exc).__name__
        try:  # daily AI run: start due runs, execute due actions, follow up finished calls
            remaining = context.get_remaining_time_in_millis() / 1000 if context is not None else 25
            daily = await ai_ops_tick(db, budget_seconds=max(0, remaining - 4)) if remaining > 12 else "skipped_no_time"
        except Exception as exc:  # never block the other maintenance work
            daily = type(exc).__name__
        try:  # automations: enrol matching leads and carry out the steps that are due
            remaining = context.get_remaining_time_in_millis() / 1000 if context is not None else 15
            automations = await automations_tick(db, budget_seconds=max(0, remaining - 3)) if remaining > 8 else "skipped_no_time"
        except Exception as exc:  # never block the other maintenance work
            automations = type(exc).__name__
        from brain_learning import safe_tick as brain_learning_tick  # brain learning: only workspaces whose owner set a schedule
        brain = await brain_learning_tick(db, context.get_remaining_time_in_millis() / 1000 - 3 if context is not None else 60)
        return {"push": push, "google_sheets": sheets, "sarvam_inbound": inbound, "ai_ops": daily, "automations": automations, "due_calls": due, "brain_learning": brain}

    return loop.run_until_complete(run())


def _run_background_job(event):
    """A job handed off by background_jobs.dispatch: run it to the end in this invocation."""
    from background_jobs import run_job
    try:
        loop = asyncio.get_event_loop()
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
    if loop.is_closed():
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
    job = event.get("job")
    try:
        loop.run_until_complete(run_job(job, event.get("kwargs") or {}))
        return {"job": job, "ok": True}
    except Exception as exc:  # logged, never retried: a retry could send an email twice
        import logging
        logging.getLogger("background_jobs").exception("background job %s failed", job)
        return {"job": job, "ok": False, "error": type(exc).__name__}


def handler(event, context):
    """Serve HTTP through the Function URL and scheduled push delivery via IAM.

    EventBridge Scheduler invokes this function directly with the small JSON
    action payload below.  It does not need a public HTTP endpoint or a secret.
    All other events are Lambda Function URL (HTTP API v2) events handled by
    Mangum.
    """
    if isinstance(event, dict) and event.get("action") == "dispatch_due_followups":
        return _run_scheduled_maintenance(context)
    if isinstance(event, dict) and event.get("action") == "background_job":
        return _run_background_job(event)
    return asgi_handler(event, context)
