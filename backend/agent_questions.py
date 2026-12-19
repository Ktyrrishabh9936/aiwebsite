"""Questions the crew asks the owner.

When an agent meets something its business details, files and memory do not cover (a website visitor's question it
could not answer, a gap the sales strategist noticed while planning, anything an agent wants to know for next time), it
saves one short question here instead of guessing. The owner sees the count on that agent, answers once, and the answer
becomes part of that agent's memory, so every later chat, call and plan uses it.

Stored in ``agent_questions``: workspace_id, agent_id, agent_name, agent_role, question, context, source, status
(open | answered | dismissed), answer, asked_count, created_at, updated_at, answered_at.
"""
import re

from bson import ObjectId
from fastapi import HTTPException

OPEN_LIMIT = 40          # open questions kept per agent; older ones are dismissed when a new one comes
SOURCES = {"website_chat": "Website chat", "chat": "Chat with you", "plan": "Daily plan", "call": "A call", "agent": "Its work", "meeting": "After a meeting"}
NUDGE_HOURS, NUDGES = 24, 3   # an unanswered meeting question is asked again once a day, three times


def clean(value, limit):
    return re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", " ".join(str(value or "").split()))[:limit]


def key_of(text):
    return re.sub(r"[^a-z0-9 ]", "", clean(text, 300).lower())


async def ask(db, ws_id, agent, question, context="", source="agent", lead=None, meeting_id="", notify=True):
    """Save one question for the owner. The same open question again only counts up. Never raises; returns the row or None.

    ``lead`` ({id, name}) ties the question to one lead: its answer is kept on that lead (not in the agent's memory) and
    makes the sales strategist plan that lead again. A new question tells the owner (bell and push)."""
    from ai_ops import utcnow
    try:
        text = clean(question, 300)
        if len(text) < 6 or not agent:
            return None
        now = utcnow().isoformat()
        agent_id = str(agent.get("_id") or agent.get("id") or "")
        key = key_of(text) + (f" {meeting_id}" if meeting_id else "")
        same = await db.agent_questions.find_one({"workspace_id": ws_id, "agent_id": agent_id, "key": key, "status": "open"})
        if same:
            await db.agent_questions.update_one({"_id": same["_id"]}, {"$set": {"updated_at": now, "context": clean(context, 500) or same.get("context", "")},
                                                                       "$inc": {"asked_count": 1}})
            return {**same, "asked_count": int(same.get("asked_count") or 1) + 1}
        row = {"_id": ObjectId(), "workspace_id": ws_id, "agent_id": agent_id, "agent_name": agent.get("name") or "", "agent_role": agent.get("role") or "custom",
               "question": text, "key": key, "context": clean(context, 500), "source": source if source in SOURCES else "agent", "status": "open",
               "answer": "", "asked_count": 1, "created_at": now, "updated_at": now,
               "lead_id": str((lead or {}).get("id") or ""), "lead_name": clean((lead or {}).get("name"), 80), "meeting_id": str(meeting_id or ""), "nudges": 0}
        await db.agent_questions.insert_one(row)
        if notify:
            await tell(db, ws_id, text if meeting_id else f"{row['agent_name'] or 'Your crew'} has a question", clean(context, 200) if meeting_id else text)
        open_rows = await db.agent_questions.find({"workspace_id": ws_id, "agent_id": agent_id, "status": "open"}, {"_id": 1, "created_at": 1}).sort("created_at", -1).to_list(OPEN_LIMIT + 20)
        for old in open_rows[OPEN_LIMIT:]:
            await db.agent_questions.update_one({"_id": old["_id"]}, {"$set": {"status": "dismissed", "updated_at": now, "dismissed_by": "limit"}})
        return row
    except Exception:
        return None


async def tell(db, ws_id, title, body):
    """Bell and push for the owner; never raises."""
    try:
        from lead_plans import tell_owner
        ws = await db.workspaces.find_one({"_id": ObjectId(ws_id)}) if ObjectId.is_valid(ws_id) else None
        if ws:
            await tell_owner(db, ws, title, body, f"/app/w/{ws_id}/agents?view=team", kind="info")
    except Exception:
        pass


def row_out(row):
    return {"id": str(row["_id"]), "agent_id": row.get("agent_id") or "", "agent_name": row.get("agent_name") or "", "agent_role": row.get("agent_role") or "",
            "question": row.get("question") or "", "context": row.get("context") or "", "source": row.get("source") or "agent",
            "source_label": SOURCES.get(row.get("source"), "Its work"), "status": row.get("status") or "open", "answer": row.get("answer") or "",
            "asked_count": int(row.get("asked_count") or 1), "created_at": row.get("created_at"), "answered_at": row.get("answered_at"),
            "lead_id": row.get("lead_id") or "", "lead_name": row.get("lead_name") or "", "meeting_id": row.get("meeting_id") or ""}


async def listing(db, ws_id, status="open", limit=100):
    query = {"workspace_id": ws_id}
    if status != "all":
        query["status"] = status
    rows = await db.agent_questions.find(query).sort("created_at", -1).to_list(limit)
    open_rows = rows if status == "open" else await db.agent_questions.find({"workspace_id": ws_id, "status": "open"}, {"agent_id": 1}).to_list(1000)
    counts = {}
    for row in open_rows:
        counts[row.get("agent_id") or ""] = counts.get(row.get("agent_id") or "", 0) + 1
    return {"items": [row_out(row) for row in rows], "open_by_agent": counts, "open": sum(counts.values())}


