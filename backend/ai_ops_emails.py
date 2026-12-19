"""HTML emails for the daily AI run: the owner's strategy brief and messages to leads."""
import html
from datetime import datetime
from zoneinfo import ZoneInfo

from mailer import SM, _base_email, business_email, frontend_url


def esc(value):
    return html.escape(str(value if value is not None else ""))


def paragraphs(text):
    """Plain text (blank-line separated) to safe HTML paragraphs."""
    blocks = [block.strip() for block in str(text or "").replace("\r\n", "\n").split("\n\n") if block.strip()]
    return "".join(f'<p style="margin:0 0 14px">{esc(block).replace(chr(10), "<br>")}</p>' for block in blocks)


def simple_email(title, eyebrow, lines, cta_label=None, cta_url=None):
    return _base_email(title, eyebrow, "".join(f'<p style="margin:0 0 14px">{esc(line)}</p>' for line in lines), cta_label, cta_url)


def when_text(value, zone_name):
    """'Tue 18 Nov, 3:30 PM (Asia/Kolkata)' for an ISO instant in the workspace timezone."""
    try:
        moment = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        local = moment.astimezone(ZoneInfo(zone_name))
    except Exception:
        return str(value or "")
    hour = local.hour % 12 or 12
    return f"{local:%a} {local.day} {local:%b}, {hour}:{local:%M} {'AM' if local.hour < 12 else 'PM'} ({zone_name})"


def time_text(value, zone_name):
    try:
        local = datetime.fromisoformat(str(value).replace("Z", "+00:00")).astimezone(ZoneInfo(zone_name))
    except Exception:
        return ""
    hour = local.hour % 12 or 12
    return f"{hour}:{local:%M} {'AM' if local.hour < 12 else 'PM'}"


def plan_url(ws_id, query=""):
    return f"{frontend_url()}/app/w/{ws_id}/daily-plan{query}"


def lead_email(business_name, body_text, footer_note="", accent=""):
    """A plain, personal-looking message from a business to its lead: its name on top, no SalesMars branding or buttons."""
    footer = footer_note or f"Sent on behalf of {business_name}. Reply to this email to reach the team."
    return business_email(business_name, paragraphs(body_text), footer=footer, accent=accent)


def _rows(items, columns):
    if not items:
        return ""
    head = "".join(f'<th align="left" style="padding:8px 10px;border-bottom:1px solid {SM["border"]};color:{SM["muted"]};font-size:11px;line-height:16px;font-weight:600;text-transform:uppercase;letter-spacing:.08em">{esc(label)}</th>' for label, _ in columns)
    body = "".join("<tr>" + "".join(f'<td style="padding:9px 10px;border-bottom:1px solid {SM["rule"]};color:{SM["text"]};font-size:14px;line-height:20px;vertical-align:top">{esc(getter(item))}</td>' for _, getter in columns) + "</tr>" for item in items)
    return f'<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:0 0 18px"><tr>{head}</tr>{body}</table>'


def _heading(text):
    return f'<h2 style="margin:22px 0 10px;font-size:17px;line-height:24px;font-weight:700;color:{SM["text"]}">{esc(text)}</h2>'


ACTION_LABELS = {"call": "AI call", "email": "Email", "task": "For you", "lead_request": "Lead request"}


def crew_url(ws_id, view="activity"):
    """The AI crew page in the new app (the daily plan lives in its Activity view)."""
    return f"{frontend_url()}/app/w/{ws_id}/agents?view={view}"


def _tiles(tiles):
    """A row of big numbers (Gmail/Outlook safe table)."""
    cells = "".join(f'<td align="center" style="padding:12px 6px;border:1px solid {SM["border"]};border-radius:10px;width:{100 // max(1, len(tiles))}%">'
                    f'<div style="font-size:22px;line-height:28px;font-weight:700;color:{SM["text"]}">{esc(value)}</div>'
                    f'<div style="font-size:12px;line-height:16px;color:{SM["muted"]}">{esc(label)}</div></td>' for label, value in tiles)
    return f'<table role="presentation" cellspacing="6" cellpadding="0" style="width:100%;border-collapse:separate;margin:0 0 14px"><tr>{cells}</tr></table>'


def _change(now, before):
    if before is None:
        return ""
    diff = now - before
    return "no change" if not diff else f"+{diff}" if diff > 0 else str(diff)


