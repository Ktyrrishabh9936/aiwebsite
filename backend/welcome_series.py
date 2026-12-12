"""The SalesMars welcome series: five short emails to a new account owner over their first week.

Email 1 goes out at sign-up. The rest are sent by the every-minute scheduler (``ai_ops.tick``).
Only accounts created after this shipped carry ``welcome_series`` on their user document, so
existing customers never receive it. Progress lives on the user:
``welcome_series = {"sent": [1, 2], "skipped": [4], "next_step": 3, "next_at": iso, "done": bool}``.
A step whose job is already done for the owner's workspace (voice agent live, lead source
connected) is skipped rather than sent.
"""
import html
import logging
from datetime import datetime, timedelta, timezone

from mailer import FONT, P, SM, _base_email, frontend_url, send_email

logger = logging.getLogger("welcome_series")

# Step number -> days after account creation.
SCHEDULE = {1: 0, 2: 1, 3: 3, 4: 5, 5: 7}
TOTAL = len(SCHEDULE)
BATCH = 20
SUPPORT = "support@arevei.com"
FOOTER = "You're getting this because you created a SalesMars account. SalesMars (salesmars.si) is made by Arevei."


def utcnow():
    return datetime.now(timezone.utc)


def _created(user):
    try:
        value = datetime.fromisoformat(str(user.get("created_at")))
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return utcnow()


def due_at(user, step):
    return (_created(user) + timedelta(days=SCHEDULE[step])).isoformat()


# ---------------------------------------------------------------- email pieces
def _dots(step):
    """Five small bars, filled up to this email: where the reader is in the week."""
    cells = "".join(
        f'<td style="padding-right:6px"><div style="width:28px;height:4px;border-radius:2px;background:{SM["accent"] if n <= step else SM["border"]}"></div></td>'
        for n in range(1, TOTAL + 1))
    return f'<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px"><tr>{cells}</tr></table>'


def _tip(text):
    return (f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 0">'
            f'<tr><td style="padding:12px 14px;border:1px solid {SM["border"]};border-radius:10px;font-family:{FONT};font-size:13px;line-height:20px;color:{SM["muted"]}">'
            f'<b style="color:{SM["text"]}">Tip</b> &nbsp;{text}</td></tr></table>')


def _list(items):
    rows = "".join(f'<li style="margin:0 0 6px">{item}</li>' for item in items)
    return f'<ul style="margin:0 0 14px;padding-left:20px">{rows}</ul>'


def _link(url, label):
    return f'<a href="{html.escape(url, quote=True)}" style="color:{SM["link"]}">{html.escape(label)}</a>'


def build_email(step, name, ws_id="", brain_ready=False):
    """(subject, html) for one step of the series. Pure, so wording can be tested without a database."""
    first = html.escape((name or "").strip().split(" ")[0] or "there")
    app = frontend_url()
    base = f"{app}/app/w/{ws_id}" if ws_id else ""
    # Before the owner has a workspace every step points back to the set-up screens.
    setup = f"{app}/welcome"
    eyebrow = f"Day {SCHEDULE[step] + 1} · {step} of {TOTAL}" if step > 1 else f"Welcome · 1 of {TOTAL}"
    hi = f"<p {P}>Hi {first},</p>"

    if step == 1:
        body = (hi + f"<p {P}>Welcome to SalesMars. Your AI crew calls new leads within minutes, follows up on its own and keeps your pipeline moving, "
                "while you decide what matters.</p>"
                f"<p {P}>Over the next week we'll send four short notes, one step each:</p>"
                + _list(["Hear your AI call you (about a minute)", "Teach it your business and sales strategy", "Connect where your leads come from", "See your results"])
                + _tip("Add SalesMars to your phone's home screen to approve calls and meetings on the go."))
        return "Welcome to SalesMars", _email(step, "You're in", eyebrow, body, "Finish setting up", f"{base}" if base else setup,
                                              "Your AI sales crew is ready. Here's your first week.")
    if step == 2:
        body = (hi + f"<p {P}>The quickest way to see what SalesMars does: let your voice agent call <b>you</b>. You play the lead, it introduces itself, "
                "asks your questions and agrees a next step.</p>"
                f"<p {P}>Start the free trial on the SalesMars agent (5 AI calls or 14 days, whichever ends first). There's nothing to install.</p>"
                + _tip("Give the agent a name and your business name. That is exactly how it will introduce itself to your leads."))
        return "Hear your AI call you in one minute", _email(step, "Meet your voice agent", eyebrow, body, "Set up voice agent",
                                                              f"{base}/agents/voice" if base else setup, "Pick up the phone and play the lead.")
    if step == 3:
        if brain_ready:
            intro = (f"<p {P}>Your business brain already knows the basics. Now give it the part only you know: how you sell. "
                     "Who is a good lead, what you offer, what to say about price, when to push for a meeting.</p>")
            target, label = f"{base}/brain/strategy", "Set your sales strategy"
        else:
            intro = (f"<p {P}>Your AI is only as good as what it knows. Add your website and it reads it for you, then answer a few questions "
                     "in your own words. Tell it as much as you like, and add documents too.</p>")
            target, label = f"{base}/brain", "Teach your business brain"
        body = (hi + intro + f"<p {P}>Every call, follow-up and daily plan uses this, so it is the single best ten minutes you can spend.</p>"
                + _tip("Write the way you would brief a new salesperson. Plain words beat perfect ones."))
        return "Teach your AI how you sell", _email(step, "Teach your AI your business", eyebrow, body, label, target if base else setup,
                                                     "Ten minutes that make every call better.")
    if step == 4:
        body = (hi + f"<p {P}>Right now leads only arrive when you add them by hand. Connect a source and every new lead is saved in SalesMars "
                "and called when your calling settings say.</p>"
                + _list(["Meta lead ads or any Google Sheet", "A form on your website"])
                + _tip("Not sure which? Start with the Google Sheet your ads already fill."))
        return "Let new leads reach your AI on their own", _email(step, "Connect your leads", eyebrow, body, "Connect a lead source",
                                                                   f"{base}/settings/sources/add" if base else setup, "New leads, called automatically.")
    plans = f"{app}/app/plans?ws={ws_id}" if ws_id else f"{app}/app/plans"
    body = (hi + f"<p {P}>A week in. Reports shows what your AI crew has done: calls placed and answered, leads qualified, meetings and money collected.</p>"
            f"<p {P}>When you're ready to keep calling after the free trial, {_link(plans, 'compare the plans')}. "
            f"Questions, or want us to set it up with you? Write to {_link(f'mailto:{SUPPORT}', SUPPORT)}. A real person answers.</p>"
            + _tip("Check Home each morning: anything that needs you is at the top."))
    return "Your first week with SalesMars", _email(step, "Your first week", eyebrow, body, "See your results",
                                                    f"{base}/reports" if base else setup, "What your AI crew did, and what's next.")


