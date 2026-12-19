"""One person, one lead: recognise someone who is already in the CRM before a new lead is created.

Every way a lead arrives (website chat, booking page, landing-page form, Google Sheet / Meta ads row, inbound call,
a lead added by hand or by a team member) asks ``find_person`` first. A match is the same phone number written in any
format (the last 10 digits are compared, so "+91 98765-43210", "919876543210" and "p:+919876543210" are one number)
or the same email in any letter case. When the person is found, the existing lead is used and ``came_back`` records
the new enquiry on it; no second lead is made.
"""
import re
from datetime import datetime, timezone

PHONE_DIGITS = 10


def phone_key(value):
    """The last 10 digits of a phone number, or "" when it has fewer (too short to be sure it is the same number)."""
    digits = "".join(ch for ch in str(value or "") if ch.isdigit())
    return digits[-PHONE_DIGITS:] if len(digits) >= PHONE_DIGITS else ""


def email_key(value):
    text = str(value or "").strip().lower()
    return text if "@" in text and "." in text.split("@")[-1] else ""


def phone_pattern(key):
    """Matches any stored number that ends in these 10 digits, whatever spaces, dashes or prefix it was saved with."""
    return r"\D*".join(key) + r"\D*$"


def rank(lead):
    """Open leads first, then customers, then lost ones; within each, the most recently active."""
    customer = lead.get("customer_status") == "customer" or lead.get("status") == "won"
    group = 2 if lead.get("status") == "lost" else 1 if customer else 0
    return group, -_stamp(lead)


def _stamp(lead):
    value = lead.get("updated_at") or lead.get("created_at") or ""
    try:
        moment = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return (moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)).timestamp()
    except ValueError:
        return 0.0


async def find_person(db, ws_id, phone="", email="", exclude_id=None):
    """The existing lead for this phone or email in the workspace, or None. Trashed and test leads never match."""
    matches = []
    key = phone_key(phone)
    if key:
        pattern = {"$regex": phone_pattern(key)}
        matches += [{"phone": pattern}, {"field_values.phone": pattern}]
    mail = email_key(email)
    if mail:
        exact = {"$regex": f"^{re.escape(mail)}$", "$options": "i"}
        matches += [{"email": exact}, {"field_values.email": exact}]
    if not matches:
        return None
    query = {"workspace_id": ws_id, "deleted_at": None, "is_test_lead": {"$ne": True}, "$or": matches}
    if exclude_id is not None:
        query["_id"] = {"$ne": exclude_id}
    found = await db.crm_leads.find(query).to_list(20)
    return sorted(found, key=rank)[0] if found else None


async def came_back(db, ws_id, lead, source_label, *, name="", phone="", email="", detail="", now=None):
    """Record a new enquiry from someone already in the CRM on their existing lead, and fill contact details it lacks."""
    now = now or datetime.now(timezone.utc).isoformat()
    values = lead.get("field_values") or {}
    updates = {"updated_at": now, "last_enquiry_at": now, "last_enquiry_source": str(source_label or "")[:80]}
    for key, value in (("full_name", name), ("phone", phone), ("email", email)):
        if value and not (values.get(key) or lead.get(key)):
            updates[f"field_values.{key}"] = value
            updates[key] = value
    entry = {"type": "returned", "label": f"Enquired again through {source_label}", "detail": str(detail or "")[:300], "created_at": now}
    await db.crm_leads.update_one({"_id": lead["_id"], "workspace_id": ws_id},
                                  {"$set": updates, "$inc": {"enquiry_count": 1}, "$push": {"timeline": {"$each": [entry], "$slice": -200}}})
    return str(lead["_id"])
