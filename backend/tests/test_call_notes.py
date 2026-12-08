"""One lead note per call attempt. In-memory fake database only: no network, no real database."""
import asyncio

from bson import ObjectId

import plivo_calls
from call_notes import collapse_call_notes, group_ids, render_call_line, upsert_call_note
from memberships import visible_notes
from tests.fake_mongo import FakeDb

WS = "111111111111111111111111"


def run(coro):
    return asyncio.run(coro)


def old_call_notes():
    """Step notes one call left before this change, oldest first."""
    return [
        {"id": "sched", "body": "AI qualification call scheduled for 2026-12-08T09:00:00+00:00.", "source": "call_agent", "author": "System",
         "call_key": "qualification_scheduled:lead:2026-12-08T09:00:00+00:00", "status": "scheduled", "created_at": "2026-12-08T08:00:00+00:00"},
        {"id": "manual", "body": "Prefers WhatsApp", "author": "Sarah", "created_at": "2026-12-08T08:30:00+00:00"},
        {"id": "ctx", "body": "Prepared the dynamic campaign and CRM briefing for this qualification call.", "source": "lead_context_agent",
         "author": "Lead Context Agent", "call_key": "lead_context:S1", "created_at": "2026-12-08T09:00:00+00:00"},
        {"id": "queued", "body": "AI qualification call queued", "source": "call_agent", "author": "Plivo", "session_id": "S1",
         "call_key": "qualification:2026-12-08T09:00:01:queued", "status": "queued", "outcome": "queued", "summary": "queued", "created_at": "2026-12-08T09:00:01+00:00"},
        {"id": "started", "body": "AI qualification call started", "source": "call_agent", "author": "Plivo", "session_id": "S1", "call_uuid": "U1", "call_id": "U1",
         "call_key": "qualification:U1:started", "status": "started", "outcome": "started", "summary": "started", "created_at": "2026-12-08T09:00:02+00:00"},
        {"id": "hook", "body": "Outbound Plivo call no-answer", "source": "call_agent", "author": "Plivo", "call_uuid": "U1", "call_id": "U1",
         "call_key": "U1:no-answer:outbound_status", "status": "no-answer", "outcome": "no-answer", "duration": "0", "created_at": "2026-12-08T09:01:00+00:00"},
        {"id": "result", "body": "NO_ANSWER · PENDING: The lead did not answer.\nNo answer. Next try: Tue 09 Dec, 5:30 PM.", "source": "call_agent",
         "author": "Qualification Engine", "call_id": "U1", "call_key": "result", "status": "scheduled", "qualification_score": None, "summary": "",
         "created_at": "2026-12-08T09:01:05+00:00"},
    ]


def test_old_step_notes_fold_into_one_entry_per_call():
    out = collapse_call_notes(old_call_notes())
    assert [note["id"] for note in out] == ["manual", "ctx"]  # scheduled step hidden: the call it led to was placed
    call = out[1]
    assert call["kind"] == "ai_call"
    assert call["body"] == "AI call · no answer · next try Tue 09 Dec, 5:30 PM"
    assert set(call["grouped_ids"]) == {"ctx", "queued", "started", "hook", "result"}
    assert out[0]["body"] == "Prefers WhatsApp"  # manual notes untouched


def test_two_calls_stay_two_entries_and_an_unplaced_schedule_shows_as_pending():
    notes = old_call_notes() + [
        {"id": "q2", "body": "AI qualification call started", "source": "call_agent", "author": "Plivo", "session_id": "S2", "call_uuid": "U2",
         "call_key": "qualification:U2:started", "status": "started", "created_at": "2026-12-09T12:00:00+00:00"},
        {"id": "sched2", "body": "AI qualification call scheduled for 2026-12-10T09:00:00+00:00.", "source": "call_agent",
         "call_key": "qualification_scheduled:lead:2026-12-10T09:00:00+00:00", "status": "scheduled", "created_at": "2026-12-09T12:05:00+00:00"},
    ]
    out = collapse_call_notes(notes)
    calls = [note for note in out if note.get("kind") == "ai_call"]
    assert [call["body"] for call in calls] == ["AI call · no answer · next try Tue 09 Dec, 5:30 PM", "AI call · placing", "AI call · scheduled"]
    assert calls[2]["scheduled_for"] == "2026-12-10T09:00:00+00:00"


