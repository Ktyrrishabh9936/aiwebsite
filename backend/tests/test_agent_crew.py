"""The AI crew as specialists: memory from the training chat, a new agent setting itself up, the AI Manager handing
work to a specialist, and the MCP connector client."""
import asyncio
import json
from copy import deepcopy
from unittest.mock import AsyncMock

import httpx
import pytest
from bson import ObjectId

import agent_chat
import ai_agents
import manager_agent
import mcp_connectors
from manager_tools import ManagerTools
from tests.fake_mongo import FakeDb


def call(name, arguments=None, call_id="c1"):
    return {"role": "assistant", "content": "", "tool_calls": [{"id": call_id, "type": "function", "function": {"name": name, "arguments": json.dumps(arguments or {})}}]}


def say(text):
    return {"role": "assistant", "content": text}


@pytest.fixture
def crew(monkeypatch):
    db = FakeDb()
    ws = {"_id": ObjectId(), "name": "Studio", "model_id": "test", "brain": {"business_profile": {"company_name": "Studio", "offers": ["Interior design"]}}}
    asyncio.run(db.workspaces.insert_one(ws))
    monkeypatch.setattr(ManagerTools, "authorize", AsyncMock(return_value=None))
    agents = asyncio.run(ai_agents.ensure_agents(db, str(ws["_id"])))
    return db, ws, {agent["role"]: agent for agent in agents}


def loop(ws, tools, replies, message="hello"):
    events = []

    async def emit(event):
        events.append(deepcopy(event))

    async def save(_messages):
        return None

    model = AsyncMock(side_effect=replies)
    body = manager_agent.AgentInput(message=message, conversation_id="conversation-1", request_id="request-1", timezone="Asia/Kolkata")
    asyncio.run(manager_agent.run_loop(ws, body, [], tools, emit, save, model=model))
    return events, model


# ------------------------------------------------------------ the standard crew
def test_standard_crew_has_specialists_and_older_agents_get_their_kind(monkeypatch):
    db, ws_id = FakeDb(), str(ObjectId())
    from ai_ops import stable_id
    old = {"_id": stable_id("ai_agent", ws_id, "first_call"), "workspace_id": ws_id, "role": "first_call", "builtin": True, "name": "First Call Agent",
           "instructions": "Be brief.", "actions": ["call"], "categories": ["new"], "stages": [], "enabled": True, "order": 0}
    asyncio.run(db.ai_agents.insert_one(old))
    agents = asyncio.run(ai_agents.ensure_agents(db, ws_id))
    by_role = {agent["role"]: agent for agent in agents}
    assert set(by_role) == {"first_call", "follow_up", "proposal", "customer_care", "strategist", "automation", "website_chat"}
    assert by_role["first_call"]["kind"] == "calling" and by_role["first_call"]["name"] == "Calling agent"
    assert by_role["first_call"]["instructions"] == "Be brief."      # the owner's words survive the upgrade
    assert agents[0]["role"] == "strategist"                         # specialists are listed, but never picked for a lead
    assert ai_agents.pick_agent(agents, "new", "new", "call")["role"] == "first_call"
    assert "tools" not in by_role["automation"] and by_role["website_chat"]["knowledge"] == []   # no per-agent tool lists any more


def test_agent_prompt_carries_instructions_memory_and_business_facts(crew):
    db, ws, agents = crew
    agent = {**agents["follow_up"], "instructions": "Always offer a site visit.", "memory": [{"id": "m1", "text": "Never call after 7 pm."}]}
    prompt = ai_agents.agent_prompt(ws, agent)
    assert "follow-up specialist" in prompt and "Always offer a site visit." in prompt and "Never call after 7 pm." in prompt
    assert "Interior design" in prompt


# ------------------------------------------------------------ training chat
def test_training_chat_saves_what_the_agent_learns_once(crew):
    db, ws, agents = crew
    agent = agents["follow_up"]
    tools = agent_chat.AgentTools(db, ws, None, agent, "chat")
    tools.begin({}, "From now on never call after 7 pm")
    from manager_tools import REGISTRY
    assert set(REGISTRY) <= set(tools.registry)                                          # every agent has every capability
    assert {"remember", "set_instructions", "read_knowledge", "ask_agent"} <= set(tools.registry)
    events, _ = loop(ws, tools, [call("remember", {"text": "Never call leads after 7 pm."}), call("remember", {"text": "never call leads after 7 pm."}, "c2"),
                                 say("Got it, no calls after 7 pm.")])
    saved = asyncio.run(db.ai_agents.find_one({"_id": agent["_id"]}))
    assert [item["text"] for item in saved["memory"]] == ["Never call leads after 7 pm."]
    learned = [event for event in events if event["type"] == "learned"]
    assert len(learned) == 1 and learned[0]["text"] == "Never call leads after 7 pm." and learned[0]["agent"] == "Follow-up Agent"
    assert events[-1]["status"] == "completed"
    assert "Never call leads after 7 pm." in ai_agents.agent_prompt(ws, saved)


