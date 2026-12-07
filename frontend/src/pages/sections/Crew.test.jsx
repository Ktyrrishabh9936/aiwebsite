import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Crew from "./Crew";
import Autonomy from "./Autonomy";
import VoiceAgent from "./VoiceAgent";
import api from "../../lib/api";

const WS = { id: "w1", name: "Website leads", model_id: "m" };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: WS, setWs: jest.fn() }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../components/ModelPicker", () => ({ ModelPicker: ({ value }) => <span data-testid="model">{value}</span> }));
jest.mock("../../components/VoiceAgentSetup", () => ({ __esModule: true, default: () => <div data-testid="voice-setup" />, canCall: (state) => Boolean(state?.active_type && state.calling_enabled) }));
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
  expect([...container.querySelectorAll(".cw-head a")].map((link) => link.getAttribute("href"))).toEqual(["/app/w/w1/brain", "/app/w/w1/brain/strategy", "/app/w/w1/agents/autonomy"]);
  const titles = [...container.querySelectorAll(".cw-agent h3")].map((node) => node.textContent);
  expect(titles).toEqual(["Orbit · AI Manager", "Lead Context Agent", "Rova · First Call Agent", "Ping · Follow-up Agent", "Pulse · Insight Planner", "Proposal Chaser", "Create an agent"]);
  const text = container.textContent;
  expect(text).toContain("Daily run at 08:45");
  expect(text).toContain("Partly connected");
  expect(text).toContain("No agent works on Won leads");
  expect(text).toContain("Custom · Proposal");
  expect(text).toContain("Arevei trial agentCalls as Northlight Studio · 3 of 5 free calls left");
  expect(text).toContain("How Rova sounds");
  expect(text).toContain("Website redesignSarvam · 3 attempts · qualified at 70+Workspace default");
  expect([...container.querySelectorAll(".cw-questions li")].map((item) => item.textContent)).toEqual(["1What is your budget?Edit", "2When do you want to start?Edit"]);
  expect(button("Call instantly").getAttribute("aria-pressed")).toBe("true");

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
  await act(async () => button("I approve the plan first").click());
  expect(pressed("Emails to leads and customers")).toBe("Include in the plan");
  await act(async () => button("Save changes").click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/ai-ops/settings", expect.objectContaining({ plan_approval: "review", max_calls_per_day: 40, meeting_days: [0, 1, 2, 3, 4] }));
  expect(button("Save changes").disabled).toBe(true);
});

test("voice agent shows the agent in use and the Sarvam sign-in beside the working setup", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/voice-agent") ? { ...VOICE, active_type: "dedicated" } : url.endsWith("/voice-details") ? DETAILS : { status: "connected", connected_by: "sarah@northlight.studio", expires_at: "2026-12-09T10:00:00+00:00" } }));
  await act(async () => root.render(<VoiceAgent />));
  await flush();
  expect(container.querySelector("h1").textContent).toBe("Voice agent · Priya");
  expect(container.querySelector('[data-testid="voice-setup"]')).toBeTruthy();
  expect(container.querySelector(".sm [data-testid='voice-setup']")).toBeNull();
  const text = container.textContent;
  expect(text).toContain("Calling is on");
  expect(text).toContain("Versionv3");
  expect(text).toContain("Opening line: “Hi, am I speaking with {{lead_name}}?”");
  expect(text).toContain("Connectedby sarah@northlight.studio · sign-in valid until");
  expect([api.post, api.put, api.patch, api.delete].every((call) => call.mock.calls.length === 0)).toBe(true);
});
