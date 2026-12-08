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
jest.mock("../../components/AiStatus", () => ({ useAiStatus: () => ({ state: "untested", model: { label: "Claude Sonnet 5.5" }, run: jest.fn(() => Promise.resolve()) }) }));
jest.mock("../../components/VoiceAgentSetup", () => ({ __esModule: true, default: ({ accountTarget }) => <div data-testid="voice-setup" data-slot={accountTarget ? "yes" : "no"} />, canCall: (state) => Boolean(state?.active_type && state.calling_enabled) }));
jest.mock("../../components/DailyAiSettings", () => {
  const DEFAULTS = { enabled: true, run_time: "09:00", timezone: "", plan_approval: "review", calls: "auto", lead_emails: "auto", max_calls_per_day: 20, max_emails_per_day: 30,
    report_email: "", meeting_mode: "auto", meeting_duration_minutes: 30, meeting_hours: { start: "10:00", end: "18:00" }, meeting_days: [0, 1, 2, 3, 4, 5] };
  return { __esModule: true, DEFAULTS, FIELDS: Object.keys(DEFAULTS) };
});

const agent = (extra) => ({ builtin: true, description: "Makes first contact with every new lead.", enabled: true, stages: [{ key: "new", label: "New" }], actions: ["call", "email"], capabilities: [], status: "ready", instructions: "",
  activity: { planned: 2, done: 5, failed: 0 }, ...extra });