def _email(step, title, eyebrow, body, cta_label, cta_url, preheader):
    return _base_email(title, eyebrow, _dots(step) + body, cta_label, cta_url, preheader=preheader, footer=FOOTER)


# ---------------------------------------------------------------- state
async def start(db, user):
    """Called right after an account is created: schedule emails 2-5 and return (subject, html) of email 1.

    The caller sends email 1 with its own background sender, so sign-up never waits for the mail server.
    Never raises: if the state cannot be saved, email 1 is still returned and the rest are simply not sent.
    """
    try:
        state = {"sent": [1], "skipped": [], "next_step": 2, "next_at": due_at(user, 2), "done": False}
        await db.users.update_one({"_id": user["_id"]}, {"$set": {"welcome_series": state}})
    except Exception:
        logger.exception("welcome series could not be scheduled for %s", user.get("_id"))
    return build_email(1, user.get("name"))


async def _workspace(db, user):
    try:
        return await db.workspaces.find_one({"user_id": str(user["_id"])}, sort=[("created_at", 1)])
    except TypeError:
        return await db.workspaces.find_one({"user_id": str(user["_id"])})


async def _already_done(db, step, ws):
    """True when the step's job is already done in the workspace, so its email would only be noise."""
    if not ws:
        return False
    ws_id = str(ws["_id"])
    try:
        if step == 2:
            from managed_voice import voice_agent_state
            return bool((await voice_agent_state(db, ws_id)).get("active_type"))
        if step == 4:
            from setup_status import sheet_source_query
            found = (await db.lead_forms.find_one({"workspace_id": ws_id, "status": "active"}, {"_id": 1})
                     or await db.workflows.find_one({"workspace_id": ws_id, "kind": "ads_to_crm", "status": "published"}, {"_id": 1})
                     or await db.google_sheet_connections.find_one(sheet_source_query(ws_id), {"_id": 1}))
            return bool(found)
    except Exception:  # a failed check never stops the email
        logger.warning("welcome series check failed step=%s workspace=%s", step, ws_id)
    return False


async def send_due(db, now=None, limit=BATCH):
    """Send every welcome email whose time has come. Returns how many were sent."""
    now = now or utcnow()
    sent = 0
    users = await db.users.find({"welcome_series.done": False, "welcome_series.next_at": {"$lte": now.isoformat()}}).limit(limit).to_list(limit)
    for user in users:
        series = user["welcome_series"]
        step = int(series.get("next_step") or 0)
        if step not in SCHEDULE:
            await db.users.update_one({"_id": user["_id"]}, {"$set": {"welcome_series.done": True}})
            continue
        following = step + 1
        moved = ({"welcome_series.next_step": following, "welcome_series.next_at": due_at(user, following)} if following in SCHEDULE
                 else {"welcome_series.next_step": None, "welcome_series.done": True})
        # Moving the step forward is the claim: only one worker sends this email.
        claimed = await db.users.update_one({"_id": user["_id"], "welcome_series.next_step": step, "welcome_series.done": False}, {"$set": moved})
        if not claimed.modified_count or not user.get("email"):
            continue
        ws = await _workspace(db, user)
        if await _already_done(db, step, ws):
            await db.users.update_one({"_id": user["_id"]}, {"$push": {"welcome_series.skipped": step}})
            continue
        subject, body = build_email(step, user.get("name"), str(ws["_id"]) if ws else "", (ws or {}).get("brain_status") == "ready")
        try:
            await send_email(user["email"], subject, body)
        except Exception:
            logger.exception("welcome email %s failed for %s", step, user["_id"])
            continue
        await db.users.update_one({"_id": user["_id"]}, {"$push": {"welcome_series.sent": step}})
        sent += 1
    return sent

