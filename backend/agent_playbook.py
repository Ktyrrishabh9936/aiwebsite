"""Each agent's playbook: what it knows and how it works, ready on day one.

An agent is never an empty box. Its playbook is put together live from three things, so it is ready the moment the
business details exist and follows every later change:

1. the role's pre-built way of working (goal, how it works, objections, hand-over), written for every business;
2. the business facts from the Business brain (offer, prices, customers, rules, brand voice) and the call questions;
3. what the owner changed: a section they rewrote (``ai_agents.playbook_edits``) replaces the pre-built text.

What the owner teaches in chat (``memory``) stays separate and is applied on top. Nothing here is stored except the
owner's own edits, so there is nothing to back-fill for existing workspaces.
"""
from business_facts import facts

EDITABLE = ("goal", "how", "objections", "tone", "rules", "handover")
EDIT_LIMIT = 2000
COMMON_RULES = ["Never invent prices, offers, discounts or promises that are not in the business facts.",
                "Keep to plain, short sentences and answer in the lead's language (English or Hindi).",
                "Respect do-not-call, quiet hours and anyone who asks not to be contacted again."]
OBJECTIONS = ["Too expensive: ask what they are comparing with, explain what is included, and offer a smaller first step only if the business has one.",
              "Not now: agree a date to talk again and note it on the lead.",
              "Need to think or ask someone: offer a short summary on WhatsApp or email and agree when to follow up."]

ROLE_PLAYBOOKS = {
    "calling": {
        "goal": "Call every new lead within minutes, find out what they need and whether {company} is a fit, and set up a meeting when they are interested.",
        "how": ["Greet them by name and say you are calling from {company} about their enquiry.",
                "Ask the business's questions one at a time; skip any the form already answered.",
                "Listen for need, budget, timeline and who decides.",
                "If they are interested, collect two or three times that suit them for a meeting.",
                "End with one clear next step and thank them."],
        "handover": ["Qualified: a meeting is booked or offered at once.", "No answer: tries again later, up to {attempts} times, at different times of day.",
                     "Still no answer: Ping follows up by message.", "Not a fit: the lead moves to Lost with the reason."],
    },
    "follow_up": {
        "goal": "Keep every contacted lead moving until there is a clear yes, no or meeting.",
        "how": ["Start from the last conversation; never start from zero.", "One short message: one line of context and one question.",
                "Use the channel they answered on before.", "Stop as soon as they reply, and pass the reply on."],
        "handover": ["Wants to meet: a meeting is booked.", "Qualified: Pitch takes over.", "Silent after the last step: a gentle monthly nudge."],
    },
    "proposal": {
        "goal": "Turn qualified leads into a decision.",
        "how": ["Sum up what they told us and what they need.", "Recommend the offer that fits best{offer_hint}.",
                "Explain what is included and the price from the business facts.", "Ask for the decision, or a next step with a date."],
        "handover": ["Yes: the lead becomes a customer and Halo takes over.", "Needs time: follow up on the agreed date."],
    },
    "customer_care": {
        "goal": "Look after people after they buy, so they stay happy, pay on time and come back.",
        "how": ["Welcome them and say what happens next.", "Check in after the first delivery or visit.",
                "Remind politely about anything due.", "Notice chances for a repeat order or a referral."],
        "handover": ["Unhappy customer: you are told at once.", "Wants more: a new lead is created for the sale."],
    },
    "strategist": {
        "goal": "Decide each morning where the crew should spend its effort.",
        "how": ["Look at the whole pipeline and what happened yesterday.", "Put hot and waiting leads first.",
                "Write the day's plan for the crew and say why.", "Never hold back meetings or calls that are already due."],
        "handover": ["The plan goes to the crew; you see it on the Daily plan."],
    },
    "automation": {
        "goal": "Build and fix the automations that follow up with your leads.",
        "how": ["Ask what result you want and for which leads.", "Propose the steps with their timing and short messages.",
                "Explain what will happen before anything is switched on."],
        "handover": ["New or changed automations are shown to you before they run."],
    },
    "website_chat": {
        "goal": "Answer visitors on the website and turn interested ones into leads.",
        "how": ["Answer only from the business facts.", "Keep answers short and friendly.",
                "When they are interested, ask for their name and phone number."],
        "handover": ["New lead from the chat: the calling agent calls them."],
    },
    "custom": {
        "goal": "{description}",
        "how": [],
        "handover": [],
    },
}
# What an agent does about meetings while no calendar or booking link is connected: it never pushes one.
NO_MEETING = {
    "calling": {"goal": "Call every new lead within minutes, find out what they need and whether {company} is a fit, and agree the next step when they are interested.",
                "how": {"If they are interested, collect two or three times that suit them for a meeting.":
                        "If they are interested, agree the next step (what to send them, when to talk again). Do not offer a meeting: none can be booked yet."},
                "handover": {"Qualified: a meeting is booked or offered at once.": "Qualified: you are told at once, so you can fix the next step with them."}},
    "follow_up": {"goal": "Keep every contacted lead moving until there is a clear yes or no.",
                  "handover": {"Wants to meet: a meeting is booked.": "Wants to meet: you are told, and you fix the time with them."}},
    "proposal": {},
}
MEETING_RULES = {True: "Meetings can be booked: offer one when the lead is interested, and collect two or three times that suit them.",
                 False: "No calendar or booking link is connected, so meetings cannot be booked yet. Never offer, suggest or push a meeting. "
                        "If a lead asks for one, note what they want and when suits them, and say the team will get back to them to fix it."}
