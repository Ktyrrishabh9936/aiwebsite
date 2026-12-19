"""Every agent is a character: a name and a face. Owner names are never overwritten."""
import asyncio

import pytest
from bson import ObjectId

import ai_agents
from ai_ops import stable_id
from tests.fake_mongo import FakeDb


def test_new_crew_gets_its_characters():
    db, ws_id = FakeDb(), str(ObjectId())
    agents = {agent["role"]: agent for agent in asyncio.run(ai_agents.ensure_agents(db, ws_id))}
    assert {role: (agent["name"], agent["character"]) for role, agent in agents.items()} == {
        "first_call": ("Calling agent", "rova"), "strategist": ("Sales strategist", "orbit"), "follow_up": ("Follow-up agent", "ping"),
        "proposal": ("Proposal agent", "pitch"), "website_chat": ("Website chat agent", "echo")}   # plain job names; customer care and the automation builder are retired


def test_existing_crew_takes_character_names_only_where_the_owner_never_renamed():
    db, ws_id = FakeDb(), str(ObjectId())
    old = [
        {"_id": stable_id("ai_agent", ws_id, "follow_up"), "role": "follow_up", "name": "Follow-up Agent", "kind": "follow_up"},
        {"_id": stable_id("ai_agent", ws_id, "proposal"), "role": "proposal", "name": "Deal Closer", "kind": "proposal"},
        {"_id": stable_id("ai_agent", ws_id, "first_call"), "role": "first_call", "name": "First Call Agent"},
        {"_id": ObjectId(), "role": "custom", "name": "Site Visit Agent", "kind": "custom", "builtin": False},
    ]
    for doc in old:
        asyncio.run(db.ai_agents.insert_one({"workspace_id": ws_id, "builtin": doc.get("builtin", True), "enabled": True, "order": 0, **doc}))
    agents = {agent["name"]: agent for agent in asyncio.run(ai_agents.ensure_agents(db, ws_id))}
    assert agents["Follow-up agent"]["character"] == "ping"           # default name: plain job name, face added
    assert agents["Deal Closer"]["character"] == "pitch"              # renamed by the owner: name kept, face added
    assert agents["Calling agent"]["role"] == "first_call"            # the oldest default name upgrades too
    assert agents["Site Visit Agent"]["character"] == "pulse"         # an owner agent gets the spare face
    assert "Website chat agent" in agents and "Sales strategist" in agents   # missing standard agents are added


def test_new_agents_get_unused_friendly_names_and_faces():
    assert ai_agents.spare_name(["Rova", "Nova", "juno"]) == "Kiro"
    assert ai_agents.spare_name(list(ai_agents.NAME_POOL)) == "Agent 2"
    assert ai_agents.spare_name(list(ai_agents.NAME_POOL) + ["Agent 2"]) == "Agent 3"
    assert ai_agents.spare_character({"rova", "orbit"}) == "pulse"
    assert ai_agents.spare_character({"pulse"}) == "custom"


def test_owner_can_only_choose_a_known_face():
    assert ai_agents.AgentFields(character="halo").character == "halo"
    with pytest.raises(ValueError):
        ai_agents.AgentFields(character="dragon")


def test_view_shows_character_and_role_title():
    view = ai_agents.agent_view({"_id": ObjectId(), "name": "Ping", "role": "follow_up", "character": "ping", "enabled": True, "builtin": True},
                                {"voice": {}, "email": {}, "calendar": {}}, [])
    assert (view["name"], view["character"], view["title"]) == ("Ping", "ping", "Follow-up agent")
    odd = ai_agents.agent_view({"_id": ObjectId(), "name": "X", "role": "custom", "character": "nope", "enabled": True}, {"voice": {}, "email": {}, "calendar": {}}, [])
    assert (odd["character"], odd["title"]) == ("custom", "Custom agent")
