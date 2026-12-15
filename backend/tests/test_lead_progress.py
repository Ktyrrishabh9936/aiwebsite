from lead_progress import CALL_TAGS, MEETING_TAGS, call_stage, call_tags, merged_tags, stage_after

KEYS = {"new", "contacted", "ai_qualified", "meeting", "won", "lost"}


def test_stage_only_moves_forward_to_stages_the_workspace_has():
    assert stage_after("new", "contacted", KEYS) == "contacted"
    assert stage_after("ai_qualified", "contacted", KEYS) is None
    assert stage_after("won", "meeting", KEYS) is None
    assert stage_after("lost", "contacted", KEYS) is None
    assert stage_after("new", "meeting", {"new", "won"}) is None
    assert stage_after("custom_stage", "contacted", KEYS) is None


def test_call_tags_say_what_happened():
    result = {"call_outcome": "CONNECTED", "lead_status": "QUALIFIED", "lead_temperature": "HOT", "next_action": "SALES_CALL",
              "qualification_data": {"decision_maker_status": "decision_maker", "attributes": {"visit_requested": True}}}
    assert call_tags(result) == ["Hot Lead", "Qualified", "Site Visit Requested", "Decision Maker"]
    assert call_tags({"call_outcome": "NO_ANSWER", "lead_status": "PENDING"}) == ["Not Reached"]
    assert call_tags({"call_outcome": "CALLBACK_REQUESTED", "lead_status": "PENDING"}) == ["Callback Requested"]
    assert call_tags({"call_outcome": "CONNECTED", "lead_status": "UNQUALIFIED", "qualification_data": {"not_interested": True}}) == ["Not Interested"]
    assert set(call_tags({"call_outcome": "CONNECTED", "lead_status": "PARTIALLY_QUALIFIED"})) <= set(CALL_TAGS)


def test_call_stage():
    assert call_stage({"call_outcome": "CONNECTED", "lead_status": "QUALIFIED"}) == "ai_qualified"
    assert call_stage({"call_outcome": "CONNECTED", "lead_status": "PARTIALLY_QUALIFIED"}) == "contacted"
    assert call_stage({"call_outcome": "NO_ANSWER", "lead_status": "PENDING"}) is None


def test_new_ai_tags_replace_the_old_ones_and_keep_what_a_person_added():
    lead = {"tags": ["VIP", "Not Reached", "Hot Lead"], "ai_tags": ["Not Reached", "Meeting Booked"]}
    tags, ai = merged_tags(lead, CALL_TAGS, ["Hot Lead", "Qualified"])
    assert tags == ["VIP", "Hot Lead", "Qualified"]           # "Not Reached" was the AI's and is gone
    assert ai == ["Meeting Booked", "Qualified"]                # "Hot Lead" was added by a person, so it stays theirs
    tags, ai = merged_tags({"tags": tags, "ai_tags": ai}, MEETING_TAGS, [])
    assert tags == ["VIP", "Hot Lead", "Qualified"] and ai == ["Qualified"]


def test_snapshot_says_when_the_lead_was_called_and_what_comes_next():
    from crm_workspace import _follow_up_snapshot
    lead = {"status": "contacted", "last_call_at": "2026-12-14T11:52:26+00:00", "last_call_outcome": "CONNECTED",
            "qualification_call": {"status": "completed"}}
    meeting = {"_id": "m1", "start": "2026-12-15T08:30:00+00:00", "status": "confirmed", "owner_call": {"status": "not_needed", "at": "x"}}
    snap = _follow_up_snapshot(lead, [], meeting)
    assert snap["last_call"] == {"at": "2026-12-14T11:52:26+00:00", "outcome": "CONNECTED"}
    assert snap["next_call"] is None
    assert snap["meeting"]["status"] == "confirmed" and snap["meeting"]["owner_call"] == "not_needed"
    retry = _follow_up_snapshot({"status": "new", "qualification_call": {"status": "scheduled", "scheduled_for": "2026-12-15T05:00:00+00:00", "trigger_mode": "retry"}}, [])
    assert retry["next_call"]["at"] == "2026-12-15T05:00:00+00:00" and retry["meeting"] is None


def test_a_called_new_lead_is_not_told_to_make_first_contact():
    from crm_workspace import _follow_up_snapshot
    assert _follow_up_snapshot({"status": "new", "last_call_at": "2026-12-14T11:52:26+00:00"}, [])["suggested_action"] != "Make first contact"
    assert _follow_up_snapshot({"status": "new"}, [])["suggested_action"] == "Make first contact"


def test_ai_stage_moves_are_written_to_the_stage_history_as_the_ai():
    from lead_progress import split_stage_change
    updates = {"status": "contacted", "tags": []}
    push = split_stage_change(updates, {"status": "new"}, "ai_call")
    entry = push["$push"]["stage_history"]["$each"][0]
    assert (entry["from"], entry["to"], entry["by"], entry["source"]) == ("new", "contacted", "AI", "ai_call")
    assert "_stage_change" not in updates
    assert split_stage_change({"tags": []}, {"status": "new"}, "ai_call") == {}


def test_emails_always_come_from_salesmars_and_owner_mail_names_the_workspace(monkeypatch):
    import asyncio
    import connectors
    sent = []

    async def fake_send(transport, to_email, subject, html_body, from_name="", reply_to=""):
        sent.append((subject, from_name))

    async def no_connector(db, ws_id, kind):
        return None
    monkeypatch.setattr(connectors, "smtp_send", fake_send)
    monkeypatch.setattr(connectors, "get_connector", no_connector)
    monkeypatch.setattr(connectors, "platform_smtp", lambda: {"from_email": "x@y.z"})
    monkeypatch.delenv("SMTP_FROM_NAME", raising=False)
    ws = {"_id": "w1", "name": "Royal Estates"}
    asyncio.run(connectors.send_workspace_email(None, ws, "owner@example.com", "Your daily AI plan", "<p/>", to_owner=True))
    asyncio.run(connectors.send_workspace_email(None, ws, "lead@example.com", "Your meeting is confirmed · Royal Estates", "<p/>"))
    assert sent == [("Your daily AI plan · Royal Estates", "SalesMars by Arevei"), ("Your meeting is confirmed · Royal Estates", "SalesMars by Arevei")]
