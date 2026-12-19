import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Crew from "./Crew";
import AgentPage from "./AgentPage";
import Autonomy from "./Autonomy";
import VoiceAgent from "./VoiceAgent";
import api from "../../lib/api";
import { streamAgentChat } from "../../lib/managerAgent";

const WS = { id: "w1", name: "Website leads", model_id: "m" };
let mockSearch = "";
const mockNavigate = jest.fn();
let mockParams = { agentId: "a2" };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: WS, setWs: jest.fn() }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useNavigate: () => mockNavigate, useParams: () => mockParams, useSearchParams: () => [new URLSearchParams(mockSearch), (next) => { mockSearch = new URLSearchParams(next).toString(); }] }), { virtual: true });
// React Flow needs a real layout engine; here each node and edge is drawn with its own component so the boxes, numbers and + buttons can be checked.
jest.mock("@xyflow/react", () => ({
  ReactFlow: ({ nodes, edges, nodeTypes, edgeTypes, children }) => <div data-testid="rf">
    {nodes.map((node) => { const Node = nodeTypes[node.type]; return <div key={node.id} data-node={node.id}><Node id={node.id} data={node.data} /></div>; })}
    {edges.map((edge) => { const Edge = edgeTypes[edge.type]; return <svg key={edge.id} data-edge={edge.id}><Edge id={edge.id} sourceX={0} sourceY={0} targetX={10} targetY={10} data={edge.data} /></svg>; })}{children}</div>,
  Background: () => null, Controls: () => null, Handle: () => null, Position: { Left: "left", Right: "right" },
  BaseEdge: () => null, EdgeLabelRenderer: ({ children }) => <foreignObject>{children}</foreignObject>, getSmoothStepPath: () => ["", 5, 5], applyNodeChanges: (changes, nodes) => nodes }));
jest.mock("@xyflow/react/dist/style.css", () => ({}), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("../../lib/managerAgent", () => ({ streamAgentChat: jest.fn(), foldAnswer: jest.requireActual("../../lib/managerAgent").foldAnswer }));
jest.mock("../../lib/googlePicker", () => ({ pickDriveFile: jest.fn(), pickSpreadsheet: jest.fn() }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));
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
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); mockSearch = ""; mockParams = { agentId: "a2" }; });

const PLAYBOOK = { ready: 67, taught: 1, edited: [], missing: [{ key: "pricing", label: "Your prices", fix: "brain" }, { key: "questions", label: "Questions for the first call", fix: "questions" }],
  sections: [{ key: "goal", title: "Goal", lines: ["Call every new lead within minutes."], source: "pre-built", editable: true },
    { key: "business", title: "What it sells", lines: ["Website redesigns"], source: "brain", editable: false },
    { key: "questions", title: "Questions it asks on a call", lines: [], source: "missing", editable: false },
    { key: "how", title: "How it works", lines: ["Greet them by name."], source: "pre-built", editable: true },
    { key: "tone", title: "Tone", lines: ["Friendly and direct"], source: "you", editable: true }] };
const pageOf = (agentAt, extra = {}) => ({ agent: TEAM.agents[agentAt], playbook: PLAYBOOK, jobs: [], work: { items: [], counts: {} }, voice: null, ...extra });

const QUESTIONS = { items: [{ id: "q1", agent_id: "a2", agent_name: "Follow-up Agent", agent_role: "follow_up", question: "Do you deliver on Sundays?", context: "A visitor asked in the chat.",
  source: "website_chat", source_label: "Website chat", status: "open", answer: "", asked_count: 2, created_at: "2026-12-19T09:00:00+00:00" }], open_by_agent: { a2: 1 }, open: 1 };

