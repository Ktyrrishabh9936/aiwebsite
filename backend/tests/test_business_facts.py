"""The Business brain summary every agent reads, and the places that now read it live."""
from business_facts import business_facts, facts
from crm import effective_organization
from lead_context import deterministic_lead_context
from managed_voice import agent_brief, call_variables
from onboarding import brain_from_quick_start

WS = {
    "name": "Northlight",
    "brain": {
        "business_profile": {"company_name": "Northlight Studio", "industry": "Design", "description": "Websites for startups",
                             "offers": ["Website redesign", "Brand identity"], "pricing_summary": "From 2 lakh", "locations": ["Pune"],
                             "founders": ["Asha"]},
        "audience": {"icps": [{"name": "Funded founders", "pains": ["No time"], "objections": ["Too expensive"], "buying_triggers": ["New round"]}]},
        "goals_constraints": {"restrictions": ["No discounts above 10%"], "priorities": ["Fill Q1"], "publishing_cadence": "weekly"},
        "decision_memory": {"notes": ["Call before 11 AM"], "rejected": ["Cold WhatsApp"], "learned": [{"text": "Price objections fade after a portfolio"}]},
        "evidence": {"summary": "Loved by 40 startups"},
    },
    "sales_strategy": {"sections": [{"title": "Pricing", "body": "Quote ranges, never a fixed number on calls"}]},
    "brain_context_digest": "Brochure: three packages.",
}


def test_summary_holds_what_agents_need_and_drops_show_only_fields():
    text = business_facts(WS)
    for expected in ("Business: Northlight Studio", "Offers: Website redesign; Brand identity", "Pricing: From 2 lakh",
                     "Funded founders | pains: No time | objections: Too expensive | buys when: New round",
                     "Rules to respect: No discounts above 10%", "Owner's sales rules: Pricing: Quote ranges",
                     "Owner decisions to remember: Call before 11 AM; Avoid: Cold WhatsApp",
                     "Learned from past calls and deals: Price objections fade after a portfolio", "Owner's notes: Brochure: three packages."):
        assert expected in text
    for dropped in ("Asha", "weekly", "Loved by 40 startups"):
        assert dropped not in text


def test_long_brains_are_trimmed_from_the_end_and_older_copies_fill_gaps():
    text = business_facts({**WS, "brain_context_digest": "x " * 4000}, limit=600)
    assert len(text) <= 600 and text.startswith("Business: Northlight Studio") and "Offers:" in text
    bare = facts({"name": "Acme", "quick_start": {"offer": "Solar panels", "ideal_customer": "Home owners"}})
    assert bare["company"] == "Acme" and bare["offers"] == ["Solar panels"] and bare["ideal_customers"] == [{"name": "Home owners"}]
    assert business_facts({}) == ""


def test_calls_read_the_brain_live_with_voice_details_as_extra():
    brief = agent_brief({"business_details": "Ask for the plot size"}, business=business_facts(WS))
    assert brief.startswith("BUSINESS DETAILS\nBusiness: Northlight Studio") and "MORE FROM THE BUSINESS\nAsk for the plot size" in brief
    variables = call_variables({"agent_name": "Priya"}, workspace=WS)
    assert variables["business_name"] == "Northlight Studio" and "Too expensive" in variables["agent_brief"]
    assert "No additional business details." in agent_brief({})


def test_lead_context_falls_back_to_the_brain_and_carries_objections_and_rules():
    settings = {"fields": [], "states": []}
    text = deterministic_lead_context({"field_values": {}}, {}, settings, WS)
    assert "Offer: Northlight Studio" in text and "Website redesign" in text and "Target customer: Funded founders" in text
    assert "Common objections to be ready for: Too expensive" in text and "No discounts above 10%" in text
    own = deterministic_lead_context({"field_values": {}}, {"product_name": "Audit", "target_customer": "CTOs"}, settings, WS)
    assert "Offer: Audit" in own and "Target customer: CTOs" in own
    assert "Offer:" not in deterministic_lead_context({"field_values": {}}, {}, settings)


def test_settings_organisation_wins_over_the_brain_and_placeholders_do_not():
    workspace = {"brain": {"business_profile": {"company_name": "Brain Co"}, "organization": {"address": "Brain street", "document_accent_color": "#ff0000"}}}
    saved = {"organization": {"company_name": "Your company name", "address": "Owner street", "document_accent_color": "#000000"}}
    org = effective_organization(saved, workspace)
    assert org["company_name"] == "Brain Co" and org["address"] == "Owner street" and org["document_accent_color"] == "#ff0000"
    assert effective_organization({"organization": {"company_name": "Legal Pvt Ltd"}}, workspace)["company_name"] == "Legal Pvt Ltd"


def test_quick_start_answers_go_into_the_brain_without_flattening_it():
    assert brain_from_quick_start(WS, "Northlight Studio", "Website redesign, Brand identity", "Funded founders") is None
    brain = brain_from_quick_start(WS, "Northlight", "Websites; SEO", "Seed-stage SaaS founders")
    assert brain["business_profile"]["company_name"] == "Northlight" and brain["business_profile"]["offers"] == ["Websites", "SEO"]
    assert brain["audience"]["icps"][0] == {**WS["brain"]["audience"]["icps"][0], "name": "Seed-stage SaaS founders"}
    fresh = brain_from_quick_start({"name": "Acme"}, "Acme", "Solar panels", "Home owners")
    assert fresh["business_profile"] == {"company_name": "Acme", "offers": ["Solar panels"]} and fresh["audience"]["icps"] == [{"name": "Home owners"}]
