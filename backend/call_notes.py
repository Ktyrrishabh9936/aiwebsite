"""One lead note per call attempt.

A call used to leave a note at every step (queued, started, briefing prepared, each provider status, the result).
Now each call attempt owns one note, keyed by its session id and provider call id, created when the call is placed
and rewritten in place until it ends as one outcome line. The steps stay in the call log and the call session.

Leads saved before this change still hold the step notes: ``collapse_call_notes`` folds them into one entry per call
when they are read, so nothing has to be migrated.
"""
import re
from copy import deepcopy

from bson import ObjectId

CALL_SOURCES = {"call_agent", "lead_context_agent", "sarvam_inbound"}

STATUS_LABELS = {
    "scheduled": "scheduled", "queued": "placing", "initiated": "placing", "started": "placing", "placing": "placing",
    "ringing": "ringing", "in-progress": "in progress", "in_progress": "in progress", "answered": "in progress",
    "completed": "ended", "ended": "ended", "no-answer": "no answer", "no_answer": "no answer", "timeout": "no answer",
    "busy": "busy", "failed": "failed", "canceled": "cancelled", "cancelled": "cancelled", "rejected": "rejected",
    "reconcile_required": "status unclear", "junk": "marked junk",
}
OUTCOME_LABELS = {
    "INVALID_NUMBER": "invalid number", "WRONG_NUMBER": "wrong number", "DUPLICATE_OR_SPAM": "duplicate or spam",
    "NO_ANSWER": "no answer", "BUSY": "busy", "SWITCHED_OFF": "switched off", "UNREACHABLE": "unreachable",
    "TECHNICAL_ISSUE": "technical issue", "DROPPED_CALL": "call dropped", "CALLBACK_REQUESTED": "callback requested",
    "CONNECTED": "connected", "DND_REQUESTED": "asked not to be called",
}
LEAD_STATUS_LABELS = {
    "SALES_READY": "sales ready", "QUALIFIED": "qualified", "PARTIALLY_QUALIFIED": "partly qualified",
    "UNQUALIFIED": "not qualified", "JUNK": "junk", "PENDING": "needs review", "NEW": "new",
}
CONNECTED_OUTCOMES = {"CONNECTED", "CALLBACK_REQUESTED", "DND_REQUESTED"}
# Fields a later step may fill in; an empty value never wipes what an earlier step saved.
MERGED_FIELDS = ("author", "call_provider", "call_id", "call_uuid", "session_id", "direction", "call_direction",
                 "from_number", "to_number", "status", "call_status", "hangup_cause", "outcome", "lead_status", "error",
                 "duration", "summary", "transcript", "recording_url", "qualification_score", "next_try", "attempt",
                 "scheduled_for", "agent_config_id", "agent_display_name", "label")


def ordinal(number):
    number = int(number)
    suffix = "th" if 10 <= number % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(number % 10, "th")
    return f"{number}{suffix}"


def duration_label(seconds):
    try:
        seconds = int(float(seconds))
    except (TypeError, ValueError):
        return ""
    if seconds <= 0:
        return ""
    return f"{seconds} sec" if seconds < 60 else f"{round(seconds / 60)} min"


def when_label(moment):
    """'Tue 9 Dec, 5:30 PM' for a local datetime."""
    return f"{moment.strftime('%a')} {moment.day} {moment.strftime('%b')}, {moment.strftime('%I:%M %p').lstrip('0')}"


def render_call_line(note):
    """The one line the CRM shows for a call: 'AI call · no answer · 2nd try · next try Tue 9 Dec 5:30 PM'."""
    parts = [note.get("label") or "AI call"]
    outcome = str(note.get("outcome") or "").upper()
    if outcome in OUTCOME_LABELS:
        if outcome in CONNECTED_OUTCOMES:
            if duration_label(note.get("duration")):
                parts.append(duration_label(note.get("duration")))
            lead_status = LEAD_STATUS_LABELS.get(str(note.get("lead_status") or "").upper())
            parts.append(OUTCOME_LABELS[outcome] if outcome != "CONNECTED" or not lead_status else lead_status)
        else:
            parts.append(OUTCOME_LABELS[outcome])
    else:
        status = str(note.get("status") or "").strip().lower()
        label = STATUS_LABELS.get(status, status.replace("_", " ").replace("-", " ") or "placing")
        if label in {"placing", "ringing"} and parts[0] == "Inbound call":
            label = "received"
        if label in {"ended", "no conversation"} and duration_label(note.get("duration")):
            parts.append(duration_label(note.get("duration")))
        parts.append(label + (f": {note['error']}" if note.get("error") and label in {"failed", "status unclear", "rejected"} else ""))
    try:
        if parts[0] == "AI call" and int(note.get("attempt") or 0) > 1:
            parts.append(f"{ordinal(note['attempt'])} try")
    except (TypeError, ValueError):
        pass
    if note.get("next_try"):
        if "scheduled" in parts:
            parts[parts.index("scheduled")] = f"scheduled for {note['next_try']}"
        else:
            parts.append(f"next try {note['next_try']}")
    summary = " ".join(str(note.get("summary") or "").split())
    if outcome in CONNECTED_OUTCOMES and summary:
        parts.append(summary if len(summary) <= 160 else summary[:157].rstrip() + "…")
    return " · ".join(part for part in parts if part)