test("AI crew opens on Team: four views, agent cards with what each may do, questions to answer, and nothing sent on load", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/ai-crew/flow") ? FLOW : url.endsWith("/ai-crew/feed") ? FEED : url.endsWith("/ai-crew/questions") ? QUESTIONS : {} }));
  await act(async () => root.render(<Crew />));
  await flush();
  expect([api.post, api.put, api.patch, api.delete].every((call) => call.mock.calls.length === 0)).toBe(true);
  expect([...container.querySelectorAll('.ct-views [role="tab"]')].map((node) => node.textContent)).toEqual(["Team1", "Flow", "Timeline", "Activity"]);   // the badge counts open questions
  expect(container.querySelector('[data-testid="crew-canvas"]')).toBeNull();      // one view at a time
  expect([...container.querySelectorAll(".ct-grid .cr-name")].map((node) => node.textContent)).toEqual(["Sales Strategist", "Calling agent", "Follow-up Agent", "Proposal Chaser", "New agent"]);
  expect(container.querySelector('[data-testid="agent-first_call"]').textContent).toContain("First call · Meera");      // live from the feed
  expect(container.querySelectorAll('[data-testid="agent-custom"]')[1].textContent).toContain("Tell it what to do");
  expect(container.querySelectorAll(".ct-grid .cr-face svg")).toHaveLength(5);
  expect([...container.querySelectorAll(".ct-kpi span")].map((node) => node.textContent)).toEqual(["New leads today", "Calls today", "Happening now", "Coming up · 7 days", "Need you"]);
  expect(container.querySelector('[data-testid="agent-first_call"] .ct-nums').textContent).toContain("Calls · 7 days6");
  expect(container.querySelector('[data-testid="agent-strategist"] .ct-abilities').textContent).toContain("Daily plan");
  expect(container.querySelector('[data-testid="agent-follow_up"] .ct-abilities').textContent).toBe("Calls · set up");      // calling is paused for it
  expect(container.querySelector('[data-testid="agent-follow_up"] .ct-asks').textContent).toBe("1 question for you");

  // A question: answering it teaches the agent.
  expect(container.querySelector(".ct-questions").textContent).toContain("Do you deliver on Sundays?");
  expect(container.querySelector(".ct-questions").textContent).toContain("asked 2 times");
  const answer = container.querySelector('.ct-questions textarea');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(answer, "Yes, 10 to 2."); answer.dispatchEvent(new Event("input", { bubbles: true })); });
  api.post.mockResolvedValue({ data: {} });
  await act(async () => button("Answer").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-crew/questions/q1/answer", { answer: "Yes, 10 to 2." });

  await act(async () => [...container.querySelectorAll('[data-testid="agent-follow_up"] footer button')].find((node) => node.textContent.includes("Chat")).click());
  expect(mockNavigate).toHaveBeenLastCalledWith("/app/w/w1/agents/team/a2?tab=chat");
  expect(container.querySelector(".cr-log")).toBeNull();
  await act(async () => [...container.querySelectorAll('[data-testid="agent-follow_up"] footer button')].find((node) => node.textContent === "Open").click());
  expect(mockNavigate).toHaveBeenLastCalledWith("/app/w/w1/agents/team/a2");

  // The card opens what the agent does: its job step by step, and what it may do (switchable).
  await act(async () => container.querySelector('[data-testid="agent-follow_up"] .ct-card-hit').click());
  expect(document.querySelector(".md-box h2").textContent).toBe("Follow-up Agent");
  expect([...document.querySelectorAll(".ct-jobflow li")].length).toBeGreaterThan(2);
  const calls = [...document.querySelectorAll(".md-box .ct-switches input")][0];
  await act(async () => calls.click());
  api.patch.mockResolvedValue({ data: TEAM });
  await act(async () => dialogButton("Save").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/ai-agents/a2", { actions: ["email"] });

  api.post.mockResolvedValue({ data: { ...TEAM, created_id: "a4" } });
  await act(async () => container.querySelector(".ct-new").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-agents/new");
  expect(mockNavigate).toHaveBeenLastCalledWith("/app/w/w1/agents/team/a4");
});

test("Activity shows the plans first, newest on top, then every step filtered by agent; a waiting step can be moved", async () => {
  mockSearch = "view=activity";
  const RUNS = [{ id: "r2", status: "ready", created_at: "2026-12-19T03:30:00+00:00", strategy: { headline: "Call the 4 warm leads before noon", summary: "Two proposals are open.", focus: ["Arjun first"] },
    action_counts: { calls: 4, emails: 2, tasks: 0 }, approval: { status: "pending" } },
    { id: "r1", status: "completed", created_at: "2026-12-18T03:30:00+00:00", strategy: { headline: "Quiet day" }, action_counts: {}, approval: { status: "not_needed" } }];
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/ai-crew/flow") ? FLOW : url.endsWith("/ai-crew/feed") ? FEED : url.endsWith("/ai-ops/runs") ? RUNS : {} }));
  await act(async () => root.render(<Crew />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/ai-ops/runs", { params: { limit: 7 } });
  const plans = [...container.querySelectorAll(".ca-plan")];
  expect(plans.map((node) => node.querySelector("b").textContent)).toEqual(["Call the 4 warm leads before noon", "Quiet day"]);
  expect(plans[0].textContent).toContain("4 calls · 2 emails");
  expect(plans[0].textContent).toContain("Waiting for your yes");
  expect(plans[0].textContent).toContain("Arjun first");          // the latest plan is open
  expect(container.querySelector(".ct-activity .cf-feed").textContent).toContain("Rova · Call again · Arjun");
  const select = container.querySelector(".ca .ct-filter select");
  await act(async () => { select.value = "a2"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(container.querySelector(".ct-activity .cf-feed").textContent).not.toContain("Arjun");
  await act(async () => { select.value = ""; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => button("Change").click());
  expect(document.querySelector(".md-box h2").textContent).toBe("Call again · Arjun");
  api.post.mockResolvedValue({ data: {} });
  await act(async () => dialogButton("Skip it").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-crew/steps/first_call/l2", { skip: true });
});

test("an agent's page opens on its chat: starters, + menu for files, links and notes, and the ⋯ menu", async () => {
  mockParams = { agentId: "a0" };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-crew/agents/a0") ? pageOf(0) : url.endsWith("/chat") ? { log: [], active_run: null } : url.endsWith("/google/workspaces/w1") ? { connected: false } : {} }));
  await act(async () => root.render(<AgentPage />));
  await flush();
  expect([api.post, api.put, api.patch, api.delete].every((call) => call.mock.calls.length === 0)).toBe(true);
  expect(container.querySelector(".ap-who h1").textContent).toBe("Sales Strategist");
  expect([...container.querySelectorAll('.ct-tabs [role="tab"]')].map((node) => node.textContent)).toEqual(["Chat", "Playbook", "Work"]);   // no Voice: not a calling agent
  expect(container.querySelector(".ap-ready-chip").textContent).toBe("Playbook 67% ready");
  expect(container.querySelector(".cr-empty .cr-face svg")).not.toBeNull();

  // Starters send a message; only the answer and a quiet "Remembered" line are shown, never the tool steps.
  streamAgentChat.mockImplementation(async (wsId, agentId, message, onEvent) => {
    onEvent({ type: "tool_started", tool: "search_leads", label: "Finding leads" });
    onEvent({ type: "learned", text: "Prioritise referral leads." });
    onEvent({ type: "answer_delta", delta: "Let me check" });
    onEvent({ type: "answer_reset" });
    onEvent({ type: "answer", content: "Noted. I will put **referrals** first." });
    return { status: "completed" };
  });
  let release;
  api.get.mockImplementation((url) => (url.endsWith("/chat") && release === undefined ? new Promise((resolve) => { release = () => resolve({ data: { log: [] } }); })
    : Promise.resolve({ data: url.endsWith("/ai-crew/agents/a0") ? pageOf(0) : {} })));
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

test("the + menu adds files to this agent and tells it; the ⋯ menu opens what it knows and the instructions", async () => {
  mockParams = { agentId: "a2" };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-crew/agents/a2") ? pageOf(2) : url.endsWith("/ai-crew/agents/a3") ? pageOf(3) : url.endsWith("/chat") ? { log: [] }
    : url.endsWith("/knowledge") ? { items: [{ id: "k1", name: "Price list", kind: "note", summary: "Three packages." }] } : url.endsWith("/google/workspaces/w1") ? { connected: true, picker_ready: false } : {} }));
  streamAgentChat.mockResolvedValue({ status: "completed" });
  await act(async () => root.render(<AgentPage />));
  await flush();
  await act(async () => container.querySelector('[aria-label="Add files, links or apps"]').click());
  expect([...container.querySelectorAll('.cr-menu [role="menuitem"]')].map((node) => node.textContent)).toEqual(["Upload files", "Add a website link", "Add a note", "Connect Google Drive", "Connect an app"]);
  api.post.mockResolvedValue({ data: { items: [], saved: { name: "scripts.pdf" } } });
  const file = new File(["%PDF-1.4"], "scripts.pdf", { type: "application/pdf" });
  const input = container.querySelector('[data-testid="crew-file"]');
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await flush();
  expect(api.post.mock.calls[0][0]).toBe("/workspaces/w1/ai-agents/a2/knowledge/upload");
  expect(streamAgentChat).toHaveBeenCalledWith("w1", "a2", "Added scripts.pdf", expect.any(Function));

  await act(async () => container.querySelector('[aria-label="Follow-up Agent options"]').click());
  expect([...container.querySelectorAll('.cr-more [role="menuitem"]')].map((node) => node.textContent)).toEqual(["Name, face and instructions", "What it knows", "Switch off"]);
  await act(async () => [...container.querySelectorAll('.cr-more [role="menuitem"]')].find((node) => node.textContent === "What it knows").click());
  await flush();
  expect(document.querySelector(".md-box").textContent).toContain("Price list");
  api.delete.mockResolvedValue({ data: { items: [] } });
  await act(async () => document.querySelector('[aria-label="Remove Price list"]').click());
  await flush();
  expect(api.delete).toHaveBeenCalledWith("/workspaces/w1/ai-agents/a2/knowledge/k1");
  await act(async () => dialogButton("Close").click());

  // A custom agent can be deleted, and its instructions and face changed.
  act(() => root.unmount());
  root = createRoot(container);
  mockParams = { agentId: "a3" };
  await act(async () => root.render(<AgentPage />));
  await flush();
  await act(async () => container.querySelector('[aria-label="Proposal Chaser options"]').click());
  expect([...container.querySelectorAll('.cr-more [role="menuitem"]')].map((node) => node.textContent)).toContain("Delete agent");
  await act(async () => [...container.querySelectorAll('.cr-more [role="menuitem"]')].find((node) => node.textContent === "Name, face and instructions").click());
  expect(document.querySelector(".md-box textarea").value).toBe("Follow up 2 days after a proposal.");
  await act(async () => document.querySelector('.cr-faces [aria-label="Halo"]').click());
  api.patch.mockResolvedValue({ data: TEAM });
  await act(async () => dialogButton("Save").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/ai-agents/a3", { name: "Proposal Chaser", description: "", instructions: "Follow up 2 days after a proposal.", character: "halo" });
});

test("the playbook shows what the agent already knows, where it came from, what is missing, and saves edits", async () => {
  mockParams = { agentId: "a1" };
  mockSearch = "tab=playbook";
  const page = pageOf(1, { voice: { ready: true, type: "master", agent_name: "Rova", trial_calls_left: 3 },
    jobs: [{ key: "first_call", title: "Calls every new lead", detail: "Within 2 min, 09:30–19:00", waiting: 3, next_at: "2026-12-19T11:00:00+00:00" }] });
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-crew/agents/a1") ? page : {} }));
  await act(async () => root.render(<AgentPage />));
  await flush();
  expect([...container.querySelectorAll('.ct-tabs [role="tab"]')].map((node) => node.textContent)).toEqual(["Chat", "Playbook", "Work", "Voice"]);
  expect(container.querySelector(".ap-ready h2").textContent).toBe("67% ready");
  expect([...container.querySelectorAll(".ap-missing li span")].map((node) => node.textContent)).toEqual(["Your prices", "Questions for the first call"]);
  expect(container.querySelector(".ap-missing a").getAttribute("href")).toBe("/app/w/w1/brain");
  const section = (key) => container.querySelector(`[data-testid="section-${key}"]`);
  expect(section("business").textContent).toContain("From your Business brain");
  expect(section("goal").textContent).toContain("Ready-made for this job");
  expect(section("tone").textContent).toContain("You wrote this");
  expect([...section("business").querySelectorAll("button")].map((node) => node.textContent)).not.toContain("Edit");

  api.put.mockResolvedValue({ data: page });
  await act(async () => [...section("how").querySelectorAll("button")].find((node) => node.textContent === "Edit").click());
  const area = document.querySelector("#playbook-section");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, "Ask about the deadline first."); area.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => dialogButton("Save").click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/ai-crew/agents/a1/playbook", { section: "how", text: "Ask about the deadline first." });
  await act(async () => [...section("tone").querySelectorAll("button")].find((node) => node.textContent === "Use the ready-made text").click());
  await flush();
  expect(api.put).toHaveBeenLastCalledWith("/workspaces/w1/ai-crew/agents/a1/playbook", { section: "tone", text: "" });

  await act(async () => [...container.querySelectorAll(".ap-missing button")].find((node) => node.textContent === "Add questions").click());
  const first = document.querySelector("#question-0");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(first, "What is your budget?"); first.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => dialogButton("Save").click());
  await flush();
  expect(api.put).toHaveBeenLastCalledWith("/workspaces/w1/ai-crew/agents/a1/playbook", { section: "questions", questions: ["What is your budget?"] });
});

const FLOW = { now: "2026-12-19T10:00:00+00:00", leads_today: 12,
  agents: [{ id: "a1", name: "Rova", role: "first_call", character: "rova", enabled: true }, { id: "a2", name: "Ping", role: "follow_up", character: "ping", enabled: true }],
  sources: [{ key: "sheet", label: "Google Sheet", connected: true, leads_today: 9 }, { key: "website_chat", label: "Website chat", connected: true, leads_today: 3 }, { key: "booking", label: "Booking page", connected: false, leads_today: 0 }],
  calling: { agent: { agent_id: "a1", agent_name: "Rova", agent_role: "first_call" }, enabled: true, mode: "automatic", delay_seconds: 120, window: { start: "09:00", end: "20:00" }, timezone: "Asia/Kolkata",
    max_attempts: 5, retry_hours: [0.5, 3, 20, 24, 48], voice: { ready: true }, today: { placed: 7, answered: 4 }, running: 1, waiting: 3, next: { at: "2026-12-19T11:00:00+00:00", lead_name: "Meera" } },
  qualify: { today: { qualified: 2, not_qualified: 1, other: 0 } },
  meeting: { mode: "auto", calendar: { connected: true, provider: "google" }, upcoming: 2, next: { at: "2026-12-20T05:00:00+00:00" }, needs_you: 0, reminder_hours: 24 },
  automations: [{ id: "f1", name: "New lead follow-up", enabled: true, template: "new_lead", trigger: { type: "lead_added" }, branch: "no", agent: { agent_id: "a2", agent_name: "Ping" },
    steps: [{ id: "s1", kind: "email", offset_minutes: 60, subject: "Hi", message: "Hi {{first_name}}", label: "First email" }, { id: "s2", kind: "call", offset_minutes: 1440, message: "", label: "" }],
    stats: { waiting: 4, done_today: 2, next_at: "2026-12-19T12:00:00+00:00", steps: { s1: { waiting: 4 } } } }],
  stages: [{ key: "new", label: "New" }], email: { mode: "platform", sending_from: "", own: false },
  stage_flow: { note: "The AI only moves a lead forward.", rows: [{ key: "new", label: "New", count: 3, reached: 12, dropped: 2, rule: "Every new lead starts here.", by: "start" },
    { key: "lost", label: "Lost", count: 1, rule: "Moves here when you mark the lead as junk.", by: "you" }] } };
const FEED = { items: [
  { id: "call_session:c1", source: "call_session", kind: "call", state: "running", at: "2026-12-19T09:58:00+00:00", lead_id: "l1", lead_name: "Meera", agent: { id: "a1", name: "Rova", role: "first_call" }, title: "First call", detail: "" },
  { id: "first_call:l2", source: "first_call", kind: "call", state: "upcoming", at: "2026-12-19T11:00:00+00:00", lead_id: "l2", lead_name: "Arjun", agent: { id: "a1", name: "Rova", role: "first_call" }, title: "Call again", detail: "Try 2 of 5 · did not answer", editable: true }],
  counts: { running: 1, upcoming: 1, needs_you: 0, done: 0 } };

test("Flow: every box comes from the real flow with green/red health, numbers are live, + adds a step (with its sender) and changes save through the API", async () => {
  mockSearch = "view=flow";
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/ai-crew/flow") ? FLOW : url.endsWith("/ai-crew/feed") ? FEED : {} }));
  await act(async () => root.render(<Crew />));
  await flush();
  expect([api.post, api.put, api.patch, api.delete].every((call) => call.mock.calls.length === 0)).toBe(true);
  const box = (id) => container.querySelector(`[data-testid="box-${id}"]`);
  expect(box("sources").textContent).toContain("Google Sheet · 9 today");
  expect(box("sources").textContent).toContain("Booking page: not set up");
  expect(box("sources").textContent).toContain("12 new leads today");
  expect(box("calling").textContent).toContain("Rova calls within 2 min");
  expect(box("calling").textContent).toContain("7 calls today · 4 answered");
  expect(box("calling").textContent).toContain("3 waiting · next at");
  expect(box("qualify").textContent).toContain("Today: 2 yes · 1 no");
  expect(box("meeting").textContent).toContain("Google Calendar + Meet link");
  expect(box("automation-f1").textContent).toContain("Ping");
  expect(box("automation-f1").textContent).toContain("4 waiting");
  expect(box("step-s1").textContent).toContain("After 1 h");
  expect(box("step-s2").textContent).toContain("After 1 day");
  expect(container.querySelector('[data-node="empty-yes"]')).not.toBeNull();     // no "yes" automation yet → a + to add one, not a made-up box
  expect(box("calling").getAttribute("data-health")).toBe("ok");
  expect(box("calling").querySelector(".cf-health").textContent).toBe("Working");
  expect(box("step-s1").textContent).toContain("Email · SalesMars mail");      // no own mailbox connected
  expect(container.querySelector(".fp-stages").textContent).toContain("Every new lead starts here.");
  expect(container.querySelector(".fp-stages").textContent).toContain("Only you");
  expect(container.querySelector(".fp-layers").textContent).toContain("New lead follow-up · on · 2 steps · Ping");
  // A face on the canvas opens that agent.
  await act(async () => container.querySelector('[aria-label="Open Rova"]').click());
  expect(mockNavigate).toHaveBeenLastCalledWith("/app/w/w1/agents/team/a1");

  // + between the first and second step opens the step form in the dialog and saves the full step list in order.
  api.put.mockResolvedValue({ data: {} });
  await act(async () => container.querySelector('[aria-label="Add a step before Second try"], [aria-label="Add a step before AI call"]').click());
  expect(document.querySelector(".md-box")).not.toBeNull();
  const message = document.querySelector(".md-box textarea");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(message, "Quick check-in"); message.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => [...document.querySelectorAll('.md-box [role="radiogroup"][aria-label="Sent from"] input')][1].click());   // SalesMars mail
  await act(async () => dialogButton("Add step").click());
  await flush();
  const [url, body] = api.put.mock.calls[0];
  expect(url).toBe("/workspaces/w1/automations/f1");
  expect(body.steps.map((step) => step.id || step.message)).toEqual(["s1", "Quick check-in", "s2"]);
  expect(body.steps[1].sender).toBe("platform");

  // Rova's box opens its side panel; "Change settings" opens the same dialog as before.
  await act(async () => container.querySelector('[aria-label="Rova, calling agent"]').click());
  expect(container.querySelector('[data-testid="node-panel"] h2').textContent).toBe("Rova calls within 2 min");
  expect(container.querySelector('[data-testid="box-calling"]').closest("[data-node]").querySelector("[data-selected]")).not.toBeNull();
  await act(async () => button("Change settings").click());
  expect(document.querySelector(".md-box h2").textContent).toContain("Rova");
  await act(async () => dialogButton("Save").click());
  await flush();
  expect(api.put.mock.calls[1][0]).toBe("/workspaces/w1/crm/qualification/calling-settings");
  expect(api.put.mock.calls[1][1]).toMatchObject({ call_mode: "automatic", initial_delay_seconds: 120, max_attempts: 5 });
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

test("a box's side panel shows its links, its real yes/no rule (pass mark saves) and the leads that went through it; review mode lists what needs a yes", async () => {
  const PROFILES = { default_profile_id: "p1", profiles: [{ id: "p1", workspace_id: "w1", created_at: "2026-12-01", product_name: "Web", voice_provider: "sarvam", qualified_threshold: 60, sales_ready_threshold: 85,
    weights: { product_fit: 25, budget_eligibility: 20, buying_intent: 25, purchase_timeline: 20, decision_readiness: 10 }, mandatory_qualification_criteria: [{ field: "budget", operator: "gte", value: 50000, reason: "" }],
    disqualification_criteria: [], retry: { max_attempts: 3, retry_rules: [] } }] };
  const RUNS = { items: [{ lead_id: "l9", lead_name: "Kavya", at: "2026-12-19T09:00:00+00:00", state: "done", text: "No · score 20 · No budget", tone: "bad", agent: "Rova" }] };
  const feed = { ...FEED, items: [...FEED.items, { id: "action:x1", source: "action", kind: "email", state: "needs_you", at: "2026-12-19T12:00:00+00:00", lead_id: "l3", lead_name: "Ravi", agent: { id: "a2", name: "Ping" }, title: "Email", detail: "Proposal nudge", editable: true }],
    counts: { ...FEED.counts, needs_you: 1 } };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/ai-crew/flow") ? FLOW : url.endsWith("/ai-crew/feed") ? feed
    : url.endsWith("/qualification/profiles") ? PROFILES : url.endsWith("/ai-crew/runs") ? RUNS : {} }));
  mockSearch = "view=flow";
  await act(async () => root.render(<Crew />));
  await flush();
  await act(async () => container.querySelector('[aria-label="Qualified or not"]').click());
  const panel = () => container.querySelector('[data-testid="node-panel"]');
  const tab = (name) => [...panel().querySelectorAll('[role="tab"]')].find((node) => node.textContent === name);
  expect([...panel().querySelectorAll('[role="tab"]')].map((node) => node.textContent)).toEqual(["Overview", "Connections", "Decision", "Runs"]);
  await act(async () => tab("Connections").click());
  expect(panel().textContent).toContain("Comes from");
  expect([...panel().querySelectorAll(".cf-links .cf-link")].map((node) => node.textContent)).toEqual(expect.arrayContaining(["Rova calls within 2 min", "Book a meeting"]));
  expect(panel().textContent).toContain("Voice agent");
  await act(async () => tab("Decision").click());
  await flush();
  expect(panel().textContent).toContain("Fits what you sell25 pts");
  expect(panel().textContent).toContain("budget at least 50000");
  const range = panel().querySelector('input[type="range"]');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(range, "70"); range.dispatchEvent(new Event("input", { bubbles: true })); });
  api.put.mockResolvedValue({ data: {} });
  await act(async () => button("Save pass mark").click());
  await flush();
  const [url, body] = api.put.mock.calls[0];
  expect(url).toBe("/workspaces/w1/crm/qualification/profiles/p1");
  expect(body).toMatchObject({ qualified_threshold: 70, weights: PROFILES.profiles[0].weights, product_name: "Web" });
  expect(body).not.toHaveProperty("id");
  expect(body).not.toHaveProperty("workspace_id");
  await act(async () => tab("Runs").click());
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/ai-crew/runs", { params: { node: "qualify" } });
  expect(panel().querySelector(".cf-runs a").getAttribute("href")).toBe("/app/w/w1/leads/l9");

  // Review mode: boxes without work for the owner dim, and the list offers a yes right there.
  await act(async () => [...container.querySelectorAll(".cf-toolbar button")].find((node) => node.textContent.trim().startsWith("Review")).click());
  expect(container.querySelector('[data-testid="node-panel"]')).toBeNull();
  expect(container.querySelector('[data-testid="review-panel"] h2').textContent).toBe("1 waiting for you");
  expect(container.querySelector('[data-testid="box-qualify"]').getAttribute("data-dim")).toBe("true");
  api.post.mockResolvedValue({ data: {} });
  await act(async () => button("Approve").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/x1/approve", {});
});

test("the timeline puts each step on its agent's row; a drag moves it and a drop on another row hands an AI plan step over", async () => {
  jest.useFakeTimers({ now: new Date("2026-12-19T06:00:00Z"), doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
  const feed = { ...FEED, items: [FEED.items[1], { id: "action:x2", source: "action", kind: "call", state: "upcoming", at: "2026-12-19T12:00:00+00:00", lead_id: "l4", lead_name: "Kiran", agent: { id: "a1", name: "Rova" }, title: "AI call", detail: "", editable: true }] };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/ai-crew/flow") ? FLOW : url.endsWith("/ai-crew/feed") ? feed : {} }));
  mockSearch = "view=timeline";
  try {
    await act(async () => root.render(<Crew />));
    await flush();
    const chart = container.querySelector('[data-testid="crew-timeline"]');
    expect([...chart.querySelectorAll(".tl-name b")].map((node) => node.textContent)).toEqual(["Rova", "Ping"]);
    const pills = [...chart.querySelectorAll('[data-row="a1"] .tl-pill')];
    expect(pills.map((node) => node.textContent)).toEqual(["Call", "Call"]);     // the type only, never a name on the chart
    // Keyboard / plain click opens the change dialog.
    await act(async () => pills[0].click());
    expect(document.querySelector(".md-box h2").textContent).toBe("Call again · Arjun");
    await act(async () => dialogButton("Cancel").click());
    // Drag Kiran's call one hour later (72 px = 1 hour on "Today") and drop it on Ping's row.
    document.elementFromPoint = jest.fn(() => chart.querySelector('[data-row="a2"]'));
    api.patch.mockResolvedValue({ data: {} });
    await act(async () => { pills[1].dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 10 })); });
    await act(async () => { window.dispatchEvent(new MouseEvent("pointermove", { clientX: 172, clientY: 50 })); });
    expect(pills[1].getAttribute("data-dragging")).toBe("true");
    await act(async () => { window.dispatchEvent(new MouseEvent("pointerup", { clientX: 172, clientY: 50 })); });
    await flush();
    expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/x2", { scheduled_for: "2026-12-19T13:00:00.000Z", agent_id: "a2" });
  } finally {
    delete document.elementFromPoint;
    jest.useRealTimers();
  }
});

test("Flow: + on an empty path plans it with AI; the steps show before saving and the ready-made automation is removed again on cancel", async () => {
  mockSearch = "view=flow";
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/ai-crew/flow") ? FLOW : url.endsWith("/ai-crew/feed") ? FEED : {} }));
  const PLANNED = [{ id: "", kind: "email", offset_minutes: 0, when: "Right away", subject: "Your proposal", message: "Hi {{first_name}}", label: "Proposal", sender: "platform" },
    { id: "", kind: "call", offset_minutes: 2880, when: "Day 2", message: "Ask if they have questions", label: "Check in" }];
  api.post.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/automations") ? { id: "f9", name: "Proposal follow-up", enabled: false, steps: [] }
    : url.endsWith("/assist") ? { reply: "Planned 2 steps.", changes: ["Step 1 added: Email"], steps: PLANNED } : {} }));
  api.put.mockResolvedValue({ data: {} });
  api.delete.mockResolvedValue({ data: { ok: true } });
  await act(async () => root.render(<Crew />));
  await flush();
  await act(async () => container.querySelector('[data-node="empty-yes"] .cf-plus').click());
  expect(document.querySelector(".md-box h2").textContent).toBe("Plan this path with AI");
  await act(async () => [...document.querySelectorAll(".md-box .cf-pick")][0].click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/automations", { template: "proposal" });
  expect(api.post.mock.calls[1][0]).toBe("/workspaces/w1/automations/f9/assist");
  expect(document.querySelector(".fp-steps").textContent).toContain("Email · SalesMars mail · Your proposal");
  expect(document.querySelector(".fp-steps").textContent).toContain("Day 2");
  await act(async () => dialogButton("Save these steps").click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/automations/f9", { steps: PLANNED.map(({ id, ...rest }) => rest) });
  expect(api.delete).not.toHaveBeenCalled();

  // Cancelling a fresh plan removes the ready-made automation it added.
  await act(async () => container.querySelector('[data-node="empty-yes"] .cf-plus').click());
  await act(async () => [...document.querySelectorAll(".md-box .cf-pick")][0].click());
  await flush();
  await act(async () => dialogButton("Cancel").click());
  await flush();
  expect(api.delete).toHaveBeenCalledWith("/workspaces/w1/automations/f9");
});

