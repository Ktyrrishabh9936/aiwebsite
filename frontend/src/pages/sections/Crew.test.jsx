import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Crew from "./Crew";
import Autonomy from "./Autonomy";
import VoiceAgent from "./VoiceAgent";
import Characters from "./Characters";
import api from "../../lib/api";

const WS = { id: "w1", name: "Website leads", model_id: "m" };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: WS, setWs: jest.fn() }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../components/ModelPicker", () => ({ ModelPicker: ({ value }) => <span data-testid="model">{value}</span> }));
jest.mock("../../components/VoiceAgentSetup", () => ({ __esModule: true, default: ({ accountTarget }) => <div data-testid="voice-setup" data-slot={accountTarget ? "yes" : "no"} />, canCall: (state) => Boolean(state?.active_type && state.calling_enabled) }));
jest.mock("../../components/DailyAiSettings", () => {
  const DEFAULTS = { enabled: true, run_time: "09:00", timezone: "", plan_approval: "review", calls: "auto", lead_emails: "auto", max_calls_per_day: 20, max_emails_per_day: 30,
    report_email: "", meeting_mode: "auto", meeting_duration_minutes: 30, meeting_hours: { start: "10:00", end: "18:00" }, meeting_days: [0, 1, 2, 3, 4, 5] };
  return { __esModule: true, DEFAULTS, FIELDS: Object.keys(DEFAULTS) };
});

const agent = (extra) => ({ builtin: true, description: "Makes first contact with every new lead.", enabled: true, stages: [{ key: "new", label: "New" }], actions: ["call", "email"], capabilities: [], status: "ready", instructions: "",
  activity: { planned: 2, done: 5, failed: 0 }, ...extra });
