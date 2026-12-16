"""One compact, ordered summary of what the business is, read live by every agent.

The Business brain (`workspaces.brain`) is the single home for what the business sells, to whom and under which rules.
Calls, lead plans, the daily plan and the AI Manager all read it through this module, so an edit on the Brain page
reaches the very next call or plan. Older copies (quick start answers, the sales-strategy answers) are used only when
the brain has nothing for that line.

The text is built most-important-first and every section is capped, so a long brain is trimmed at the end
(owner notes) rather than losing the offer or the customer description.
"""

MAX_ITEMS = 8
ICP_LIMIT = 3


def _clean(value, limit=400):
    if isinstance(value, (list, tuple)):
        value = "; ".join(_clean(item, limit) for item in value if _clean(item, limit))
    elif isinstance(value, dict):
        value = value.get("text") or ""
    return " ".join(str(value or "").split())[:limit]


def _list(value, limit=160, count=MAX_ITEMS):
    if isinstance(value, str):
        value = [value]
    if not isinstance(value, (list, tuple)):
        return []
    out = []
    for item in value:
        text = _clean(item, limit)
        if text and text not in out:
            out.append(text)
        if len(out) >= count:
            break
    return out


def _icps(brain, ws):
    audience = (brain or {}).get("audience") or {}
    icps = []
    for icp in (audience.get("icps") or [])[:ICP_LIMIT]:
        if not isinstance(icp, dict):
            continue
        entry = {"name": _clean(icp.get("name"), 120)}
        for key in ("pains", "objections", "buying_triggers", "motivations"):
            values = _list(icp.get(key), 140, 5)
            if values:
                entry[key] = values
        if len(entry) > 1 or entry["name"]:
            icps.append(entry)
    old_triggers = _list(audience.get("buying_triggers"), 140, 5)   # older brains kept one list for the whole workspace
    if old_triggers and icps and "buying_triggers" not in icps[0]:
        icps[0]["buying_triggers"] = old_triggers
    return icps


def facts(ws):
    """The business facts as a dict of short values (empty keys left out)."""
    ws = ws or {}
    brain = ws.get("brain") or {}
    profile = brain.get("business_profile") or {}
    sales = ws.get("sales_profile") or {}
    quick = ws.get("quick_start") or {}
    goals = brain.get("goals_constraints") or {}
    memory = brain.get("decision_memory") or {}
    strategy = ws.get("sales_strategy") or {}

    out = {
        "company": _clean(profile.get("company_name") or ws.get("name"), 160),
        "industry": _clean(profile.get("industry"), 160),
        "what_they_do": _clean(profile.get("description"), 700),
        "offers": _list(profile.get("offers")) or _list(_clean(sales.get("offerings") or quick.get("offer"), 600), 600, 1),
        "pricing": _clean(profile.get("pricing_summary"), 400),
        "locations": _list(profile.get("locations"), 80),
        "ideal_customers": _icps(brain, ws),
    }
    if not out["ideal_customers"]:
        described = _clean(sales.get("ideal_customer") or quick.get("ideal_customer"), 500)
        if described:
            out["ideal_customers"] = [{"name": described}]
    rules = _list(goals.get("restrictions")) + _list(_clean(sales.get("constraints"), 500), 500, 1)
    out["rules"] = rules[:MAX_ITEMS]
    out["priorities"] = _list(goals.get("priorities"))
    out["remember"] = (_list(memory.get("notes")) + _list(memory.get("approved"))
                       + [f"Avoid: {item}" for item in _list(memory.get("rejected"))])[:MAX_ITEMS]
    out["learned"] = _list(memory.get("learned"), 200, 6)
    out["sales_rules"] = [f"{_clean(item.get('title'), 80)}: {_clean(item.get('body'), 400)}".strip(": ")
                          for item in (strategy.get("sections") or [])[:6] if isinstance(item, dict) and (item.get("title") or item.get("body"))]
    out["owner_notes"] = _clean(" ".join(filter(None, [_clean(sales.get("notes"), 800), str(ws.get("brain_context_digest") or "")])), 1500)
    return {key: value for key, value in out.items() if value}


def _icp_line(icp):
    parts = [icp.get("name") or "Customer"]
    for key, label in (("pains", "pains"), ("objections", "objections"), ("buying_triggers", "buys when"), ("motivations", "wants")):
        if icp.get(key):
            parts.append(f"{label}: {'; '.join(icp[key])}")
    return " | ".join(parts)


LABELS = [
    ("company", "Business"), ("industry", "Industry"), ("what_they_do", "What they do"), ("offers", "Offers"),
    ("pricing", "Pricing"), ("locations", "Locations"), ("ideal_customers", "Ideal customers"), ("rules", "Rules to respect"),
    ("sales_rules", "Owner's sales rules"), ("priorities", "Priorities"), ("remember", "Owner decisions to remember"),
    ("learned", "Learned from past calls and deals"), ("owner_notes", "Owner's notes"),
]


def business_facts(ws, limit=2500):
    """Plain text for a prompt, most important first, at most `limit` characters ("" when nothing is known)."""
    data, lines = facts(ws), []
    for key, label in LABELS:
        value = data.get(key)
        if not value:
            continue
        if key == "ideal_customers":
            lines.append(f"{label}:")
            lines.extend(f"- {_icp_line(icp)}" for icp in value)
        elif isinstance(value, list):
            lines.append(f"{label}: {'; '.join(value)}")
        else:
            lines.append(f"{label}: {value}")
    text = "\n".join(lines)
    return text if len(text) <= limit else text[:max(0, limit - 1)].rstrip() + "…"