def daily_brief_email(ws, run, actions, meetings, zone_name, approve_link="", previous_stages=None, needs_you=0, questions=0):
    """The owner's morning digest: the numbers, where leads stand and what changed, what each agent does today and what
    waits for the owner. Not a list of every lead: the full plan is one click away in the app."""
    strategy = run.get("strategy") or {}
    stats = run.get("stats") or {}
    planned = [a for a in actions if a["status"] in {"scheduled", "awaiting_approval"}]
    manual = [a for a in actions if a["status"] == "suggested"]
    waiting = any(a["status"] == "awaiting_approval" for a in planned)
    parts = []
    if strategy.get("summary"):
        parts.append(f'<p style="margin:0 0 14px">{esc(strategy.get("summary"))}</p>')
    parts.append(_tiles([("Calls planned", sum(a["kind"] == "call" for a in planned)), ("Emails planned", sum(a["kind"] == "email" for a in planned)),
                         ("Meetings coming", len(meetings)), ("Need you", len(manual) + needs_you + questions)]))
    if waiting:
        parts.append(f'<p style="margin:0 0 14px;padding:10px 12px;border-radius:8px;background:#FFF4DE;color:#5A3B00">Nothing in today’s plan runs until you approve it. '
                     f'Steps whose time passes while you decide are moved to the next free slot.</p>')
    focus = [item for item in strategy.get("focus") or [] if item][:4]
    if focus:
        parts.append(_heading("Today’s focus"))
        parts.append('<ul style="margin:0 0 14px;padding-left:20px">' + "".join(f'<li style="margin:0 0 6px">{esc(item)}</li>' for item in focus) + "</ul>")
    counts = stats.get("stage_counts") or {}
    if counts:
        before = previous_stages if isinstance(previous_stages, dict) else None
        rows = [{"stage": label, "count": count, "change": _change(count, (before or {}).get(label, 0) if before is not None else None)} for label, count in counts.items()]
        parts.append(_heading("Where your leads stand"))
        columns = [("Stage", lambda r: r["stage"]), ("Leads", lambda r: r["count"])]
        if before is not None:
            columns.append(("Since the last plan", lambda r: r["change"]))
        parts.append(_rows(rows, columns))
    if planned:
        teams = {}
        for action in planned:
            teams.setdefault(action.get("agent_name") or "AI Manager", []).append(action)
        parts.append(_heading("Your crew today"))
        lines = []
        for name, items in teams.items():
            kinds = [f"{n} {word}{'s' if n != 1 else ''}" for word, n in (("call", sum(a["kind"] == "call" for a in items)), ("email", sum(a["kind"] == "email" for a in items))) if n]
            lines.append(f'<li style="margin:0 0 6px"><b>{esc(name)}</b> · {esc(", ".join(kinds) or f"{len(items)} steps")}</li>')
        parts.append('<ul style="margin:0 0 14px;padding-left:20px">' + "".join(lines) + "</ul>")
    if manual or needs_you or questions:
        parts.append(_heading("Waiting for you"))
        items = []
        if manual:
            names = ", ".join(a.get("lead_name") or "a lead" for a in manual[:3])
            items.append(f"{len(manual)} task{'s' if len(manual) != 1 else ''} for you and your team ({names}{'…' if len(manual) > 3 else ''})")
        if needs_you:
            items.append(f"{needs_you} lead question{'s' if needs_you != 1 else ''} or meeting{'s' if needs_you != 1 else ''} to answer")
        if questions:
            items.append(f"{questions} question{'s' if questions != 1 else ''} from your crew")
        parts.append('<ul style="margin:0 0 14px;padding-left:20px">' + "".join(f'<li style="margin:0 0 6px">{esc(item)}</li>' for item in items) + "</ul>")
    if not (planned or manual):
        parts.append('<p style="margin:0 0 14px">No lead needs action today. I will check again tomorrow.</p>')
    previous = run.get("previous_results") or {}
    if any(previous.values()):
        parts.append(_heading("Since the last plan"))
        count = lambda n, one, many: f"{n} {one if n == 1 else many}"
        parts.append('<p style="margin:0 0 14px">' + esc(f'{count(previous.get("calls", 0), "AI call", "AI calls")}, {count(previous.get("emails", 0), "email", "emails")} sent, '
                     f'{count(previous.get("meetings", 0), "meeting", "meetings")} arranged, {count(previous.get("failed", 0), "step", "steps")} that could not be done.') + '</p>')
    risks = [item for item in strategy.get("risks") or [] if item][:3]
    if risks:
        parts.append(_heading("Watch out for"))
        parts.append('<ul style="margin:0 0 14px;padding-left:20px">' + "".join(f'<li style="margin:0 0 6px">{esc(item)}</li>' for item in risks) + "</ul>")
    if run.get("strategy_source") != "ai":
        parts.append(f'<p style="margin:14px 0 0;color:{SM["muted"]};font-size:13px">The AI model was unavailable for this run, so this plan was built from your CRM rules only.</p>')
    title = strategy.get("headline") or f"Daily plan for {ws.get('name') or 'your business'}"
    app_link = crew_url(str(ws["_id"]))
    preheader = (f"{sum(a['kind'] == 'call' for a in planned)} calls and {sum(a['kind'] == 'email' for a in planned)} emails planned"
                 + (" · waiting for your approval" if waiting else ""))
    if waiting:
        parts.append(f'<p style="margin:14px 0 0;font-size:14px">Want to change a step, a lead or an email first? <a href="{esc(app_link)}" style="color:{SM["link"]}">Review the plan in the app</a>.</p>')
        return _base_email(title[:120], f"Daily AI plan · {run.get('day', '')}", "".join(parts), "Review and approve the plan", approve_link or app_link, preheader=preheader)
    return _base_email(title[:120], f"Daily AI plan · {run.get('day', '')}", "".join(parts), "Open today’s plan", app_link, preheader=preheader)