const TEAM = { agents: [agent({ id: "a1", name: "First Call Agent", role: "first_call", activity: { planned: 0, done: 0, failed: 0 } }),
  agent({ id: "a2", name: "Follow-up Agent", role: "follow_up", status: "limited", stages: [{ key: "meeting", label: "Meeting" }], capabilities: [{ action: "call", available: false, note: "Calling is paused." }],
    activity: { planned: 2, done: 5, failed: 0, skipped: 3, skipped_by_reason: { do_not_call: 2, outside_hours: 1 }, last_at: "2026-12-08T06:00:00+00:00" } }),
  agent({ id: "a3", name: "Proposal Chaser", role: "custom", builtin: false, description: "", instructions: "Follow up 2 days after a proposal.", stages: [{ key: "proposal", label: "Proposal" }] })],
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
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/profiles") ? CATALOG : url.endsWith("/voice-agent") ? VOICE : url.endsWith("/quick-start") ? { questions: ["What is your budget?", "When do you want to start?"] }
    : url.endsWith("/ai-ops/settings") ? SETTINGS : url.endsWith("/voice-details") ? DETAILS : url.endsWith("/sarvam/account") ? { status: "connected", connected_by: "sarah@northlight.studio", expires_at: "2026-12-09T10:00:00+00:00" } : {} }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("AI crew shows two agents, Rova's roles and the real journey, and nothing is sent on load", async () => {
  api.patch.mockResolvedValue({ data: { ...TEAM, agents: TEAM.agents.map((item) => (item.id === "a2" ? { ...item, enabled: false } : item)) } });
  api.post.mockResolvedValue({ data: TEAM });
  await act(async () => root.render(<Crew />));
  await flush();
  expect([api.post, api.put, api.patch, api.delete].every((call) => call.mock.calls.length === 0)).toBe(true);
  expect(container.querySelector("h1").textContent).toBe("AI crew");
  expect([...container.querySelectorAll(".cw-who h2")].map((node) => node.textContent)).toEqual(["Orbit · Strategist Daily run on", "Rova · Calling agent Voice agent connected"]);
  for (const gone of ["Pulse", "Lead Context Agent", "Always on", "Meet the crew", "Coming soon", "Call instantly", "Qualification profiles"]) expect(container.textContent).not.toContain(gone);

  const orbit = container.querySelector('[data-testid="agent-manager"]').textContent;
  expect(orbit).toContain("PLANS6written in 7 days");
  expect(orbit).toContain("APPROVED41 automatically · 1 rejected by you");
  expect(orbit).toContain("WAITING2on Home now");
  expect(orbit).toContain("Lead plans wait for your approval.");
  expect(orbit).toContain("Last morning plan: 2026-12-08, 4 calls and 1 email planned");
  expect(orbit).toContain("1 plan in these 7 days was a template");
  expect(orbit).toContain("Orbit thinks with Claude Sonnet 5.5.");
  expect(button("Test connection")).toBeTruthy();

  const rova = container.querySelector('[data-testid="agent-voice"]').textContent;
  expect(rova).toContain("CALLS10placed in 7 days");
  expect(rova).toContain("ANSWERED770% of calls");
  expect(rova).toContain("PLAN CALLS TODAY3of 40 a day");
  expect(rova).toContain("Rova · Built-in voice agent (free trial) · calls from +911234567890");
  expect(rova).toContain("Last call: Meera Iyer");
  expect(rova).toContain("answered, 4m 02s");
  expect(rova).toContain("For 2 calls the lead’s context was not prepared by AI");

  const first = container.querySelector('[data-testid="role-first_call"]').textContent;
  expect(first).toContain("First call");
  expect(first).toContain("6 first calls placed when leads arrived, 4 answered.");
  const follow = container.querySelector('[data-testid="role-follow_up"]').textContent;
  expect(follow).toContain("2 · 5 · 0");
  expect(follow).toContain("3 not carried out: 2 do-not-call, 1 outside calling hours.");
  expect(follow).toContain("Call cannot run: Calling is paused.");
  expect(container.querySelector('[data-testid="role-custom"]').textContent).toContain("Proposal Chaser · yoursYour instructions: “Follow up 2 days after a proposal.”");
  expect(container.textContent).toContain("No role works on Won leads");

  const steps = [...container.querySelectorAll(".cw-flow li")].map((node) => node.textContent);
  expect(steps).toHaveLength(7);
  expect(steps[1]).toContain("Rova · 5 minutes after the lead arrivesAutomatic · Up to 3 tries · inside 09:00 to 20:00");
  expect(steps[3]).toContain("You, on Home or from the approval emailWaits for you");
  expect(steps[4]).toContain("Automatic once approved · Up to 40 calls and 60 emails a day");
  expect(steps[5]).toContain("the first free one is booked and emailed, with a reminder before");
  expect(steps[6]).toContain("Customer care is off");
  expect(container.querySelector('[data-testid="flow-mode"]').textContent).toContain("Lead plans wait for you. Step 4 waits for your decision.");

  await act(async () => container.querySelector('[aria-label="Follow-up Agent is on"]').click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/ai-agents/a2", { enabled: false });
  expect(container.querySelector('[aria-label="Follow-up Agent is on"]').checked).toBe(false);

  await act(async () => container.querySelector('[aria-label="Edit Proposal Chaser"]').click());
  expect(container.querySelector('[role="dialog"]').textContent).toContain("Last 7 days: 2 planned · 5 done · 0 failed");
  expect(button("Delete role")).toBeTruthy();
  await act(async () => button("Cancel").click());

  await act(async () => button("Qualification questions").click());
  await flush();
  const dialog = document.querySelector(".md-box");
  expect([...dialog.querySelectorAll(".cw-questions input")].map((node) => node.value)).toEqual(["What is your budget?", "When do you want to start?"]);
  expect(container.querySelector(".cw-questions")).toBeNull();
  await act(async () => [...dialog.querySelectorAll("button")].find((node) => node.textContent === "Cancel").click());

  await act(async () => button("+ Add a role").click());
  expect(document.querySelector(".md-box h2").textContent).toBe("Add a role");
  expect(api.post).not.toHaveBeenCalled();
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

test("with the daily run off and nothing done, the page says so and shows no numbers", async () => {
  const idle = { ...TEAM, manager: { ...TEAM.manager, enabled: false, configured: false, lead_plans: "auto", meeting_mode: "owner_call", next_run_at: null, last_plan: null }, performance: { days: 7, roles: {}, strategist: { plans_written: 0, waiting: 0, insights: 0 }, calling: { calls_placed: 0 } },
    channels: { ...TEAM.channels, voice: { connected: false, reason: "No voice agent is set up yet." } },
    agents: TEAM.agents.map((item) => ({ ...item, activity: { planned: 0, done: 0, failed: 0, last_at: null } })) };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? idle : {} }));
  await act(async () => root.render(<Crew />));
  await flush();
  expect(container.querySelector('[data-testid="agent-manager"] .cw-chip').textContent).toBe("Daily run off");
  expect(container.querySelector('[data-testid="agent-manager"]').textContent).toContain("The daily plan is not prepared while the daily run is off.");
  expect(container.querySelector('[data-testid="orbit-idle"]').textContent).toBe("No activity in the last 7 days.");
  expect(container.querySelector('[data-testid="rova-idle"]').textContent).toBe("No calls in the last 7 days.");
  expect(container.querySelector(".cw-tiles")).toBeNull();
  expect([...container.querySelectorAll(".cw-table .cw-idle")]).toHaveLength(3);
  expect(container.querySelector('[data-testid="agent-voice"] .cw-chip').textContent).toBe("Not connected");
  expect(container.querySelector('[data-testid="step-2"]').textContent).toContain("Rova cannot call yetNo voice agent is set up yet.");
  expect(container.querySelector('[data-testid="step-6"]').textContent).toContain("Rova asks the lead’s times, then phones youYour yes on the call books it");
  expect(container.querySelector('[data-testid="flow-mode"]').textContent).toContain("Lead plans run on their own.");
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
