"""What the AI writes on a lead after it acts: the pipeline stage moves forward, and tags say what happened.

Rules:
- A stage only moves forward along the open pipeline (new → contacted → qualified → meeting → proposal), and only to a
  stage the workspace has. Won, lost, customer and custom stages are never touched here.
- The AI keeps its own tags in ``ai_tags``. A new result replaces the AI's earlier tags of the same group;
  tags a person added are never removed.
"""
from crm import ensure_crm_settings, now_iso, stage_change

OPEN_PIPELINE = ["new", "uncontacted", "contacted", "interested", "ai_qualified", "qualified", "meeting", "site_visit", "proposal", "negotiation"]

# Every tag the AI may set, by group, with its colour in the tag library.
CALL_TAGS = {
    "Hot Lead": "orange", "Warm Lead": "amber", "Cold Lead": "slate",
    "Qualified": "emerald", "Needs More Info": "amber", "Not Interested": "rose", "Do Not Call": "rose",
    "Callback Requested": "blue", "Not Reached": "slate", "Wrong Number": "rose",
    "Site Visit Requested": "cyan", "Meeting Requested": "cyan", "Decision Maker": "violet",
}
MEETING_TAGS = {"Meeting Booked": "emerald"}
NOT_REACHED = {"NO_ANSWER", "BUSY", "SWITCHED_OFF", "UNREACHABLE", "DROPPED_CALL", "TECHNICAL_ISSUE"}


def stage_after(current, target, keys):
    """The stage to move to, or None when the lead stays where it is."""
    current = str(current or "new")
    if target not in keys or current == target or current not in OPEN_PIPELINE or target not in OPEN_PIPELINE:
        return None
    return target if OPEN_PIPELINE.index(target) > OPEN_PIPELINE.index(current) else None


def call_tags(result):
    """Tags that describe one call result (a QualificationResult dumped to JSON)."""
    outcome = str(result.get("call_outcome") or "")
    status = str(result.get("lead_status") or "")
    data = result.get("qualification_data") or {}
    attrs = data.get("attributes") or {}
    tags = []
    temperature = result.get("lead_temperature")
    if temperature in {"HOT", "VERY_HOT"}:
        tags.append("Hot Lead")
    elif temperature == "WARM":
        tags.append("Warm Lead")
    elif temperature in {"COLD", "LOW"}:
        tags.append("Cold Lead")
    if outcome == "DND_REQUESTED":
        tags.append("Do Not Call")
    elif outcome in {"INVALID_NUMBER", "WRONG_NUMBER"}:
        tags.append("Wrong Number")
    elif outcome in NOT_REACHED:
        tags.append("Not Reached")
    elif outcome == "CALLBACK_REQUESTED":
        tags.append("Callback Requested")
    if data.get("not_interested"):
        tags.append("Not Interested")
    if status in {"QUALIFIED", "SALES_READY"}:
        tags.append("Qualified")
    elif status == "PARTIALLY_QUALIFIED":
        tags.append("Needs More Info")
    action = str(result.get("next_action") or "")
    if attrs.get("visit_requested") or action == "SITE_VISIT":
        tags.append("Site Visit Requested")
    if attrs.get("meeting_requested") or attrs.get("demo_requested") or action == "BOOK_DEMO":
        tags.append("Meeting Requested")
    if str(data.get("decision_maker_status") or "") == "decision_maker":
        tags.append("Decision Maker")
    return list(dict.fromkeys(tags))


def merged_tags(lead, group, new):
    """The lead's tags with the AI's earlier tags of ``group`` replaced by ``new``; returns (tags, ai_tags)."""
    tags = [str(t) for t in (lead.get("tags") or [])]
    ai = [str(t) for t in (lead.get("ai_tags") or [])]
    old = {t.casefold() for t in ai if t in group}
    kept = [t for t in tags if t.casefold() not in old]
    have = {t.casefold() for t in kept}
    added = [t for t in new if t.casefold() not in have]
    ai_kept = [t for t in ai if t not in group]
    # A tag a person had already added stays theirs, so it is not recorded as the AI's.
    person = {t.casefold() for t in tags} - {t.casefold() for t in ai}
    return (kept + added)[:50], list(dict.fromkeys(ai_kept + [t for t in new if t.casefold() not in person]))


async def add_to_library(db, ws_id, colours):
    settings = await ensure_crm_settings(db, ws_id)
    library = list(settings.get("tag_library") or [])
    known = {str(t.get("label") or "").casefold() for t in library}
    missing = [{"label": label, "color": colour} for label, colour in colours.items() if label.casefold() not in known]
    if missing and len(library) + len(missing) <= 200:
        await db.crm_settings.update_one({"workspace_id": ws_id}, {"$set": {"tag_library": library + missing, "updated_at": now_iso()}})


async def progress_updates(db, ws_id, lead, group, new_tags, target_stage=None):
    """The $set fields for new AI tags and a forward stage move. Also adds the tags to the workspace's tag library."""
    tags, ai_tags = merged_tags(lead, group, new_tags)
    updates = {"tags": tags, "ai_tags": ai_tags}
    if target_stage:
        settings = await ensure_crm_settings(db, ws_id)
        keys = {s.get("key") for s in settings.get("states") or []}
        stage = stage_after(lead.get("status"), target_stage, keys)
        if stage:
            updates["status"] = stage
            updates["_stage_change"] = stage_change(lead, stage, "AI", "ai")
    if new_tags:
        await add_to_library(db, ws_id, {t: group[t] for t in new_tags if t in group})
    return updates


def call_stage(result, keys=None):
    """Where a connected call moves the lead: qualified leads to the qualified stage, anyone reached to contacted."""
    status = str(result.get("lead_status") or "")
    outcome = str(result.get("call_outcome") or "")
    if status in {"QUALIFIED", "SALES_READY"}:
        return "ai_qualified"
    if outcome in {"CONNECTED", "CALLBACK_REQUESTED"} and status not in {"UNQUALIFIED", "JUNK"}:
        return "contacted"
    return None


def split_stage_change(updates, lead, source):
    """Pull the stage-history entry out of ``updates`` (or build one when ``status`` changed) for a separate $push."""
    entry = updates.pop("_stage_change", None)
    if not entry and "status" in updates:
        entry = stage_change(lead, updates["status"], "AI", source)
    if entry:
        entry["source"] = source
    return {"$push": {"stage_history": {"$each": [entry], "$slice": -100}}} if entry else {}
