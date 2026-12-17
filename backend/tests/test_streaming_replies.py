"""Real-time replies: Claude's text is streamed as answer_delta events; tool-call preambles are withdrawn."""
import asyncio
import json
from copy import deepcopy
from types import SimpleNamespace

import manager_agent
import manager_model


class FakeStream:
    def __init__(self, events, final):
        self.events, self.final = events, final

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    def __aiter__(self):
        async def gen():
            for event in self.events:
                yield event
        return gen()

    async def get_final_message(self):
        return self.final


def text_delta(text):
    return SimpleNamespace(type="content_block_delta", delta=SimpleNamespace(type="text_delta", text=text))


def tool_start():
    return SimpleNamespace(type="content_block_start", content_block=SimpleNamespace(type="tool_use"))


def usage():
    return SimpleNamespace(input_tokens=10, output_tokens=5, cache_read_input_tokens=0, cache_creation_input_tokens=0)


def test_stream_message_feeds_text_and_marks_tool_switch():
    seen = []

    async def on_text(text):
        seen.append(text)

    final = object()
    result = asyncio.run(manager_model.stream_message(FakeStream([text_delta("Let me "), text_delta("check."), tool_start()], final), on_text))
    assert result is final
    assert seen == ["Let me ", "check.", None]


def test_anthropic_turn_streams_text_and_still_returns_tool_calls(monkeypatch):
    final = SimpleNamespace(
        stop_reason="tool_use", usage=usage(),
        content=[SimpleNamespace(type="text", text="Looking it up."),
                 SimpleNamespace(type="tool_use", id="t1", name="search_leads", input={"query": "Asha"})])
    stream = FakeStream([text_delta("Looking "), text_delta("it up."), tool_start()], final)
    created = []

    class Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        beta = SimpleNamespace(messages=SimpleNamespace(stream=lambda **request: created.append(request) or stream))

    monkeypatch.setattr(manager_model.llm, "anthropic_client", lambda: Client())
    monkeypatch.setattr(manager_model.llm, "anthropic_params", lambda *a, **k: {"model": "m", "system": "s", "max_tokens": 10})
    pieces = []

    async def on_text(text):
        pieces.append(text)

    tools = [{"function": {"name": "search_leads", "description": "Find leads", "parameters": {"type": "object"}}}]
    reply, _usage = asyncio.run(manager_model.anthropic_tool_turn({"real": "m"}, "sys", [{"role": "user", "content": "hi"}], tools, on_text=on_text))
    assert pieces == ["Looking ", "it up.", None]
    assert reply["tool_calls"][0]["function"]["name"] == "search_leads"
    assert json.loads(reply["tool_calls"][0]["function"]["arguments"]) == {"query": "Asha"}
    assert created and created[0]["tools"][0]["name"] == "search_leads"


class Tools:
    registry = {"get_sales_briefing": {"schema": {"type": "function", "function": {"name": "get_sales_briefing", "description": "", "parameters": {"type": "object"}}},
                                       "label": "Read briefing", "section": "AI Manager", "agent": "AI Manager", "writes": False}}

    async def execute(self, name, args):
        return {"ok": True}


def run(replies_with_text):
    """replies_with_text: list of (pieces, reply). The fake model streams the pieces through on_text, then returns the reply."""
    events = []
    script = iter(replies_with_text)

    async def emit(event):
        events.append(deepcopy(event))

    async def save(_messages):
        return None

    async def model(model_id, system, messages, tools, on_text=None):
        pieces, reply = next(script)
        for piece in pieces:
            await on_text(piece)
        return reply

    model.streams = True
    body = manager_agent.AgentInput(message="hello", conversation_id="conversation-1", request_id="request-1", timezone="UTC")
    asyncio.run(manager_agent.run_loop({"_id": "w1", "name": "Studio"}, body, [], Tools(), emit, save, model=model))
    return events


def test_run_loop_streams_answer_then_sends_final_answer():
    text = "Here is your plan for today with three calls."
    events = run([(list(text[i:i + 5] for i in range(0, len(text), 5)), {"role": "assistant", "content": text})])
    kinds = [event["type"] for event in events]
    assert "answer_delta" in kinds
    assert kinds.index("answer_delta") < kinds.index("answer")
    assert "".join(event["delta"] for event in events if event["type"] == "answer_delta") == text
    assert events[-1]["type"] == "run_finished"


def test_tool_call_preamble_is_withdrawn_before_the_real_answer():
    call = {"role": "assistant", "content": "Let me check your briefing first.",
            "tool_calls": [{"id": "c1", "type": "function", "function": {"name": "get_sales_briefing", "arguments": "{}"}}]}
    events = run([(["Let me check your briefing first.", None], call),
                  (["All good today."], {"role": "assistant", "content": "All good today."})])
    kinds = [event["type"] for event in events]
    reset = kinds.index("answer_reset")
    assert reset < kinds.index("tool_started")
    after = "".join(event["delta"] for event in events[reset:] if event["type"] == "answer_delta")
    assert after == "All good today."
    assert [event for event in events if event["type"] == "answer"][0]["content"] == "All good today."


def test_models_that_do_not_stream_still_answer():
    events = []

    async def emit(event):
        events.append(event)

    async def save(_messages):
        return None

    async def model(model_id, system, messages, tools):
        return {"role": "assistant", "content": "Done."}

    body = manager_agent.AgentInput(message="hello", conversation_id="conversation-1", request_id="request-1", timezone="UTC")
    asyncio.run(manager_agent.run_loop({"_id": "w1"}, body, [], Tools(), emit, save, model=model))
    assert not [event for event in events if event["type"] == "answer_delta"]
    assert [event for event in events if event["type"] == "answer"][0]["content"] == "Done."


def test_live_only_events_are_not_stored():
    assert manager_agent.LIVE_ONLY == {"answer_delta", "answer_reset"}