def test_old_failed_attempt_shows_its_reason_and_inbound_notes_fold():
    failed = {"id": "f", "body": "AI qualification call failed: Provider unavailable", "source": "call_agent", "session_id": "S9",
              "call_key": "qualification:x:failed", "status": "failed", "outcome": "failed", "summary": "Provider unavailable", "created_at": "2026-12-08T10:00:00+00:00"}
    inbound = [
        {"id": "r", "body": "CONNECTED · QUALIFIED: Budget fits", "author": "Qualification Engine", "source": "call_agent", "call_id": "I1",
         "qualification_score": 80, "summary": "Wants a 2BHK", "created_at": "2026-12-08T11:00:00+00:00"},
        {"id": "w", "body": "Inbound call: Asked about 2BHK prices. New lead created from this call.", "source": "sarvam_inbound", "call_id": "I1",
         "created_at": "2026-12-08T11:00:01+00:00"},
    ]
    out = collapse_call_notes([failed, *inbound])
    assert out[0]["body"] == "AI call · failed: Provider unavailable"
    assert out[1]["body"] == "Inbound call · qualified · Asked about 2BHK prices. New lead created from this call."
    assert len(out) == 2


def test_render_connected_call_with_duration_attempt_and_summary():
    line = render_call_line({"outcome": "CONNECTED", "lead_status": "QUALIFIED", "duration": "185", "summary": "Wants a site visit on Sunday.", "attempt": 2})
    assert line == "AI call · 3 min · qualified · 2nd try · Wants a site visit on Sunday."


def test_member_view_and_delete_use_the_same_grouping():
    notes = old_call_notes()
    member_notes = visible_notes({"lead_notes": notes + [{"id": "p", "body": "secret", "source": "private"}]})
    assert [note["id"] for note in member_notes] == ["manual", "ctx"]
    assert group_ids(notes, "ctx") == {"ctx", "queued", "started", "hook", "result"}
    assert group_ids(notes, "manual") == {"manual"}


def test_one_call_writes_one_note_updated_in_place():
    db = FakeDb()
    lead_id = ObjectId()
    db.crm_leads.docs.append({"_id": lead_id, "workspace_id": WS, "field_values": {"phone": "+918299752170"}, "qualification_call": {},
                              "lead_notes": [{"id": "manual", "body": "Prefers WhatsApp", "author": "Sarah", "created_at": "2026-12-08T08:00:00+00:00"}]})

    async def scenario():
        await plivo_calls.record_qualification_attempt(db, WS, str(lead_id), "queued", {"to_number": "+918299752170"}, session_id="S1")
        await plivo_calls.record_qualification_attempt(db, WS, str(lead_id), "started", {"to_number": "+918299752170"}, {"request_uuid": "U1"}, session_id="S1")
        await upsert_call_note(db, WS, str(lead_id), ["c:U1"], {"status": "no-answer"})
        await upsert_call_note(db, WS, str(lead_id), ["c:U1"], {"author": "Qualification Engine", "outcome": "NO_ANSWER", "lead_status": "PENDING",
                                                                 "attempt": 2, "next_try": "Tue 9 Dec, 5:30 PM", "status": "scheduled"})
    run(scenario())
    lead = db.crm_leads.docs[0]
    assert len(lead["lead_notes"]) == 2
    call = lead["lead_notes"][1]
    assert call["body"] == "AI call · no answer · 2nd try · next try Tue 9 Dec, 5:30 PM"
    assert set(call["call_refs"]) == {"s:S1", "c:U1"}
    assert lead["qualification_call"]["status"] == "started"  # the qualification state still lands with the note
    assert [row["status"] for row in db[plivo_calls.COLLECTION].docs] == ["queued", "started"]  # steps kept in the call log
    assert collapse_call_notes(lead["lead_notes"]) == lead["lead_notes"]


def test_scheduled_entry_becomes_the_call_and_a_cancel_updates_it():
    db = FakeDb()
    lead_id, other = ObjectId(), ObjectId()
    db.crm_leads.docs += [{"_id": lead_id, "workspace_id": WS, "qualification_call": {}, "lead_notes": []},
                          {"_id": other, "workspace_id": WS, "qualification_call": {}}]

    async def scenario():
        await upsert_call_note(db, WS, str(lead_id), [], {"status": "scheduled", "next_try": "Tue 9 Dec, 9:30 AM"}, claim_scheduled=True)
        first = db.crm_leads.docs[0]["lead_notes"][0]["body"]
        await plivo_calls.record_qualification_attempt(db, WS, str(lead_id), "queued", {}, session_id="S1")
        await upsert_call_note(db, WS, str(other), [], {"status": "scheduled", "next_try": "Wed 10 Dec, 9:30 AM"}, claim_scheduled=True)
        await upsert_call_note(db, WS, str(other), [], {"status": "cancelled", "next_try": ""}, claim_scheduled=True)
        return first
    first = run(scenario())
    assert first == "AI call · scheduled for Tue 9 Dec, 9:30 AM"
    notes = db.crm_leads.docs[0]["lead_notes"]
    assert len(notes) == 1 and notes[0]["body"] == "AI call · placing" and notes[0]["session_id"] == "S1"
    assert [note["body"] for note in db.crm_leads.docs[1]["lead_notes"]] == ["AI call · cancelled"]  # a lead with no notes field yet