def note_refs(note):
    refs = set()
    if note.get("session_id"):
        refs.add(f"s:{note['session_id']}")
    for key in ("call_uuid", "call_id"):
        if note.get(key):
            refs.add(f"c:{note[key]}")
    for ref in note.get("call_refs") or []:
        refs.add(str(ref))
    key = str(note.get("call_key") or "")
    if key.startswith("lead_context:") and len(key) > len("lead_context:"):
        refs.add(f"s:{key[len('lead_context:'):]}")
    return refs


def refs_for(session_id="", *call_ids):
    refs = [f"s:{session_id}"] if session_id else []
    return refs + [f"c:{call_id}" for call_id in call_ids if call_id]


def is_call_note(note):
    return isinstance(note, dict) and (note.get("kind") == "ai_call" or note.get("source") in CALL_SOURCES)


def _is_scheduled_step(note):
    return str(note.get("call_key") or "").startswith("qualification_scheduled:") and note.get("kind") != "ai_call"


def _is_engine_result(note):
    return note.get("author") == "Qualification Engine" or "qualification_score" in note


def _old_result_fields(note):
    """Reads an engine result note saved before this change: 'NO_ANSWER · PENDING: reason\\nNo answer. Next try: …'."""
    body = str(note.get("body") or "")
    head = body.split("\n", 1)[0]
    fields = {}
    match = re.match(r"\s*([A-Z_]+)\s*·\s*([A-Z_]+)\s*:", head)
    if match:
        fields.update({"outcome": match.group(1), "lead_status": match.group(2)})
    next_try = re.search(r"Next try:\s*(.+?)\.?\s*$", body)
    if next_try:
        fields["next_try"] = next_try.group(1).strip()
    return fields


def _merge(members):
    """Folds the step notes of one call (oldest first) into the single entry the CRM shows."""
    members = sorted(members, key=lambda note: str(note.get("created_at") or ""))
    first, last = members[0], members[-1]
    merged = {"id": first.get("id"), "created_at": first.get("created_at"), "updated_at": last.get("updated_at") or last.get("created_at"),
              "kind": "ai_call", "source": "call_agent", "label": "AI call"}
    if all(member.get("source") == "call_agent" and member.get("author") == "Plivo" and not str(member.get("call_key") or "").startswith("qualification")
           for member in members):
        merged["label"] = "Inbound call" if (first.get("call_direction") or first.get("direction")) == "inbound" else "Call"
    refs = set()
    for member in members:
        refs |= note_refs(member)
        if member.get("source") == "lead_context_agent":
            continue
        if member.get("source") == "sarvam_inbound" and member.get("kind") != "ai_call":
            # The inbound wrap-up note: what the caller wanted, plus how the lead was matched.
            text = str(member.get("body") or "")
            merged.update({"label": "Inbound call", "direction": "inbound", "call_direction": "inbound",
                           "summary": text[len("Inbound call: "):] if text.startswith("Inbound call: ") else text,
                           "status": "no_conversation" if text.startswith("Short inbound call") else merged.get("status") or "ended"})
            continue
        for field in MERGED_FIELDS:
            if member.get(field) not in (None, ""):
                merged[field] = member[field]
        if member.get("kind") != "ai_call" and str(member.get("call_key") or "").startswith("qualification:"):
            # Old attempt notes put the error in the summary and the status in the outcome.
            merged["outcome"] = ""
            if member.get("status") in {"failed", "reconcile_required"} and member.get("summary") and member.get("summary") != member.get("status"):
                merged["error"] = member["summary"]
            merged["summary"] = ""
        elif member.get("kind") != "ai_call" and not _is_engine_result(member):
            merged["outcome"] = ""  # provider webhooks: the status is all they know
            merged["summary"] = ""
    results = [member for member in members if _is_engine_result(member)]
    if results:
        result = results[-1]
        merged.update({key: value for key, value in _old_result_fields(result).items() if result.get("kind") != "ai_call"})
        if result.get("kind") == "ai_call":
            merged.update({key: result[key] for key in ("outcome", "lead_status", "next_try", "attempt") if result.get(key)})
        if merged.get("label") != "Inbound call":
            merged["summary"] = result.get("summary") or ""
        merged["status"] = result.get("status") or merged.get("status")
        merged.pop("error", None)
    merged["call_refs"] = sorted(refs)
    merged["grouped_ids"] = [member.get("id") for member in members if member.get("id")]
    merged["body"] = render_call_line(merged)
    return merged


