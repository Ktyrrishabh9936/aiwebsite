"""Work that has to finish after the HTTP reply has gone.

On AWS Lambda a task started with ``asyncio.create_task`` stops the moment the reply is sent: the
container is frozen and the task only creeps forward when another request happens to land on the
same container. Website reading during onboarding sat there for minutes or broke half-way.
So on Lambda every such job runs in its own asynchronous invocation of this function
(``lambda_handler.handler`` with ``{"action": "background_job"}``), which runs it to the end.
Locally (uvicorn) the event loop keeps running, so a plain task is enough.
"""
import asyncio
import json
import logging
import os

logger = logging.getLogger("background_jobs")
_client = None


def on_lambda():
    return bool(os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))


def _lambda_client():
    global _client
    if _client is None:
        import boto3
        from botocore.config import Config
        _client = boto3.client("lambda", region_name=os.environ.get("AWS_REGION") or "ap-south-1",
                               config=Config(connect_timeout=3, read_timeout=5, retries={"max_attempts": 2}))
    return _client


def dispatch(job, **kwargs):
    """Start a job that must finish. Returns "invoked" (own Lambda run), "task" (this process) or "failed".

    Synchronous on purpose: on Lambda the hand-off (about 50 ms) completes before the reply is sent,
    so it can never be frozen half-way like a background task.
    """
    if on_lambda():
        try:
            payload = json.dumps({"action": "background_job", "job": job, "kwargs": kwargs}, default=str).encode()
            _lambda_client().invoke(FunctionName=os.environ["AWS_LAMBDA_FUNCTION_NAME"], InvocationType="Event", Payload=payload)
            return "invoked"
        except Exception:
            logger.exception("background job %s could not be handed off; running it here", job)
    try:
        asyncio.get_running_loop().create_task(_run_safely(job, kwargs))
        return "task"
    except RuntimeError:
        logger.error("background job %s dropped: no event loop", job)
        return "failed"


async def _run_safely(job, kwargs):
    try:
        await run_job(job, kwargs)
    except Exception:
        logger.exception("background job %s failed", job)


async def run_job(job, kwargs):
    if job == "build_brain":
        from server import _build_brain_bg
        await _build_brain_bg(**kwargs)
    elif job == "strategy":
        from server import db
        from onboarding import run_strategy_background
        await run_strategy_background(db, **kwargs)
    elif job == "send_email":
        from mailer import send_email
        await send_email(**kwargs)
    else:
        raise ValueError(f"Unknown background job {job}")


# A Brain build that has not finished in this time is reported as failed, so no screen keeps
# saying "reading your website" for ever (the job itself is cut off by the Lambda timeout).
STALE_BRAIN_SECONDS = 240
STALE_MESSAGE = "Reading the website took too long. Try again, or fill in your business details yourself."


def _age_seconds(value):
    from datetime import datetime, timezone
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - moment).total_seconds()


async def settle_stale_brain(db, ws):
    """Turn a Brain stuck in "building" into "error" with a reason. Returns the workspace as it now is."""
    if not ws or ws.get("brain_status") != "building":
        return ws
    age = _age_seconds(ws.get("brain_started_at") or ws.get("created_at") or "")
    if age is None or age < STALE_BRAIN_SECONDS:
        return ws
    await db.workspaces.update_one({"_id": ws["_id"], "brain_status": "building", "brain_started_at": ws.get("brain_started_at")},
                                   {"$set": {"brain_status": "error", "brain_error": STALE_MESSAGE}})
    return {**ws, "brain_status": "error", "brain_error": STALE_MESSAGE}