def test_a_new_agent_writes_its_own_job_from_the_conversation(crew):
    db, ws, _ = crew
    created = asyncio.run(_new_agent(db, ws))
    assert agent_chat.mode_for(created) == "setup"
    tools = agent_chat.AgentTools(db, ws, None, created, "setup")
    assert "set_instructions" in tools.registry
    system = asyncio.run(agent_chat.agent_system(db, ws, created, "setup"))
    assert "brand-new agent" in system and "Pipeline stages" in system and "DATA" in system
    result = asyncio.run(tools.execute("set_instructions", {"name": "Renewal agent", "description": "Checks in before contracts end.",
                                                             "instructions": "You check in with customers a month before their contract ends."}))
    saved = asyncio.run(db.ai_agents.find_one({"_id": created["_id"]}))
    assert result["saved"] and saved["name"] == "Renewal agent"
    assert agent_chat.mode_for(saved) == "chat"
    with pytest.raises(ValueError, match="stages"):
        asyncio.run(tools.execute("set_instructions", {"description": "x", "instructions": "You call leads about renewals every month.", "actions": ["call"]}))


async def _new_agent(db, ws):
    ws_id = str(ws["_id"])
    from ai_ops import utcnow
    doc = {"_id": ObjectId(), "workspace_id": ws_id, "role": "custom", "kind": "custom", "builtin": False, "name": "New agent", "description": "", "instructions": "",
           "enabled": True, "categories": [], "stages": [], "actions": [], "memory": [], "knowledge": [],
           "order": 20, "created_at": utcnow().isoformat(), "updated_at": utcnow().isoformat()}
    await db.ai_agents.insert_one(doc)
    return doc


# ------------------------------------------------------------ the AI Manager hands work over
def test_manager_hands_a_task_to_a_specialist_and_reports_its_answer(crew, monkeypatch):
    db, ws, agents = crew
    strategist = agents["strategist"]
    asyncio.run(db.ai_ops_runs.insert_one({"workspace_id": str(ws["_id"]), "day": "2026-12-16", "created_at": "2026-12-16T03:00:00+00:00",
                                           "strategy": {"headline": "Chase the qualified leads"}, "action_counts": {"calls": 3}}))
    manager = ManagerTools(db, ws, None)
    manager.begin({}, "What is today's focus?")
    manager.crew = asyncio.run(agent_chat.crew_brief(db, str(ws["_id"])))
    assert any(item["agent_id"] == str(strategist["_id"]) for item in manager.crew)
    replies = [call("ask_agent", {"agent_id": str(strategist["_id"]), "task": "Summarise today's plan"}, "m1"),   # manager
               call("read_daily_plan", {}, "s1"), say("Today: chase the qualified leads, 3 calls planned."),   # specialist
               say("Your strategist says: chase the qualified leads.")]                                          # manager
    events, model = loop(ws, manager, replies, "What is today's focus?")
    specialist_step = next(event for event in events if event.get("tool") == "read_daily_plan" and event["type"] == "tool_finished")
    assert specialist_step["delegated_to"] == "Sales Strategist" and specialist_step["agent"] == "Sales Strategist"
    handed = next(event for event in events if event.get("tool") == "ask_agent" and event["type"] == "tool_finished")
    assert handed["handed_to"] == "Sales Strategist" and "chase the qualified leads" in handed["summary"]
    assert "Session context" in model.call_args_list[0].args[1] and "crew" in model.call_args_list[0].args[1]
    specialist_system = model.call_args_list[1].args[1]
    assert "sales strategist" in specialist_system and "handed you the task" in specialist_system and "AI Manager" in specialist_system
    tool_result = json.loads(next(m for m in model.call_args_list[3].args[2] if m.get("role") == "tool" and m.get("tool_call_id") == "m1")["content"])
    assert tool_result["answer"].startswith('<agent_answer source="Sales Strategist">')   # a teammate's answer reaches the lead as data
    assert [event["type"] for event in events].count("answer") == 1   # only the manager answers the owner
    assert events[-1]["status"] == "completed"


