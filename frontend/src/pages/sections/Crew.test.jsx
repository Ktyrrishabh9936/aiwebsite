import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Crew from "./Crew";
import Autonomy from "./Autonomy";
import VoiceAgent from "./VoiceAgent";
import api from "../../lib/api";
import { streamAgentChat } from "../../lib/managerAgent";

const WS = { id: "w1", name: "Website leads", model_id: "m" };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: WS, setWs: jest.fn() }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("../../lib/managerAgent", () => ({ streamAgentChat: jest.fn(), foldAnswer: jest.requireActual("../../lib/managerAgent").foldAnswer }));
jest.mock("../../lib/googlePicker", () => ({ pickDriveFile: jest.fn(), pickSpreadsheet: jest.fn() }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../components/AiStatus", () => ({ useAiStatus: () => ({ state: "untested", model: { label: "Claude Sonnet 5.5" }, run: jest.fn(() => Promise.resolve()) }) }));
jest.mock("../../components/VoiceAgentSetup", () => ({ __esModule: true, default: ({ accountTarget }) => <div data-testid="voice-setup" data-slot={accountTarget ? "yes" : "no"} />, canCall: (state) => Boolean(state?.active_type && state.calling_enabled) }));
jest.mock("../../components/DailyAiSettings", () => {
  const DEFAULTS = { enabled: true, run_time: "09:00", timezone: "", plan_approval: "review", calls: "auto", lead_emails: "auto", max_calls_per_day: 20, max_emails_per_day: 30,
    report_email: "", meeting_mode: "auto", meeting_duration_minutes: 30, meeting_hours: { start: "10:00", end: "18:00" }, meeting_days: [0, 1, 2, 3, 4, 5] };
  return { __esModule: true, DEFAULTS, FIELDS: Object.keys(DEFAULTS) };
});

const agent = (extra) => ({ builtin: true, description: "Makes first contact with every new lead.", enabled: true, stages: [{ key: "new", label: "New" }], actions: ["call", "email"], capabilities: [], status: "ready", instructions: "",
  activity: { planned: 2, done: 5, failed: 0 }, kind: "custom", kind_label: "Your agent", colour: "#888", memory: [], tools: ["search_leads"], connectors: [], setup_needed: false, ...extra });
const TEAM = { agents: [agent({ id: "a0", name: "Sales Strategist", role: "strategist", kind: "strategist", kind_label: "Strategy", stages: [], actions: [], description: "Plans the selling.",
    memory: [{ id: "m1", text: "Prioritise referral leads.", source: "chat", at: "2026-12-08T06:00:00+00:00" }] }),
  agent({ id: "a1", name: "Calling agent", role: "first_call", kind: "calling", kind_label: "Calls", activity: { planned: 0, done: 0, failed: 0 } }),
  agent({ id: "a2", name: "Follow-up Agent", role: "follow_up", kind: "follow_up", kind_label: "Follow-ups", status: "limited", stages: [{ key: "meeting", label: "Meeting" }], capabilities: [{ action: "call", available: false, note: "Calling is paused." }],
    activity: { planned: 2, done: 5, failed: 0, skipped: 3, skipped_by_reason: { do_not_call: 2, outside_hours: 1 }, last_at: "2026-12-08T06:00:00+00:00" } }),
  agent({ id: "a3", name: "Proposal Chaser", role: "custom", builtin: false, description: "", instructions: "Follow up 2 days after a proposal.", stages: [{ key: "proposal", label: "Proposal" }] }),
  agent({ id: "a4", name: "New agent", role: "custom", builtin: false, description: "", instructions: "", stages: [], actions: [], setup_needed: true })],
  tool_catalogue: [{ name: "search_leads", label: "Finding leads", section: "CRM", writes: false }, { name: "create_followup", label: "Scheduling a human follow-up", section: "CRM", writes: true }],
  mcp_servers: [{ id: "s1", name: "Shop", status: "connected", tool_count: 3 }],
  stages: [{ key: "new", label: "New" }, { key: "meeting", label: "Meeting" }, { key: "proposal", label: "Proposal" }], unassigned_stages: [{ key: "won", label: "Won" }],
  channels: { calendar: { connected: true, provider: "google" }, voice: { connected: true, agent_name: "Rova", provider: "Built-in voice agent (free trial)", number: "+911234567890", detail: "9 days of the free trial left", reason: "" },
    calling: { enabled: true, window: { start: "09:00", end: "20:00" }, call_mode: "automatic", initial_delay_seconds: 300, max_attempts: 3 } },
  performance: { days: 7, roles: {}, strategist: { plans_written: 6, plans_from_template: 1, plans_after_no_answer: 0, approved: 4, approved_automatically: 1, rejected: 1, waiting: 2, insights: 5 },
    calling: { calls_placed: 10, calls_answered: 7, calls_with_brief: 4, first_calls_placed: 6, first_calls_answered: 4, first_calls_last_at: "2026-12-08T05:00:00+00:00", lead_context: { ai: 8, fallback: 2, no_model: 0, skipped: 0, not_recorded: 0 },
      last_call: { lead_id: "l1", lead_name: "Meera Iyer", at: "2026-12-08T06:40:00+00:00", answered: true, duration_seconds: 242 } } },
  manager: { enabled: true, configured: true, run_time: "08:45", lead_plans: "review", meeting_mode: "auto", calls: "auto", max_calls_per_day: 40, max_emails_per_day: 60, plan_calls_today: 3, next_run_at: "2026-12-09T03:15:00+00:00",
    last_plan: { day: "2026-12-08", action_counts: { calls: 4, emails: 1 } } } };
const CATALOG = { profiles: [{ id: "p1", product_name: "Website redesign", voice_provider: "sarvam", qualified_threshold: 70, retry: { max_attempts: 3 } }], default_profile_id: "p1",
  calling_settings: { call_mode: "automatic", initial_delay_seconds: 0, timezone: "Asia/Kolkata", calling_window: { start: "09:00", end: "20:00" } } };
const VOICE = { active_type: "master", calling_enabled: true, profile: { agent_name: "Rova", business_name: "Northlight Studio", business_details: "Design", behaviour: "Warm, brief" },
  defaults: { agent_name: "Priya", business_name: "Northlight" }, trial: { status: "active", calls_left: 3, calls_total: 5, days_left: 9 }, dedicated: { configured: false } };
const SETTINGS = { enabled: true, run_time: "08:45", timezone: "Asia/Kolkata", plan_approval: "auto", calls: "auto", lead_emails: "approval", max_calls_per_day: 40, max_emails_per_day: 60, report_email: "",
  meeting_mode: "auto", meeting_duration_minutes: 30, meeting_hours: { start: "10:00", end: "18:00" }, meeting_days: [0, 1, 2, 3, 4], configured: true, report_email_default: "sarah@northlight.studio" };
const DETAILS = { available: true, type: "own", name: "Priya", business: "Northlight Studio", greeting: ["Hi, am I speaking with ", { variable: "lead_name" }, "?"], settings: [["Type", "Your own agent (Sarvam)"], ["Version", "v3"]], note: "Created with these instructions." };

let root, container;
const flush = () => act(async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const dialogButton = (text) => [...document.querySelectorAll(".md-box button")].find((node) => node.textContent.trim() === text);
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/profiles") ? CATALOG : url.endsWith("/voice-agent") ? VOICE : url.endsWith("/quick-start") ? { questions: ["What is your budget?", "When do you want to start?"] }
    : url.endsWith("/ai-ops/settings") ? SETTINGS : url.endsWith("/voice-details") ? DETAILS : url.endsWith("/sarvam/account") ? { status: "connected", connected_by: "sarah@northlight.studio", expires_at: "2026-12-09T10:00:00+00:00" } : {} }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("AI crew is a plain chat: agents on the left, one conversation, no stats or tool lists, nothing sent on load", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/chat") ? { log: [], active_run: null } : url.endsWith("/google/workspaces/w1") ? { connected: false } : {} }));
  await act(async () => root.render(<Crew />));
  await flush();
  expect([api.post, api.put, api.patch, api.delete].every((call) => call.mock.calls.length === 0)).toBe(true);
  expect([...container.querySelectorAll(".cr-side .cr-name")].map((node) => node.textContent)).toEqual(["Sales Strategist", "Calling agent", "Follow-up Agent", "Proposal Chaser", "New agent"]);
  expect(container.querySelector('[data-testid="agent-custom"]').textContent).toContain("Proposal Chaser");
  expect(container.querySelectorAll('[data-testid="agent-custom"]')[1].textContent).toContain("Not set up yet");
  for (const gone of ["Performance", "Tools & connectors", "How a lead moves", "PLANS", "Finding leads", "Limited", "Memory"]) expect(container.textContent).not.toContain(gone);
  expect(container.querySelectorAll('[role="tab"]')).toHaveLength(0);
  expect(container.querySelector(".cr-head h1").textContent).toBe("Sales Strategist");
  expect(container.querySelectorAll(".cr-side .cr-face svg")).toHaveLength(5);   // every agent has a face
  expect(container.querySelector(".cr-empty .cr-face svg")).not.toBeNull();

  // Starters send a message; only the answer and a quiet "Remembered" line are shown, never the tool steps.
  streamAgentChat.mockImplementation(async (wsId, agentId, message, onEvent) => {
    onEvent({ type: "tool_started", tool: "search_leads", label: "Finding leads" });
    onEvent({ type: "tool_finished", tool: "search_leads", label: "Finding leads", status: "completed" });
    onEvent({ type: "learned", text: "Prioritise referral leads." });
    onEvent({ type: "answer_delta", delta: "Let me check" });
    onEvent({ type: "answer_reset" });
    onEvent({ type: "answer_delta", delta: "Noted. I will put " });
    onEvent({ type: "answer", content: "Noted. I will put **referrals** first." });
    return { status: "completed" };
  });
  let release;
  api.get.mockImplementation((url) => (url.endsWith("/chat") && release === undefined ? new Promise((resolve) => { release = () => resolve({ data: { log: [] } }); })
    : Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : {} })));
  await act(async () => button("What should we focus on this week?").click());
  await flush();
  expect(streamAgentChat).toHaveBeenCalledWith("w1", "a0", "What should we focus on this week?", expect.any(Function));
  expect(container.querySelector(".cr-text b").textContent).toBe("referrals");
  expect(container.querySelector(".cr-remembered").textContent).toBe("Remembered: Prioritise referral leads.");
  expect(container.textContent).not.toContain("Finding leads");
  expect(container.textContent).not.toContain("Let me check");
  await act(async () => { release(); });
  await flush();
});

