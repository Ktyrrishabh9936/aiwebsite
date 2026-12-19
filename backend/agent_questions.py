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
SOURCES = {"website_chat": "Website chat", "chat": "Chat with you", "plan": "Daily plan", "call": "A call", "agent": "Its work"}


def clean(value, limit):
    return re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", " ".join(str(value or "").split()))[:limit]


def key_of(text):
    return re.sub(r"[^a-z0-9 ]", "", clean(text, 300).lower())


async def ask(db, ws_id, agent, question, context="", source="agent"):
    """Save one question for the owner. The same open question again only counts up. Never raises; returns the row or None."""
    from ai_ops import utcnow
    try:
        text = clean(question, 300)
        if len(text) < 6 or not agent:
            return None
        now = utcnow().isoformat()
        agent_id = str(agent.get("_id") or agent.get("id") or "")
        key = key_of(text)
        same = await db.agent_questions.find_one({"workspace_id": ws_id, "agent_id": agent_id, "key": key, "status": "open"})
        if same:
            await db.agent_questions.update_one({"_id": same["_id"]}, {"$set": {"updated_at": now, "context": clean(context, 500) or same.get("context", "")},
                                                                       "$inc": {"asked_count": 1}})
            return {**same, "asked_count": int(same.get("asked_count") or 1) + 1}
        row = {"_id": ObjectId(), "workspace_id": ws_id, "agent_id": agent_id, "agent_name": agent.get("name") or "", "agent_role": agent.get("role") or "custom",
               "question": text, "key": key, "context": clean(context, 500), "source": source if source in SOURCES else "agent", "status": "open",
               "answer": "", "asked_count": 1, "created_at": now, "updated_at": now}
        await db.agent_questions.insert_one(row)
        open_rows = await db.agent_questions.find({"workspace_id": ws_id, "agent_id": agent_id, "status": "open"}, {"_id": 1, "created_at": 1}).sort("created_at", -1).to_list(OPEN_LIMIT + 20)
        for old in open_rows[OPEN_LIMIT:]:
            await db.agent_questions.update_one({"_id": old["_id"]}, {"$set": {"status": "dismissed", "updated_at": now, "dismissed_by": "limit"}})
        return row
    except Exception:
        return None


def row_out(row):
    return {"id": str(row["_id"]), "agent_id": row.get("agent_id") or "", "agent_name": row.get("agent_name") or "", "agent_role": row.get("agent_role") or "",
            "question": row.get("question") or "", "context": row.get("context") or "", "source": row.get("source") or "agent",
            "source_label": SOURCES.get(row.get("source"), "Its work"), "status": row.get("status") or "open", "answer": row.get("answer") or "",
            "asked_count": int(row.get("asked_count") or 1), "created_at": row.get("created_at"), "answered_at": row.get("answered_at")}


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
    """The owner's answer goes into the asking agent's memory ("When asked …: …") and closes the question."""
    from ai_agents import add_memory
    from ai_ops import utcnow
    row = await find_open(db, ws_id, question_id)
    reply = clean(text, 600)
    if len(reply) < 2:
        raise HTTPException(422, "Write the answer first")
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