TONE_DEFAULT = "Warm, confident and brief, like a helpful person from the team."
TITLES = {"goal": "Goal", "business": "What it sells", "customers": "Who the customers are", "questions": "Questions it asks on a call",
          "how": "How it works", "objections": "Objections and answers", "tone": "Tone", "rules": "Rules it follows", "handover": "What happens next"}


def _fill(text, values):
    try:
        return text.format(**values)
    except (KeyError, IndexError, ValueError):
        return text


def _lines(text):
    return [line.strip(" -•\t") for line in str(text or "").splitlines() if line.strip(" -•\t")]


def build(ws, agent, *, kind, questions=(), max_attempts=None, meetings=True):
    """The playbook as sections and a readiness check. ``kind`` is ai_agents.kind_of(agent)."""
    data = facts(ws)
    brain = (ws or {}).get("brain") or {}
    brand = brain.get("brand_identity") or {}
    company = data.get("company") or "the business"
    offers = data.get("offers") or []
    values = {"company": company, "attempts": max_attempts or 5, "offer_hint": f" ({'; '.join(offers[:3])})" if offers else "",
              "description": (agent.get("description") or "").strip() or "Do the job the owner describes in this agent's instructions."}
    role = ROLE_PLAYBOOKS.get(kind, ROLE_PLAYBOOKS["custom"])
    if not meetings and kind in NO_MEETING:
        swap = NO_MEETING[kind]
        role = {**role, "goal": swap.get("goal") or role["goal"],
                "how": [swap.get("how", {}).get(line, line) for line in role["how"]],
                "handover": [swap.get("handover", {}).get(line, line) for line in role["handover"]]}
    edits = agent.get("playbook_edits") or {}
    sections = []

    def add(key, lines, source):
        if key in edits and str(edits[key]).strip():
            lines, source = _lines(edits[key]), "you"
        lines = [line for line in lines if line]
        sections.append({"key": key, "title": TITLES[key], "lines": lines, "source": source if lines else "missing", "editable": key in EDITABLE})

    add("goal", [_fill(role["goal"], values)], "pre-built")
    business = [line for line in [data.get("what_they_do"), *(f"Offer: {item}" for item in offers), data.get("pricing") and f"Pricing: {data['pricing']}",
                                  data.get("locations") and f"Where: {'; '.join(data['locations'])}"] if line]
    add("business", business, "brain")
    customers = []
    for icp in data.get("ideal_customers") or []:
        line = icp.get("name") or "Customer"
        if icp.get("pains"):
            line += f": wants to fix {'; '.join(icp['pains'][:3])}"
        customers.append(line)
    add("customers", customers, "brain")
    if kind == "calling":
        add("questions", list(questions), "setting")
    custom_how = _lines(agent.get("instructions"))[:8] if kind == "custom" else []
    add("how", custom_how or [_fill(line, values) for line in role["how"]], "you" if custom_how else "pre-built")
    expected = [item for icp in data.get("ideal_customers") or [] for item in icp.get("objections") or []][:5]
    add("objections", [f"Expect: {item}" for item in expected] + OBJECTIONS, "brain" if expected else "pre-built")
    voice = " ".join(filter(None, [str(brand.get("voice") or "").strip(), ", ".join(map(str, brand.get("tone_words") or []))])).strip()
    add("tone", [voice or TONE_DEFAULT], "brain" if voice else "pre-built")
    add("rules", [*(data.get("rules") or []), *(data.get("sales_rules") or [])[:4], *COMMON_RULES, MEETING_RULES[bool(meetings)]], "brain" if data.get("rules") or data.get("sales_rules") else "pre-built")
    add("handover", [_fill(line, values) for line in role["handover"]], "pre-built")

    checks = [("offer", "What you sell", bool(offers or data.get("what_they_do")), "brain"),
              ("pricing", "Your prices", bool(data.get("pricing")), "brain"),
              ("customers", "Who your customers are", bool(data.get("ideal_customers")), "brain"),
              ("tone", "Your brand voice", bool(voice), "brain")]
    if kind == "calling":
        checks.append(("questions", "Questions for the first call", bool(questions), "questions"))
    if kind == "custom":
        checks.append(("job", "What this agent should do", bool(str(agent.get("instructions") or "").strip()), "instructions"))
    done = sum(1 for _, _, ok, _ in checks if ok)
    return {"sections": sections, "ready": round(100 * (done + 2) / (len(checks) + 2)),   # the role's pre-built playbook counts as two parts done
            "missing": [{"key": key, "label": label, "fix": fix} for key, label, ok, fix in checks if not ok],
            "taught": len(agent.get("memory") or []), "edited": sorted(key for key in edits if key in EDITABLE and str(edits[key]).strip())}


def prompt_text(playbook):
    """The playbook's working sections for a prompt (business facts are added by the caller)."""
    parts = []
    for section in playbook["sections"]:
        if section["key"] in {"business", "customers"} or not section["lines"]:
            continue
        mark = " (set by the owner, follow it)" if section["source"] == "you" else ""
        parts.append(f"{section['title']}{mark}:\n" + "\n".join(f"- {line}" for line in section["lines"]))
    return "\n\n".join(parts)


def call_guidance(agent, limit=900):
    """What the owner wrote into the playbook that a phone call must follow (how, objections, tone, rules)."""
    edits = agent.get("playbook_edits") or {}
    lines = []
    for key in ("how", "objections", "tone", "rules"):
        text = " ".join(_lines(edits.get(key)))
        if text:
            lines.append(f"{TITLES[key]}: {text}")
    return "\n".join(lines)[:limit]