def meeting_who(meeting):
    """Who wants to meet and what about, so the owner never has to open the CRM to find out."""
    contact = " · ".join(part for part in (meeting.get("lead_phone"), meeting.get("lead_email")) if part)
    lines = [f"Who: {meeting['lead_name']}" + (f" ({contact})" if contact else " (no phone or email on file)")]
    if meeting.get("lead_stage"):
        lines.append(f"Stage: {meeting['lead_stage']}")
    if meeting.get("topic"):
        lines.append(f"Wants to talk about: {meeting['topic']}")
    if meeting.get("call_summary"):
        lines.append(f"From the call: {meeting['call_summary']}")
    return lines


def meeting_admin_email(ws, meeting, zone_name, calendar_connected, approve_link=""):
    confirmed = meeting["status"] == "confirmed"
    lines = [f"{meeting['lead_name']} asked for a meeting during a call." + (f" They said: “{meeting['requested_text']}”" if meeting.get("requested_text") else "")]
    lines.extend(meeting_who(meeting))
    if meeting.get("requested_start"):
        lines.append("Time they asked for: " + when_text(meeting["requested_start"], zone_name) + ".")
    lines.append((("I booked it for " if confirmed else "Proposed time: ") + when_text(meeting["start"], zone_name) + f" ({meeting['duration_minutes']} minutes).")
                 if meeting.get("start") else "No time is set yet.")
    if meeting.get("slot_note"):
        lines.append(meeting["slot_note"])
    if not calendar_connected:
        lines.append("No calendar is connected, so I could not check your availability. Connect Google Calendar in Settings to avoid clashes.")
    if confirmed:
        lines.append("The lead has been emailed this time." if meeting.get("lead_notified") else "The lead has no email on file, so please confirm the time with them by phone.")
        if meeting.get("meeting_link"):
            lines.append(f"Meeting link: {meeting['meeting_link']}")
        lines.append("If this time does not suit you, choose another. I will email the lead the new time and call them to agree it.")
    else:
        lines.append("Confirm this time or choose another. The lead hears only after you decide. If you choose a different time from the one "
                     "they asked for, I email them and call them to agree it, then tell you what they said.")
    app_link = plan_url(str(ws["_id"]), f"?meeting={meeting['_id']}")
    if approve_link and not confirmed:  # one tap confirms the proposed time; the app is for choosing another
        lines.append(f"To choose a different time, open the app: {app_link}")
        return simple_email("Meeting request needs your decision", "Meeting", lines, "Confirm this time", approve_link)
    return simple_email("Meeting booked" if confirmed else "Meeting request needs your decision", "Meeting", lines,
                        "Change the time" if confirmed else "Confirm or change", app_link)