async def find_open(db, ws_id, question_id):
    if not ObjectId.is_valid(question_id):
        raise HTTPException(404, "Question not found")
    row = await db.agent_questions.find_one({"_id": ObjectId(question_id), "workspace_id": ws_id})
    if not row:
        raise HTTPException(404, "Question not found")
    if row.get("status") != "open":
        raise HTTPException(409, "This question was already answered or dismissed")
    return row


async def answer(db, ws_id, question_id, text):
    """The owner's answer goes into the asking agent's memory ("When asked …: …") and closes the question. An answer
    about one lead (how a meeting went) is kept on that lead instead, and the sales strategist plans that lead again."""
    from ai_agents import add_memory
    from ai_ops import add_lead_note, utcnow
    row = await find_open(db, ws_id, question_id)
    reply = clean(text, 1500 if row.get("lead_id") else 600)
    if len(reply) < 2:
        raise HTTPException(422, "Write the answer first")
    if row.get("lead_id") and ObjectId.is_valid(row["lead_id"]):
        now = utcnow().isoformat()
        title = "Meeting outcome" if row.get("meeting_id") else "Your answer"
        await add_lead_note(db, ws_id, row["lead_id"], f"{row['question']}\n{reply}", title, source="owner")
        due = f"meeting:{row['meeting_id']}" if row.get("meeting_id") else f"answer:{row['_id']}"
        await db.crm_leads.update_one({"_id": ObjectId(row["lead_id"]), "workspace_id": ws_id},
                                      {"$set": {"ai_ops.meeting_outcome" if row.get("meeting_id") else "ai_ops.owner_answer": reply, "ai_ops.plan_due": due}})
        await db.agent_questions.update_one({"_id": row["_id"]}, {"$set": {"status": "answered", "answer": reply, "answered_at": now, "updated_at": now}})
        return {"ok": True, "learned": "", "lead_id": row["lead_id"]}
    agent = await db.ai_agents.find_one({"_id": ObjectId(row["agent_id"]), "workspace_id": ws_id}) if ObjectId.is_valid(row.get("agent_id") or "") else None
    learned = None
    if agent:
        try:
            learned, _ = await add_memory(db, agent, f"When asked \"{row['question'][:120]}\": {reply}"[:300], "owner_answer")
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
    now = utcnow().isoformat()
    await db.agent_questions.update_one({"_id": row["_id"]}, {"$set": {"status": "answered", "answer": reply, "answered_at": now, "updated_at": now}})
    return {"ok": True, "learned": (learned or {}).get("text") or ""}


async def dismiss(db, ws_id, question_id):
    from ai_ops import utcnow
    row = await find_open(db, ws_id, question_id)
    now = utcnow().isoformat()
    await db.agent_questions.update_one({"_id": row["_id"]}, {"$set": {"status": "dismissed", "dismissed_by": "owner", "updated_at": now}})
    return {"ok": True}


async def answered_lines(db, ws_id, limit=12):
    """Recent answers, as short lines for the sales strategist's prompt."""
    rows = await db.agent_questions.find({"workspace_id": ws_id, "status": "answered"}).sort("answered_at", -1).to_list(limit)
    return [f"{row.get('question')} → {row.get('answer')}"[:260] for row in rows]


async def open_lines(db, ws_id, limit=10):
    rows = await db.agent_questions.find({"workspace_id": ws_id, "status": "open"}).sort("created_at", -1).to_list(limit)
    return [row.get("question") for row in rows]


async def nudge_tick(db, now, scope=None):
    """Ask again about a meeting the owner has not told us about: once a day, three times. After the last time the
    strategist plans the lead with what it has. Returns how many reminders went out."""
    from datetime import timedelta
    query = {"status": "open", "meeting_id": {"$gt": ""}, "nudges": {"$lt": NUDGES},
             "updated_at": {"$lte": (now - timedelta(hours=NUDGE_HOURS)).isoformat()}}
    if scope:
        query["workspace_id"] = {"$in": scope}
    sent = 0
    for row in await db.agent_questions.find(query).to_list(20):
        claimed = await db.agent_questions.update_one({"_id": row["_id"], "updated_at": row["updated_at"]},
                                                      {"$set": {"updated_at": now.isoformat()}, "$inc": {"nudges": 1}})
        if not claimed.modified_count:
            continue
        await tell(db, row["workspace_id"], f"Still waiting: how did the meeting with {row.get('lead_name') or 'your lead'} go?",
                   "Tell your crew what was agreed so the next step fits.")
        if int(row.get("nudges") or 0) + 1 >= NUDGES and ObjectId.is_valid(row.get("lead_id") or ""):
            await db.crm_leads.update_one({"_id": ObjectId(row["lead_id"]), "workspace_id": row["workspace_id"], "ai_ops.plan_due": {"$in": [None, ""]}},
                                          {"$set": {"ai_ops.plan_due": f"meeting:{row['meeting_id']}"}})
        sent += 1
    return sent