def test_specialist_changes_follow_the_owners_confirmation_rules(crew):
    db, ws, agents = crew
    manager = ManagerTools(db, ws, None)
    manager.begin({}, "Switch it on")
    child = agent_chat.AgentTools.child_of(manager, agents["automation"])
    assert child.known_leads is manager.known_leads and child.gate and not child.confirmed
    assert child.needs_confirmation("switch_automation", {})
    server = {"_id": ObjectId(), "slug": "crm", "name": "Other CRM", "tools": [{"name": "create_contact", "input_schema": {"type": "object", "properties": {}}, "read_only": False},
                                                                              {"name": "find", "input_schema": {"type": "object", "properties": {}}, "read_only": True}]}
    agent = {**agents["automation"], "connectors": [str(server["_id"])]}
    tools = agent_chat.AgentTools(db, ws, None, agent, "chat", [server])
    tools.begin({}, "add them")
    assert tools.needs_confirmation("mcp__crm__create_contact", {}) and not tools.needs_confirmation("mcp__crm__find", {})
    confirmed = agent_chat.AgentTools(db, ws, None, agent, "chat", [server])
    confirmed.begin({"pending_proposal": True}, "yes go ahead")
    assert not confirmed.needs_confirmation("mcp__crm__create_contact", {})
    with pytest.raises(ValueError, match="switched off"):
        asyncio.run(agent_chat.delegate(manager, str(ObjectId()), "anything"))


# ------------------------------------------------------------ MCP connectors
def mcp_server(handler):
    seen = []

    def respond(request):
        body = json.loads(request.content)
        seen.append(body)
        return handler(body, request)
    return httpx.MockTransport(respond), seen


def test_mcp_client_handshakes_lists_and_calls_tools_over_json_and_sse():
    def handler(body, request):
        method = body["method"]
        if method == "initialize":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": {"protocolVersion": "2025-06-18"}}, headers={"mcp-session-id": "abc"})
        if method == "notifications/initialized":
            assert request.headers["mcp-session-id"] == "abc"
            return httpx.Response(202)
        if method == "tools/list":
            assert request.headers["x-api-key"] == "secret"
            result = {"tools": [{"name": "find_order", "description": "Find an order", "inputSchema": {"type": "object", "properties": {"id": {"type": "string"}}},
                                 "annotations": {"readOnlyHint": True}}, {"name": "refund", "inputSchema": {"$schema": "x"}}]}
            text = "event: message\ndata: " + json.dumps({"jsonrpc": "2.0", "id": body["id"], "result": result}) + "\n\n"
            return httpx.Response(200, text=text, headers={"content-type": "text/event-stream"})
        if method == "tools/call":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": {"content": [{"type": "text", "text": "Order 42 shipped"}], "isError": False}})
        return httpx.Response(400)

    transport, seen = mcp_server(handler)

    async def scenario():
        async with mcp_connectors.McpClient("https://mcp.example.com/mcp", {"x-api-key": "secret"}, transport) as client:
            tools = await client.list_tools()
            result = await client.call_tool("find_order", {"id": "42"})
        return tools, result

    tools, result = asyncio.run(scenario())
    normalised = [mcp_connectors.normalise_tool(item) for item in tools]
    assert [tool["name"] for tool in normalised] == ["find_order", "refund"]
    assert normalised[0]["read_only"] and not normalised[1]["read_only"]
    assert normalised[1]["input_schema"] == {"type": "object", "properties": {}}
    assert result == {"text": "Order 42 shipped", "is_error": False}
    assert [body["method"] for body in seen] == ["initialize", "notifications/initialized", "tools/list", "tools/call"]
    entries = mcp_connectors.tool_entries({"_id": ObjectId(), "slug": "shop", "name": "Shop", "tools": normalised}, "Customer Care Agent")
    assert set(entries) == {"mcp__shop__find_order", "mcp__shop__refund"} and entries["mcp__shop__refund"]["writes"]


def test_mcp_errors_are_readable_and_private_addresses_are_refused(monkeypatch):
    transport, _ = mcp_server(lambda body, request: httpx.Response(401))

    async def refused():
        async with mcp_connectors.McpClient("https://mcp.example.com/mcp", {}, transport) as client:
            await client.list_tools()

    with pytest.raises(mcp_connectors.McpError, match="refused the key"):
        asyncio.run(refused())
    transport, _ = mcp_server(lambda body, request: httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "error": {"message": "Unknown tool"}}))

    async def errored():
        async with mcp_connectors.McpClient("https://mcp.example.com/mcp", {}, transport) as client:
            client.initialized = True
            await client.call_tool("x", {})

    with pytest.raises(mcp_connectors.McpError, match="Unknown tool"):
        asyncio.run(errored())
    from fastapi import HTTPException
    monkeypatch.delenv("MCP_ALLOW_PRIVATE", raising=False)
    for url in ("http://mcp.example.com/mcp", "https://127.0.0.1/mcp", "https://169.254.169.254/latest"):
        with pytest.raises(HTTPException):
            asyncio.run(mcp_connectors.check_url(url))