test("the + menu adds files, links and notes to this agent, then tells the agent; the ⋯ menu opens instructions and what it knows", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/chat") ? { log: [] } : url.endsWith("/knowledge") ? { items: [{ id: "k1", name: "Price list", kind: "note", summary: "Three packages." }] }
    : url.endsWith("/google/workspaces/w1") ? { connected: true, picker_ready: false } : {} }));
  streamAgentChat.mockResolvedValue({ status: "completed" });
  await act(async () => root.render(<Crew />));
  await flush();
  await act(async () => container.querySelector('[data-testid="agent-follow_up"]').click());
  await flush();
  await act(async () => container.querySelector('[aria-label="Add files, links or apps"]').click());
  const items = [...container.querySelectorAll('.cr-menu [role="menuitem"]')].map((node) => node.textContent);
  expect(items).toEqual(["Upload files", "Add a website link", "Add a note", "Connect Google Drive", "Connect an app"]);

  api.post.mockResolvedValue({ data: { items: [], saved: { name: "scripts.pdf" } } });
  const file = new File(["%PDF-1.4"], "scripts.pdf", { type: "application/pdf" });
  const input = container.querySelector('[data-testid="crew-file"]');
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await flush();
  expect(api.post.mock.calls[0][0]).toBe("/workspaces/w1/ai-agents/a2/knowledge/upload");
  expect(streamAgentChat).toHaveBeenCalledWith("w1", "a2", "Added scripts.pdf", expect.any(Function));

  await act(async () => container.querySelector('[aria-label="Add files, links or apps"]').click());
  await act(async () => [...container.querySelectorAll('.cr-menu [role="menuitem"]')].find((node) => node.textContent === "Add a note").click());
  expect(document.querySelector(".md-box h2").textContent).toBe("Add a note");
  await act(async () => dialogButton("Cancel").click());

  await act(async () => container.querySelector('[aria-label="Follow-up Agent options"]').click());
  const options = [...container.querySelectorAll('.cr-more [role="menuitem"]')].map((node) => node.textContent);
  expect(options).toEqual(["Instructions", "What it knows", "Switch off"]);   // built-in, not the website agent: no install, no delete
  await act(async () => [...container.querySelectorAll('.cr-more [role="menuitem"]')].find((node) => node.textContent === "What it knows").click());
  await flush();
  expect(document.querySelector(".md-box").textContent).toContain("Price list");
  api.delete.mockResolvedValue({ data: { items: [] } });
  await act(async () => document.querySelector('[aria-label="Remove Price list"]').click());
  await flush();
  expect(api.delete).toHaveBeenCalledWith("/workspaces/w1/ai-agents/a2/knowledge/k1");
  await act(async () => dialogButton("Close").click());

  await act(async () => container.querySelectorAll('[data-testid="agent-custom"]')[0].click());
  await flush();
  await act(async () => container.querySelector('[aria-label="Proposal Chaser options"]').click());
  expect([...container.querySelectorAll('.cr-more [role="menuitem"]')].map((node) => node.textContent)).toContain("Delete agent");
  await act(async () => [...container.querySelectorAll('.cr-more [role="menuitem"]')].find((node) => node.textContent === "Instructions").click());
  expect(document.querySelector(".md-box textarea").value).toBe("Follow up 2 days after a proposal.");
  expect(document.querySelector('.cr-faces [aria-checked="true"]').getAttribute("aria-label")).toBe("Plain face");
  await act(async () => document.querySelector('.cr-faces [aria-label="Halo"]').click());
  expect(document.querySelector('.cr-faces [aria-checked="true"]').getAttribute("aria-label")).toBe("Halo");
  api.patch.mockResolvedValue({ data: TEAM });
  await act(async () => dialogButton("Save").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/ai-agents/a3", { name: "Proposal Chaser", description: "", instructions: "Follow up 2 days after a proposal.", character: "halo" });

  api.post.mockResolvedValue({ data: { ...TEAM, created_id: "a4" } });
  await act(async () => button("+ New agent").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-agents/new");
  expect(container.querySelector(".cr-empty").textContent).toContain("Tell me what you want me to do");
});

