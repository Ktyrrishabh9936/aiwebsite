import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { AgentWorkspace } from "./AgentWorkspace";
import { useAiStatus } from "./AiStatus";
import { loadManagerConversation, getManagerRun } from "../lib/managerAgent";

jest.mock("./AiStatus", () => ({ useAiStatus: jest.fn(), aiErrorMessage: () => "Please retry the connection." }));
jest.mock("./ChatText", () => ({ ChatText: ({ text }) => <span>{text}</span> }));
jest.mock("../lib/managerAgent", () => ({
  conversationId: () => "conversation-test", newManagerId: () => "request-test",
  loadManagerConversation: jest.fn(async () => ({ messages: [], runs: [] })),
  getManagerRun: jest.fn(async () => ({ run_id: "run-test", status: "completed", events: [] })),
}));
let container, root, run;
const ws = { id: "one", name: "My business" };
beforeEach(() => {
  loadManagerConversation.mockResolvedValue({ messages: [], runs: [] });
  getManagerRun.mockResolvedValue({ run_id: "run-test", status: "completed", events: [] });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  run = jest.fn(async (message, history, update) => update("Here is your plan."));
  useAiStatus.mockReturnValue({ state: "untested", run });
});
afterEach(() => { act(() => root.unmount()); container.remove(); delete window.SpeechRecognition; localStorage.clear(); jest.clearAllMocks(); });
const button = (text) => Array.from(container.querySelectorAll("button")).find((node) => node.textContent.includes(text));

test("side panels toggle and are remembered; activity opens by itself when the AI starts working", async () => {
  const toggle = (label) => container.querySelector(`.am-chat-head [aria-label="${label}"]`);
  run.mockImplementationOnce(async (message, history, update, options) => {
    options.onEvent({ type: "tool_started", status: "running", run_id: "r1", operation_id: "o1", event_id: "e1", label: "Finding leads", section: "CRM", agent: "AI Manager" });
    options.onEvent({ type: "answer_delta", delta: "Here is" });   // live-only pieces never become activity rows
    update("Here is your plan.");
  });
  await act(async () => root.render(<AgentWorkspace ws={ws} active />));
  expect(toggle("Where it works").getAttribute("aria-pressed")).toBe("false");
  expect(toggle("Activity").getAttribute("aria-pressed")).toBe("false");
  await act(async () => toggle("Where it works").click());
  expect(toggle("Where it works").getAttribute("aria-pressed")).toBe("true");
  expect(container.querySelector(".agent-space").getAttribute("data-galaxy")).toBe("true");
  expect(JSON.parse(localStorage.getItem("salesmars_ai_panels"))).toEqual({ galaxy: true, activity: false });

  await act(async () => button("What should I focus on today?").click());
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(toggle("Activity").getAttribute("aria-pressed")).toBe("true");
  expect(container.querySelectorAll("#agent-activity [data-status]")).toHaveLength(1);
  expect(JSON.parse(localStorage.getItem("salesmars_ai_panels")).activity).toBe(false);   // opening by itself is not a saved choice
  expect(container.querySelector('[role="log"]').textContent).toContain("Here is your plan.");
  expect(button("What should I focus on today?")).toBeUndefined();   // starter prompts only on an empty chat
  expect(document.activeElement).toBe(container.querySelector("textarea"));

  act(() => root.unmount()); root = createRoot(container);
  await act(async () => root.render(<AgentWorkspace ws={ws} active />));
  expect(toggle("Where it works").getAttribute("aria-pressed")).toBe("true");
});

test("activity restores saved changes and distinguishes pending delegation from a completed call", async () => {
  loadManagerConversation.mockResolvedValue({ messages: [{ role: "assistant", content: "Follow-up saved." }], runs: [{
    run_id: "saved-run", status: "completed", events: [
      { run_id: "saved-run", operation_id: "save", type: "tool_finished", status: "completed", writes: true, label: "Scheduling a human follow-up", agent: "AI Manager", section: "CRM", summary: "Saved in workspace" },
      { run_id: "saved-run", operation_id: "call", type: "tool_finished", status: "delegated", writes: true, label: "Delegating initial qualification", agent: "Qualification agent", section: "AI Agents", job: { state: "started" } },
    ],
  }] });
  await act(async () => root.render(<AgentWorkspace ws={ws} active={false} />));
  expect(container.textContent).toContain("1 saved changes");
  expect(container.textContent).toContain("1 pending delegations");
  expect(container.querySelector('[data-status="delegated"]').textContent).toContain("Qualification: started");
  expect(container.querySelector('[role="log"]').textContent).toContain("Follow-up saved.");
});

test("interrupted work stops spinning and does not count as a saved change", async () => {
  loadManagerConversation.mockResolvedValue({ messages: [], runs: [{ run_id: "stopped", status: "interrupted", events: [
    { run_id: "stopped", operation_id: "write", type: "tool_started", status: "running", writes: true, label: "Saving a note", agent: "AI Manager", section: "CRM" },
    { run_id: "stopped", type: "run_finished", status: "interrupted" },
  ] }] });
  await act(async () => root.render(<AgentWorkspace ws={ws} active={false} />));
  expect(container.querySelector('[data-status="failed"]').textContent).toContain("outcome is not confirmed");
  expect(container.querySelector(".agent-node.is-working")).toBeNull();
  expect(container.textContent).toContain("0 saved changes");
});