const TEAM = { agents: [agent({ id: "a1", name: "First Call Agent", role: "first_call" }), agent({ id: "a2", name: "Follow-up Agent", role: "follow_up", status: "limited", stages: [{ key: "meeting", label: "Meeting" }] }),
  agent({ id: "a3", name: "Proposal Chaser", role: "custom", builtin: false, description: "", instructions: "Follow up 2 days after a proposal.", stages: [{ key: "proposal", label: "Proposal" }] })],
  stages: [{ key: "new", label: "New" }, { key: "meeting", label: "Meeting" }, { key: "proposal", label: "Proposal" }], unassigned_stages: [{ key: "won", label: "Won" }],
  channels: { calendar: { connected: true, provider: "google" } }, manager: { enabled: true, run_time: "08:45" } };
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
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/profiles") ? CATALOG : url.endsWith("/voice-agent") ? VOICE : url.endsWith("/quick-start") ? { questions: ["What is your budget?", "When do you want to start?"] }
    : url.endsWith("/ai-ops/settings") ? SETTINGS : url.endsWith("/voice-details") ? DETAILS : url.endsWith("/sarvam/account") ? { status: "connected", connected_by: "sarah@northlight.studio", expires_at: "2026-12-09T10:00:00+00:00" } : {} }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("AI crew shows default and own agents with real status, and nothing is sent on load", async () => {
  api.patch.mockResolvedValue({ data: { ...TEAM, agents: TEAM.agents.map((item) => (item.id === "a2" ? { ...item, enabled: false } : item)) } });
  api.post.mockResolvedValue({ data: TEAM });
  api.put.mockResolvedValue({ data: { call_mode: "manual", initial_delay_seconds: 0, timezone: "Asia/Kolkata", calling_window: { start: "09:00", end: "20:00" } } });
  await act(async () => root.render(<Crew />));
  await flush();
  expect([api.post, api.put, api.patch, api.delete].every((call) => call.mock.calls.length === 0)).toBe(true);
  expect(container.querySelector("h1").textContent).toBe("AI crew");
  expect([...container.querySelectorAll(".cw-head a")].map((link) => link.getAttribute("href"))).toEqual(["/app/w/w1/brain", "/app/w/w1/brain/strategy", "/app/w/w1/agents/autonomy", "/app/w/w1/agents/characters"]);
  const titles = [...container.querySelectorAll(".cw-agent h3")].map((node) => node.textContent);
  expect(titles).toEqual(["Orbit · AI Manager", "Lead Context Agent", "Rova · Qualification", "Pulse · Insight Planner", "Ping · Stage agents", "Automations", "Proposal Chaser", "Create an agent"]);
  expect([...container.querySelectorAll(".cw-agent-top p")].slice(0, 5).map((node) => node.textContent)).toEqual(["Head of all agents", "Prepares every lead", "Calls new leads", "After every call", "Follow-ups by stage"]);
  expect([...container.querySelectorAll(".cw-agent-top .cw-chip")].slice(0, 5).map((node) => node.textContent)).toEqual(["Ready", "Ready", "Ready", "Ready", "Not connected"]);
  expect(container.querySelector('[data-testid="agent-pulse"]').textContent).toContain("Writes an insight after every call");
  expect(container.querySelector('[data-testid="agent-pulse"] a').getAttribute("href")).toBe("/app/w/w1/reports");
  expect(container.querySelector('[data-testid="agent-automations"] a').getAttribute("href")).toBe("/app/w/w1/agents/automations");
  expect(container.textContent).not.toContain("Coming soon");
  expect(container.textContent).not.toContain("Hear a sample call");
  expect(container.textContent).not.toContain("saved at quick start");
  expect(container.querySelector('[aria-label="Calling hours"] input').value).toBe("09:00");
  expect(container.querySelector(".cw-form select")).toBeNull(); // no language field until the server keeps one
  const text = container.textContent;
  expect(text).toContain("Daily run at 08:45");
  expect(text).toContain("No agent works on Won leads");
  expect(text).toContain("Custom · Proposal");
  expect(text).toContain("Arevei trial agentCalls as Northlight Studio · 3 of 5 free calls left");
  expect(text).toContain("How Rova sounds");
  expect(text).toContain("Website redesignSarvam · 3 attempts · qualified at 70+Workspace default");
  expect([...container.querySelectorAll(".cw-questions li")].map((item) => item.textContent)).toEqual(["1What is your budget?Edit", "2When do you want to start?Edit"]);
  expect(button("Call instantly").getAttribute("aria-pressed")).toBe("true");

  expect(container.querySelector('[aria-label="Follow-up Agent is on"]')).toBeNull();
  await act(async () => button("Open stages").click());
  expect(container.querySelector('[aria-label="Stage agents"]').textContent).toContain("Follow-up AgentWorks on Meeting");
  await act(async () => container.querySelector('[aria-label="Follow-up Agent is on"]').click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/ai-agents/a2", { enabled: false });
  expect(container.querySelector('[aria-label="Follow-up Agent is on"]').checked).toBe(false);

  window.confirm = jest.fn(() => true);
  await act(async () => button("Don’t call").click());
  await flush();
  expect(window.confirm).toHaveBeenCalled();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/crm/qualification/calling-settings", { call_mode: "manual", initial_delay_seconds: 0, timezone: "Asia/Kolkata", calling_window: { start: "09:00", end: "20:00" } });
  expect(button("Don’t call").getAttribute("aria-pressed")).toBe("true");

  await act(async () => [...container.querySelectorAll('[data-testid="agent-custom"] button')].find((node) => node.textContent === "Settings").click());
  expect(container.querySelector('[role="dialog"]').textContent).toContain("Last 7 days: 2 planned · 5 done · 0 failed");
  expect(button("Delete agent")).toBeTruthy();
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

test("the language field appears once the voice profile keeps a language, and is saved with the profile", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/profiles") ? CATALOG : url.endsWith("/voice-agent") ? { ...VOICE, profile: { ...VOICE.profile, language: "Hindi" } } : url.endsWith("/quick-start") ? { questions: [] } : {} }));
  api.put.mockImplementation((url, body) => Promise.resolve({ data: { ...VOICE, profile: body } }));
  await act(async () => root.render(<Crew />));
  await flush();
  const select = container.querySelector(".cw-form select");
  expect(select.value).toBe("Hindi");
  await act(async () => { select.value = "Tamil"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => button("Save").click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/voice-agent", expect.objectContaining({ agent_name: "Rova", language: "Tamil", behaviour: "Warm, brief" }));
});

test("the characters screen shows the four agents with personality and a sample line", async () => {
  await act(async () => root.render(<Characters />));
  expect(container.querySelector(".cw-eyebrow").textContent).toBe("THE SALESMARS CREW");
  expect(container.querySelector("h1").textContent).toBe("Four AI agents, one sales team.");
  expect([...container.querySelectorAll(".cw-char h2")].map((node) => node.textContent)).toEqual(["Rova", "Orbit", "Ping", "Pulse"]);
  expect(container.querySelector(".cw-char").textContent).toContain("Personality: quick, warm, curious“Rova called Priya 2 minutes after she enquired. She’s qualified.”");
  expect(container.querySelectorAll('.cw-char svg[role="img"]')).toHaveLength(4);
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