def meeting_reply_email(ws, meeting, zone_name, outcome, said=""):
    """Tells the owner what the lead answered about a meeting time (on a follow-up call)."""
    name, when = meeting["lead_name"], when_text(meeting["start"], zone_name) if meeting.get("start") else ""
    said_line = [f"They said: “{said}”"] if said else []
    if outcome == "accepted":
        title, lines, cta = "The lead agreed to the meeting time", [f"{name} agreed to meet on {when}.", *said_line], "Open the meeting"
        if meeting.get("meeting_link"):
            lines.append(f"Meeting link: {meeting['meeting_link']}")
    elif outcome == "moved":
        title, cta = "The meeting was moved to the lead's time", "Change the time"
        lines = [f"{name} could not make the earlier time and asked for another. It was free, so the meeting is now on {when}.", *said_line,
                 "The lead has been emailed this time." if meeting.get("lead_notified") else "The lead has no email on file.",
                 "If it does not suit you, choose another and I will ask them again."]
    elif outcome == "proposed":
        title, cta = "The lead asked for a different meeting time", "Confirm or change"
        lines = [f"{name} could not make the time you chose and asked for another.", *said_line, f"Nearest free time: {when}.",
                 *([meeting["slot_note"]] if meeting.get("slot_note") else []), "Confirm it or choose another. I will let them know."]
    elif outcome == "needs_time":
        title, cta = "The lead asked for a different meeting time", "Choose a time"
        lines = [f"{name} could not make the time you chose, but did not give a clear new time.", *said_line, "Choose a time and I will let them know."]
    else:
        title, cta = "The lead no longer wants the meeting", "Open the meeting"
        lines = [f"{name} said they do not want the meeting" + (f" planned for {when}." if when else "."), *said_line,
                 "Nothing was cancelled. Cancel it from the daily plan if you agree."]
    return simple_email(title, "Meeting", [*lines[:1], *meeting_who(meeting), *lines[1:]], cta, plan_url(str(ws["_id"]), f"?meeting={meeting['_id']}"))


def meeting_lead_text(business_name, lead_name, meeting, zone_name, change):
    first = (lead_name or "").split(" ")[0] or "there"
    if change == "declined":  # the owner could not take the proposed time; no time has been given to the lead yet
        return (f"Hi {first},\n\nThank you for your interest in meeting us. We could not confirm the time we discussed, so someone from our team will "
                f"contact you shortly to agree a time that works for both of us.\n\nYou can also reply to this email with the days and times that suit you."
                f"\n\n{business_name}")
    when = when_text(meeting["start"], zone_name)
    if change == "reminder":
        body = f"Hi {first},\n\nA quick reminder of our meeting on {when} ({meeting['duration_minutes']} minutes). We look forward to speaking with you."
        if meeting.get("meeting_link"):
            body += f"\n\nJoin the meeting here: {meeting['meeting_link']}"
        return body + f"\n\nIf you need to change the time, reply to this email.\n\n{business_name}"
    if change == "cancelled":
        body = f"Hi {first},\n\nOur meeting planned for {when} has been cancelled. We will be in touch to arrange a new time.\n\nReply to this email if you have any questions."
    elif change == "rescheduled":
        body = f"Hi {first},\n\nWe need to move our meeting. The new time is {when} ({meeting['duration_minutes']} minutes).\n\nIf this does not work for you, reply to this email with a time that suits you."
    elif change == "booked":  # the lead picked the time themselves on a booking page or in a chat
        body = f"Hi {first},\n\nThank you for booking a meeting with us. It is confirmed for {when} ({meeting['duration_minutes']} minutes).\n\nIf you need a different time, reply to this email and we will rearrange it."
    elif change == "changed":  # the owner cannot make the time the lead asked for
        asked = when_text(meeting["requested_start"], zone_name) if meeting.get("requested_start") else "the time you asked for"
        body = (f"Hi {first},\n\nThank you for speaking with us. Unfortunately we are not available on {asked}. Could we meet on {when} "
                f"({meeting['duration_minutes']} minutes) instead?\n\nIf this does not work for you, reply to this email with a time that suits you.")
    else:
        body = f"Hi {first},\n\nThank you for speaking with us. Your meeting is confirmed for {when} ({meeting['duration_minutes']} minutes).\n\nIf you need a different time, reply to this email and we will rearrange it."
    if change != "cancelled" and meeting.get("will_call"):
        body += "\n\nWe will also call you shortly to agree the time."
    if change != "cancelled" and meeting.get("meeting_link"):
        body += f"\n\nJoin the meeting here: {meeting['meeting_link']}"
    if meeting.get("admin_note"):
        body += f"\n\n{meeting['admin_note']}"
    return body + f"\n\n{business_name}"


def lead_request_admin_email(ws, action):
    lines = [f"{action['lead_name']} raised something on a call that needs your answer:"]
    lines.extend(f"• {item}" for item in (action.get("payload") or {}).get("requests", [])[:8])
    lines.append("Write your answer on the daily plan page and I will email it to the lead.")
    return simple_email("A lead needs your answer", "Lead request", lines, "Reply to the lead", plan_url(str(ws["_id"]), f"?request={action['_id']}"))