test("a galaxy section focuses the real manager request without sending on selection", async () => {
  await act(async () => root.render(<AgentWorkspace ws={ws} active />));
  await act(async () => container.querySelector('[aria-label="CRM"]').click());
  expect(run).not.toHaveBeenCalled();
  await act(async () => button("Ask about Leads").click());
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(run).toHaveBeenCalledWith(expect.stringContaining("[Workspace section: CRM]"), [], expect.any(Function),
    expect.objectContaining({ agentMode: true, conversationId: "conversation-test", onEvent: expect.any(Function) }));
  expect(container.querySelector('[role="log"]').textContent).toContain("Here is your plan.");
});

test("unsupported voice leaves typing available and failed requests can be retried", async () => {
  run.mockRejectedValueOnce(new Error("offline"));
  await act(async () => root.render(<AgentWorkspace ws={ws} active />));
  expect(container.querySelector('[aria-label="Start voice input"]').disabled).toBe(true);
  await act(async () => button("What should I focus on today?").click());
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(container.textContent).toContain("Please retry the connection.");
  expect(container.querySelector("textarea").disabled).toBe(false);
});

test("voice transcription stays in the draft and stops when Human Mode opens", async () => {
  let recognition;
  window.SpeechRecognition = class {
    constructor() { recognition = this; this.start = jest.fn(); this.abort = jest.fn(); }
  };
  await act(async () => root.render(<AgentWorkspace ws={ws} active />));
  await act(async () => container.querySelector('[aria-label="Start voice input"]').click());
  await act(async () => recognition.onresult({ results: [[{ transcript: "Plan my week" }]] }));
  expect(container.querySelector("textarea").value).toBe("Plan my week");
  expect(run).not.toHaveBeenCalled();
  await act(async () => root.render(<AgentWorkspace ws={ws} active={false} />));
  expect(recognition.abort).toHaveBeenCalled();
  expect(container.querySelector("textarea").value).toBe("Plan my week");
});

test("galaxy shows every controllable page for the workspace's enabled modules", async () => {
  const { workspaceSections } = require("./AgentWorkspace");
  const names = (modules) => workspaceSections(modules).map((section) => section.name);
  expect(names(undefined)).toEqual(expect.arrayContaining(["CRM", "Customers", "Properties", "Qualification", "Daily Plan", "Reports"]));
  expect(names(undefined)).not.toContain("Products");
  expect(names({ agency: true, real_estate: false })).toContain("Products");
  expect(names({ agency: true, real_estate: false })).not.toContain("Properties");
  await act(async () => root.render(<AgentWorkspace ws={{ ...ws, modules: { agency: true } }} active={false} />));
  expect(container.querySelector('[aria-label="Customers"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="Products"]')).not.toBeNull();
});

test("a proposal shows a confirmation card and confirming sends the owner's answer", async () => {
  const groups = [{ title: "Move 2 leads to Lost", count: 2, items: [{ name: "Karan Shah", detail: "No reply 21 days", change: "Qualified → Lost" }, { name: "Nora Lee" }] }, { title: "1 AI follow-up call today", count: 1, note: "Ping calls Dev Rao." }];
  run.mockImplementationOnce(async (message, history, update, options) => { options.onEvent({ type: "proposal", groups, run_id: "r1", event_id: "e1" }); update("Shall I go ahead?"); });
  run.mockImplementationOnce(async (message, history, update, options) => {
    options.onEvent({ type: "tool_finished", status: "completed", writes: true, run_id: "r2", operation_id: "o1", event_id: "e2", label: "Updating lead information", section: "CRM", agent: "AI Manager", link: "/app/w/w/crm?lead=1" });
    update("Done.");
  });
  await act(async () => root.render(<AgentWorkspace ws={ws} active />));
  await act(async () => button("What should I focus on today?").click());
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const card = container.querySelector('[aria-label="Changes waiting for your confirmation"]');
  expect(card.textContent).toContain("CONFIRM · MOVE 2 LEADS TO LOST");
  expect(card.textContent).toContain("Karan Shah · No reply 21 daysQualified → Lost");
  expect(card.textContent).toContain("Ping calls Dev Rao.");
  expect(button("Review one by one")).toBeDefined();
  await act(async () => button("Confirm all 3 changes").click());
  expect(run).toHaveBeenLastCalledWith("Confirm all.", expect.any(Array), expect.any(Function), expect.objectContaining({ agentMode: true }));
  expect(button("Confirm all 3 changes")).toBeUndefined();
  expect(container.querySelector('[role="log"]').textContent).toContain("✓ 1 change saved");
  expect(container.querySelector('[data-tag="SAVED"]').textContent).toContain("Updating lead information");
});