test("the timeline groups many steps of one type into one pill that opens the list of leads, where all can be moved together", async () => {
  jest.useFakeTimers({ now: new Date("2026-12-19T06:00:00Z"), doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
  const mail = (id, at, name) => ({ id: `automation:${id}`, source: "automation", kind: "email", state: "upcoming", at, lead_id: `l-${id}`, lead_name: name, agent: { id: "a2", name: "Ping" }, title: "Email", detail: "New lead follow-up", editable: true });
  const feed = { items: [mail("e1", "2026-12-19T12:05:00+00:00", "Asha"), mail("e2", "2026-12-19T12:20:00+00:00", "Dev"), mail("e3", "2026-12-19T12:40:00+00:00", "Isha")], counts: { upcoming: 3 } };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/ai-crew/flow") ? FLOW : url.endsWith("/ai-crew/feed") ? feed : {} }));
  api.post.mockResolvedValue({ data: {} });
  mockSearch = "view=timeline";
  try {
    await act(async () => root.render(<Crew />));
    await flush();
    const pills = [...container.querySelectorAll('[data-row="a2"] .tl-pill')];
    expect(pills).toHaveLength(1);
    expect(pills[0].textContent).toBe("3 emails");
    expect(pills[0].textContent).not.toContain("Asha");
    await act(async () => pills[0].click());
    expect(document.querySelector(".md-box h2").textContent).toBe("3 emails · Ping");
    expect([...document.querySelectorAll(".tl-group a")].map((node) => node.textContent)).toEqual(["Asha", "Dev", "Isha"]);
    await act(async () => dialogButton("1 hour later").click());
    await flush();
    expect(api.post.mock.calls.map(([url, body]) => [url, body.at])).toEqual([
      ["/workspaces/w1/ai-crew/steps/automation/e1", "2026-12-19T13:05:00.000Z"], ["/workspaces/w1/ai-crew/steps/automation/e2", "2026-12-19T13:20:00.000Z"],
      ["/workspaces/w1/ai-crew/steps/automation/e3", "2026-12-19T13:40:00.000Z"]]);
  } finally {
    jest.useRealTimers();
  }
});

test("Activity: a plan waiting for a yes says how late it is and approves in one click; a crew question is answered right from the list", async () => {
  jest.useFakeTimers({ now: new Date("2026-12-19T11:00:00Z"), doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
  mockSearch = "view=activity";
  const RUNS = [{ id: "r2", status: "completed", created_at: "2026-12-19T03:30:00+00:00", strategy: { headline: "Call the warm leads" }, action_counts: { calls: 2, emails: 0, awaiting_approval: 2 },
    approval: { status: "pending", mode: "review" } }];
  const feed = { items: [
    { id: "action:x1", source: "action", kind: "call", state: "needs_you", at: "2026-12-19T05:00:00+00:00", lead_id: "l1", lead_name: "Asha", agent: { id: "a1", name: "Rova" }, title: "AI call", detail: "", editable: true },
    { id: "action:x2", source: "action", kind: "call", state: "needs_you", at: "2026-12-19T15:00:00+00:00", lead_id: "l2", lead_name: "Dev", agent: { id: "a1", name: "Rova" }, title: "AI call", detail: "", editable: true },
    { id: "question:q7", source: "question", kind: "lead_request", state: "needs_you", at: "2026-12-19T09:00:00+00:00", lead_id: "l3", lead_name: "Kavya", agent: { id: "a0", name: "Sales Strategist" },
      title: "Meeting outcome", detail: "How did the meeting with Kavya go?", answerable: true }], counts: { needs_you: 3 } };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/ai-crew/flow") ? FLOW : url.endsWith("/ai-crew/feed") ? feed : url.endsWith("/ai-ops/runs") ? RUNS : {} }));
  api.post.mockResolvedValue({ data: { approved: 2, removed: 0 } });
  try {
    await act(async () => root.render(<Crew />));
    await flush();
    const wait = container.querySelector(".ca-wait");
    expect(wait.textContent).toContain("2 steps wait for your yes. 1 is already past its time.");
    await act(async () => button("Approve and run").click());
    await flush();
    expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/plan/approve", { skip: [] });
    // The meeting question: Answer opens a box and saves on the lead.
    await act(async () => button("Answer").click());
    expect(document.querySelector(".md-box h2").textContent).toBe("Meeting outcome");
    const box = document.querySelector(".md-box textarea");
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, "They want 20 seats."); box.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => dialogButton("Answer").click());
    await flush();
    expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-crew/questions/q7/answer", { answer: "They want 20 seats." });
  } finally {
    jest.useRealTimers();
  }
});

test("Flow: stage badges show who reached each stage and who was lost; WhatsApp steps are marked manual and turn into emails in one click", async () => {
  mockSearch = "view=flow";
  const flow = { ...FLOW, automations: [{ ...FLOW.automations[0], steps: [...FLOW.automations[0].steps, { id: "s3", kind: "whatsapp", offset_minutes: 2880, message: "Hi {{first_name}}", label: "day 2" }] }] };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-agents") ? TEAM : url.endsWith("/ai-crew/flow") ? flow : url.endsWith("/ai-crew/feed") ? FEED : {} }));
  api.put.mockResolvedValue({ data: {} });
  await act(async () => root.render(<Crew />));
  await flush();
  const strip = [...container.querySelectorAll(".fp-strip li")].map((node) => node.textContent);
  expect(strip[0]).toBe("New312 reached · 2 lost");
  expect(strip[1]).toBe("Lost1");
  const whatsapp = container.querySelector('[data-testid="box-step-s3"]');
  expect(whatsapp.getAttribute("data-health")).toBe("manual");
  expect(whatsapp.textContent).toContain("WhatsApp · manual, you send it");
  await act(async () => container.querySelector('[data-testid="box-automation-f1"] .cf-hit').click());
  await act(async () => button("Change settings").click());
  expect(document.querySelector(".cf-callout[data-tone=manual]").textContent).toContain("1 WhatsApp step is manual");
  await act(async () => dialogButton("Make it an email").click());
  await flush();
  const [url, body] = api.put.mock.calls[0];
  expect(url).toBe("/workspaces/w1/automations/f1");
  expect(body.steps.map((step) => step.kind)).toEqual(["email", "call", "email"]);
  expect(body.steps[2].subject).toBe("day 2");
});