test("autonomy loads the daily run settings and saves them only when asked", async () => {
  api.put.mockImplementation((url, body) => Promise.resolve({ data: { ...body, configured: true } }));
  await act(async () => root.render(<Autonomy />));
  await flush();
  expect(container.querySelector("h1").textContent).toBe("How much the AI does on its own");
  expect(api.put).not.toHaveBeenCalled();
  const pressed = (label) => [...container.querySelectorAll(`[aria-label="${label}"] button`)].find((node) => node.getAttribute("aria-pressed") === "true").textContent;
  expect(pressed("Approving the daily plan")).toBe("Run the plan automatically");
  expect(pressed("Emails to leads and customers")).toBe("Ask me first");
  expect(container.textContent).toContain("Calendar connected: Google Calendar.");
  expect(button("Save changes").disabled).toBe(true);
  expect([...container.querySelectorAll('[aria-label="AI calls to leads"] button')].map((node) => node.textContent)).toEqual(["Do it automatically", "Ask me first", "Don’t"]);
  expect(container.textContent).toContain("Mon to Fri · 10:00 to 18:00");
  await act(async () => button("I approve the plan first").click());
  expect(container.querySelectorAll('[aria-label="Emails to leads and customers"] button')).toHaveLength(3);
  expect(pressed("Emails to leads and customers")).toBe("Ask me first");
  await act(async () => button("Save changes").click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/ai-ops/settings", expect.objectContaining({ plan_approval: "review", max_calls_per_day: 40, meeting_days: [0, 1, 2, 3, 4] }));
  expect(button("Save changes").disabled).toBe(true);
});

test("voice agent shows the account, versions and a test call beside the settings", async () => {
  const VERSIONS = { current: 3, needs_sign_in: false, versions: [{ app_version: 3, description: "Owner update", created_at: "2026-12-06T10:00:00+00:00" }, { app_version: 2, description: "", created_at: "2026-12-01T10:00:00+00:00" }] };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/voice-agent") ? { ...VOICE, active_type: "dedicated" } : url.endsWith("/voice-details") ? DETAILS : url.endsWith("/versions") ? VERSIONS
    : { status: "connected", connected_by: "sarah@northlight.studio", expires_at: "2026-12-09T10:00:00+00:00" } }));
  api.post.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/use") ? { ...VERSIONS, current: 2 } : { status: "queued", phone: "+919876543210" } }));
  await act(async () => root.render(<VoiceAgent />));
  await flush();
  expect(container.querySelector("h1").textContent).toBe("Voice agent · Priya");
  expect(container.querySelector('[data-testid="voice-setup"]').getAttribute("data-slot")).toBe("yes");
  expect(container.querySelector(".cw-legacy")).toBeNull();
  const text = container.textContent;
  expect(text).toContain("Calling is on");
  expect(text).toContain("Versionv3");
  expect(text).toContain("Opening line: “Hi, am I speaking with {{lead_name}}?”");
  expect(text).toContain("Connectedby sarah@northlight.studio · sign-in valid until");
  expect(api.post).not.toHaveBeenCalled();
  const rows = () => [...container.querySelectorAll('[aria-label="Versions"] li')].map((row) => row.textContent);
  expect(rows()[0]).toContain("v3");
  expect(rows()[0]).toContain("Calls use this");
  await act(async () => button("Use this version for calls").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/voice-providers/sarvam/versions/2/use", {});
  expect(rows()[1]).toContain("Calls use this");

  expect(button("Call me").disabled).toBe(true);
  const phone = container.querySelector('[aria-label="Your phone number"]');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(phone, "+91 98765 43210"); phone.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => button("Call me").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/voice-providers/test-call", { phone: "+919876543210" });
  expect(container.querySelector('[aria-label="Test call"] [role="status"]').textContent).toContain("Calling +919876543210 now");
  expect([api.put, api.patch, api.delete].every((call) => call.mock.calls.length === 0)).toBe(true);
});

test("an expired Sarvam sign-in is shown in amber, and the trial agent has no versions card", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/voice-agent") ? VOICE : url.endsWith("/voice-details") ? DETAILS : { status: "expired" } }));
  await act(async () => root.render(<VoiceAgent />));
  await flush();
  expect(container.querySelector('[aria-label="Sarvam account"] .va-note[data-tone="warn"]').textContent).toContain("Sign-in expired.");
  expect(container.querySelector('[aria-label="Versions"]')).toBeNull();
  expect(container.querySelector('[aria-label="Test call"]')).not.toBeNull();
});
