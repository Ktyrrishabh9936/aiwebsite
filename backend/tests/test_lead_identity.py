"""One person, one lead: someone already in the CRM is recognised by phone (any format) or email (any case)."""
import asyncio

import pytest
from bson import ObjectId
from fastapi import HTTPException

import crm
import lead_identity
from tests.fake_mongo import FakeDb


def run(coro):
    return asyncio.run(coro)


def lead(ws_id, phone="", email="", status="new", **extra):
    return {"_id": ObjectId(), "workspace_id": ws_id, "deleted_at": None, "status": status, "phone": phone, "email": email,
            "field_values": {"phone": phone, "email": email, "full_name": extra.pop("name", "Asha")}, "updated_at": "2026-12-01T00:00:00+00:00", **extra}


def test_the_same_number_in_any_format_and_the_same_email_in_any_case_is_one_person():
    db, ws_id = FakeDb(), "w1"
    known = lead(ws_id, phone="+91 98765-43210", email="Asha@Example.com")
    run(db.crm_leads.insert_one(known))
    run(db.crm_leads.insert_one(lead("other", phone="+919876543210")))           # another workspace never matches
    for phone in ("9876543210", "919876543210", "p:+919876543210", "098765 43210"):
        assert run(lead_identity.find_person(db, ws_id, phone=phone))["_id"] == known["_id"]
    assert run(lead_identity.find_person(db, ws_id, email="  asha@example.COM "))["_id"] == known["_id"]
    assert run(lead_identity.find_person(db, ws_id, phone="98765")) is None       # too short to be sure
    assert run(lead_identity.find_person(db, ws_id, phone="9876543211")) is None
    run(db.crm_leads.update_one({"_id": known["_id"]}, {"$set": {"deleted_at": "2026-12-02"}}))
    assert run(lead_identity.find_person(db, ws_id, phone="9876543210")) is None   # trashed leads are not reused


def test_an_open_lead_is_preferred_over_a_lost_one_and_a_return_is_recorded_on_it():
    db, ws_id = FakeDb(), "w1"
    lost = lead(ws_id, phone="9876543210", status="lost", updated_at="2026-12-10T00:00:00+00:00")
    open_one = lead(ws_id, phone="+91 9876543210", email="", status="contacted")
    run(db.crm_leads.insert_one(lost)); run(db.crm_leads.insert_one(open_one))
    found = run(lead_identity.find_person(db, ws_id, phone="9876543210"))
    assert found["_id"] == open_one["_id"]
    run(lead_identity.came_back(db, ws_id, found, "Website chat", email="asha@example.com", detail="Wants 3 rooms"))
    stored = run(db.crm_leads.find_one({"_id": open_one["_id"]}))
    assert stored["email"] == "asha@example.com" and stored["enquiry_count"] == 1
    assert stored["timeline"][-1]["label"] == "Enquired again through Website chat"
    assert len(db.crm_leads.docs) == 2


def test_adding_someone_already_in_the_crm_by_hand_is_refused_with_their_name():
    db, ws_id = FakeDb(), "w1"
    run(db.crm_leads.insert_one(lead(ws_id, phone="+919876543210", name="Asha Rao")))
    with pytest.raises(HTTPException) as refused:
        run(crm.refuse_known_person(db, ws_id, {"field_values": {"phone": "98765 43210"}}))
    assert refused.value.status_code == 409 and "Asha Rao is already in your CRM" in refused.value.detail
    run(crm.refuse_known_person(db, ws_id, {"field_values": {"phone": "9123456780"}}))   # a new person is fine