def collapse_call_notes(notes):
    """One entry per call attempt; manual and other notes pass through untouched and keep their order."""
    notes = [note for note in (notes or []) if isinstance(note, dict)]
    parent = {}

    def find(ref):
        parent.setdefault(ref, ref)
        while parent[ref] != ref:
            parent[ref] = parent[parent[ref]]
            ref = parent[ref]
        return ref

    keyed = []
    for index, note in enumerate(notes):
        refs = note_refs(note) if is_call_note(note) else set()
        if refs:
            refs = sorted(refs)
            for ref in refs[1:]:
                parent[find(ref)] = find(refs[0])
        keyed.append(refs)
    groups, order = {}, []
    for index, refs in enumerate(keyed):
        if refs:
            root = find(refs[0])
            if root not in groups:
                groups[root] = []
                order.append((index, root))
            groups[root].append(notes[index])
    placed = {index: root for index, root in order}
    call_times = [str(note.get("created_at") or "") for index, note in enumerate(notes)
                  if (keyed[index] and note.get("source") != "lead_context_agent") or str(note.get("call_key") or "").startswith("qualification_cancelled:")]
    out = []
    for index, note in enumerate(notes):
        if keyed[index]:
            if index not in placed:
                continue
            members = groups[placed[index]]
            if all(member.get("source") == "lead_context_agent" for member in members):
                continue  # a call briefing with no call note left: it lives on the call session
            if len(members) == 1 and members[0].get("kind") == "ai_call":
                out.append(members[0])
            else:
                out.append(_merge(members))
        elif _is_scheduled_step(note):
            # An old "call scheduled" step: hidden once a call was placed after it, else it is the pending attempt.
            if any(when >= str(note.get("created_at") or "") for when in call_times):
                continue
            pending = {**note, "kind": "ai_call", "label": "AI call", "status": "scheduled", "grouped_ids": [note.get("id")]}
            match = re.search(r"scheduled for (\S+?)\.?$", str(note.get("body") or ""))
            if match:
                pending["scheduled_for"] = match.group(1)
            pending["body"] = render_call_line(pending)
            out.append(pending)
        else:
            out.append(note)
    return out


def group_ids(notes, note_id):
    """Every stored note id behind the entry ``note_id`` names, so deleting a call entry removes all its steps."""
    for entry in collapse_call_notes(notes):
        ids = entry.get("grouped_ids") or [entry.get("id")]
        if note_id == entry.get("id") or note_id in ids:
            return set(ids) | {note_id}
    return {note_id}


def _find_entry(notes, refs, claim_scheduled):
    refs = set(refs)
    for index in range(len(notes) - 1, -1, -1):
        note = notes[index]
        if isinstance(note, dict) and note.get("kind") == "ai_call" and refs and note_refs(note) & refs:
            return index
    if claim_scheduled:
        for index in range(len(notes) - 1, -1, -1):
            note = notes[index]
            if isinstance(note, dict) and note.get("kind") == "ai_call" and note.get("status") == "scheduled" and not note_refs(note):
                return index
    return None


async def upsert_call_note(db, ws_id, lead_id, refs, changes, *, label="AI call", claim_scheduled=False, extra_set=None, new_entry=False):
    """Creates the call's note, or rewrites it in place: one note per call attempt, keyed by session and call ids.

    The write only lands if the notes are unchanged since they were read, so two webhooks for one call
    (or a note added at the same moment) are never lost; after a few clashes it writes anyway.
    """
    from crm import normalize_lead_note
    from models import now_iso
    query = {"workspace_id": ws_id, "_id": ObjectId(lead_id)}
    note = None
    for attempt in range(5):
        lead = await db.crm_leads.find_one(query, {"lead_notes": 1})
        if not lead:
            return None
        had_notes = "lead_notes" in lead
        current = list(lead.get("lead_notes") or [])
        index = None if new_entry else _find_entry(current, refs, claim_scheduled)
        now = now_iso()
        if index is None:
            note = normalize_lead_note({"body": label, "author": changes.get("author") or "AI call", "source": "call_agent"})
            note.update({"kind": "ai_call", "label": label})
        else:
            note = deepcopy(current[index])
        for key, value in changes.items():
            if value is not None and (value != "" or key in {"next_try", "error", "scheduled_for"}):
                note[key] = value
        note["call_refs"] = sorted(note_refs(note) | set(refs))
        note["updated_at"] = now
        note["body"] = render_call_line(note)
        updated = [*current]
        if index is None:
            updated.append(note)
        else:
            updated[index] = note
        guard = {**query, "lead_notes": lead.get("lead_notes")} if had_notes else {**query, "lead_notes": {"$exists": False}}
        result = await db.crm_leads.update_one(guard if attempt < 4 else query, {"$set": {"lead_notes": updated, "updated_at": now, **(extra_set or {})}})
        if getattr(result, "matched_count", 1):
            return note
    return note
