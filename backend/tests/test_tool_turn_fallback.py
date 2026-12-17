"""tool_turn falls back to the default Claude model when the workspace's chosen model fails (no real model is called)."""
import asyncio

import pytest

import llm_service as llm
import manager_model


def test_a_failing_chosen_model_falls_back_to_default(monkeypatch):
    used = []

    async def fake(model_id, system, messages, tools, on_text=None):
        used.append(model_id)
        if model_id != llm.DEFAULT_MODEL:
            raise RuntimeError("401 Unauthorized")
        return {"role": "assistant", "content": "Hello"}

    monkeypatch.setattr(manager_model, "_tool_turn", fake)
    answer = asyncio.run(manager_model.tool_turn("openai.gpt-oss-120b", "sys", [], []))
    assert answer["content"] == "Hello" and used == ["openai.gpt-oss-120b", llm.DEFAULT_MODEL]


def test_the_default_model_failing_is_not_retried(monkeypatch):
    used = []

    async def fake(model_id, system, messages, tools, on_text=None):
        used.append(model_id)
        raise RuntimeError("down")

    monkeypatch.setattr(manager_model, "_tool_turn", fake)
    with pytest.raises(RuntimeError):
        asyncio.run(manager_model.tool_turn(llm.DEFAULT_MODEL, "sys", [], []))
    assert used == [llm.DEFAULT_MODEL]


def test_no_retry_after_text_was_already_streamed(monkeypatch):
    async def fake(model_id, system, messages, tools, on_text=None):
        await on_text("Half an ans")
        raise RuntimeError("cut off")

    async def sink(text):
        return None

    monkeypatch.setattr(manager_model, "_tool_turn", fake)
    with pytest.raises(RuntimeError):
        asyncio.run(manager_model.tool_turn("claude-opus-5-5", "sys", [], [], on_text=sink))
