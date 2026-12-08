import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Home, { pipelineStages, planSteps } from "./Home";
import { activityBars } from "./home/HomeParts";
import api from "../../lib/api";

const mockRun = jest.fn();
const now = new Date();
const iso = (hoursFromNow) => new Date(now.getTime() + hoursFromNow * 3600000).toISOString();
const day = now.toISOString().slice(0, 10);
const mockShell = { zone: "UTC", reloadCounts: jest.fn(), openAi: jest.fn(), analytics: {
  today: day, status_counts: { new: 14, ai_qualified: 9, won: 6, lost: 3 },
  totals: { leads: 32, customers: 6, active_leads: 23, new_leads: 14, payments_collected: "245,000", due_amount: "80,000" },
  today_totals: { leads: 4 }, this_month_totals: { leads: 11, payments_collected: "120,000", receipts: 2 },
  day_buckets: [{ date: day, leads: 4, payments_collected: "20,000" }], month_buckets: [{ month: day.slice(0, 7), leads: 11, payments_collected: "120,000" }],
  recent_receipts: [{ id: "r1", lead_id: "l9", lead_name: "Priya Sharma", amount: "120000", payment_date: day, payment_method: "bank_transfer", receipt_number: "R-0142" }],
} };
let mockParams = new URLSearchParams();
const mockSetParams = jest.fn();
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1", name: "Website leads", currency: "INR" }, shell: mockShell }), useSearchParams: () => [mockParams, mockSetParams], Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Sarah Mitchell" } }) }));
jest.mock("../../components/AiStatus", () => ({ useAiStatus: () => ({ state: "untested", run: mockRun }), aiErrorMessage: (error) => error.message }));
jest.mock("../../components/ChatText", () => ({ ChatText: ({ text }) => <span>{text}</span> }));
jest.mock("../../lib/managerAgent", () => ({ conversationId: () => "conversation", newManagerId: () => "request", loadManagerConversation: jest.fn(async () => ({ messages: [] })) }));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const todayPlan = () => ({
  settings: { timezone: "UTC", enabled: true, lead_plans: "review" }, run: { created_at: iso(-3) },
  agents: [{ id: "g1", name: "Rova", enabled: true, actions: ["call", "email"] }],
  lead_plans: [{ id: "p1", lead_id: "l1", lead_name: "Anita Desai", goal: "Agree the budget.", source: "ai", steps: [{ id: "s1", channel: "email", after_hours: 1 }, { id: "s2", channel: "call", after_hours: 28 }] }],
  actions: [
    { id: "a1", kind: "email", status: "awaiting_approval", lead_id: "l2", lead_name: "Priya Sharma", scheduled_for: iso(2) },
    { id: "a2", kind: "call", status: "awaiting_approval", lead_id: "l3", lead_name: "Rahul K.", scheduled_for: iso(2) },
    { id: "a3", kind: "lead_request", status: "awaiting_admin", lead_id: "l4", lead_name: "Kavya Nair", payload: { requests: ["Can you start before January?"] } },
    { id: "a4", kind: "call", status: "scheduled", lead_id: "l5", lead_name: "Dev R.", agent_name: "Rova", purpose_label: "Follow-up call", scheduled_for: iso(1) },
  ],
  meetings: [{ id: "m1", lead_id: "l6", lead_name: "Imran Sheikh", status: "proposed", start: iso(30), requested_text: "Wednesday 3 pm" }, { id: "m2", lead_name: "Old", status: "cancelled", start: iso(1) }],
});
const summary = () => ({
  new_leads: { today: 4, week: 9, called_today: 3, sources: [{ source: "meta_lead_ads", today: 3, week: 6 }, { source: "manual", today: 1, week: 3 }] },
  followups: { due_today: 2, overdue: 1, next: [{ id: "t1", lead_id: "l7", lead_name: "Arjun Patel", title: "Send the revised quote", due_at: iso(3) }] },
  calls: { placed: 9, answered: 6, to_place: 5, last_at: iso(-1) },
  strategist: { plans_written: 5, from_template: 1, approved: 3, waiting: 1, last: { lead_id: "l1", lead_name: "Anita Desai", at: iso(-1) } },
  roles: [{ role: "follow_up", label: "Follow-up Agent", calls_placed: 2, calls_answered: 1, emails_sent: 0, planned: 1, failed: 1, skipped: 1 }],
  stopped: [{ id: "x1", lead_id: "l8", lead_name: "Vikram Singh", kind: "call", status: "skipped", skip_reason: "do_not_call", text: "The lead is marked do-not-call." }], stopped_total: 1,
});
const briefing = () => ({ generated_at: iso(0), profile_ready: false, active_opportunities: 14, overdue_tasks: 5, stale_leads: 12, known_pipeline_value: null, unpriced_opportunities: 14, capped: false,
  priorities: [{ lead_id: "l1", name: "Rishabh Katiyar", stage: "ai_qualified", owner: "Unassigned", next_action: "Review the outstanding commitment.", signals: [{ reason: "2 pending actions are overdue." }] }] });
const checklist = () => ({ done: 1, total: 2, next: { key: "strategy", title: "Build your sales strategy" },
  items: [{ key: "brain", title: "Train your Business Brain", done: true, href: "/old" }, { key: "strategy", title: "Build your sales strategy", description: "A month-by-month plan.", done: false, minutes: 6, href: "/app/w/w1/setup" }] });

let root, container;
const flush = () => act(async () => { for (let turn = 0; turn < 6; turn += 1) await Promise.resolve(); });
const button = (text, scope = document) => [...scope.querySelectorAll("button")].find((node) => node.textContent.includes(text));
const section = (label) => container.querySelector(`[aria-labelledby="${label}"]`);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockParams = new URLSearchParams();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-ops/today") ? todayPlan() : url.endsWith("/home-summary") ? summary() : url.endsWith("/sales/briefing") ? briefing()
    : url.endsWith("/onboarding/checklist") ? checklist()
    : { fields: [], states: [{ key: "new", label: "New" }, { key: "ai_qualified", label: "AI Qualified" }, { key: "won", label: "Won" }, { key: "lost", label: "Lost" }] } }));
  api.post.mockResolvedValue({ data: {} });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); try { localStorage.clear(); } catch { /* no storage */ } });

test("every section is filled from the workspace's stored data", async () => {
  await act(async () => root.render(<Home />));
  await flush();
  expect(container.querySelector(".hm-head").textContent).toMatch(/Good (morning|afternoon|evening), Sarah\./);
  expect(container.querySelector(".hm-head").textContent).toContain("4 things need you · the AI has placed 9 of today’s 14 calls.");

  const setup = section("hm-setup-title");
  expect(setup.textContent).toContain("Get the most out of SalesMars");
  expect(setup.textContent).toContain("1 of 2 done · Next: build your sales strategy");
  expect([...setup.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual(["/app/w/w1/brain", "/app/w/w1/brain/strategy"]);

  const needs = section("hm-needs-title");
  expect([...needs.querySelectorAll(".hm-tag")].map((tag) => tag.textContent)).toEqual(["Plan", "Today’s plan", "Meeting", "Question"]);
  expect(needs.textContent).toContain("Agree the budget. Email in 1 h → Call in 28 h");
  expect(needs.textContent).toContain("1 AI call and 1 email wait for your approval");
  expect(needs.textContent).toContain("Imran Sheikh wants a meeting");
  expect(needs.textContent).toContain("Can you start before January?");
  expect(needs.textContent).not.toContain("Old");

  expect([...container.querySelectorAll(".hm-stats li")].map((tile) => tile.textContent)).toEqual([
    "TOTAL LEADS324 today · 11 this month", "TOTAL COLLECTED₹2.5L₹1.2L this month", "OUTSTANDING₹80KStill to be collected · See who owes", "CUSTOMERS614 in New · 23 active leads"]);

  const today = section("hm-today-title").textContent;
  expect(today).toContain("AI CALLS9 of 146 answered · 5 still to place");
  expect(today).toContain("FOLLOW-UPS DUE31 overdue");
  expect(today).toContain("AI call · Dev R.");
  expect(today).toContain("Follow-up · Arjun Patel");

  const ai = section("hm-ai-title").textContent;
  expect(ai).toContain("Orbit · StrategistDaily run on");
  expect(ai).toContain("Today: 5 plans written · 3 approved · 1 waiting for you");
  expect(ai).toContain("Lead plans wait for your approval");
  expect(ai).toContain("Rova · Calling agent");
  expect(ai).toContain("Today: 9 calls placed · 6 answered · 3 not answered");
  expect(ai).toContain("Follow-up2 placed · 1 answered · 1 planned · 1 failed · 1 not run");
  expect(ai).toContain("STOPPED TODAY · 1");
  expect(ai).toContain("Vikram Singh: The lead is marked do-not-call.");

  const insights = section("hm-insights-title").textContent;
  expect(insights).toContain("Active opportunities14");
  expect(insights).toContain("Known pipeline valueNo deal value field");
  expect(insights).toContain("AI Qualified · No salesperson");
  expect(insights).not.toContain("ai_qualified");
  expect(insights).toContain("Complete sales setup");

  expect(container.textContent).toContain("Daily activity");
  expect(container.textContent).toContain("Monthly activity");
  expect([...section("hm-pipe-title").querySelectorAll(".hm-pipe > div")].map((row) => row.textContent)).toEqual(["New14", "AI Qualified9", "Won6"]);
  expect(section("hm-money-title").textContent).toContain("Priya Sharma");
  expect(section("hm-money-title").textContent).toContain("Bank transfer · R-0142");
  expect([...section("hm-new-title").querySelectorAll("tbody tr")].map((row) => row.textContent)).toEqual(["Meta lead ads36", "Added by hand13"]);
  expect(section("hm-new-title").textContent).toContain("3 already called");
});

test("a plan is approved in place and today's waiting actions are approved together", async () => {
  await act(async () => root.render(<Home />));
  await flush();
  const rows = [...section("hm-needs-title").querySelectorAll(".hm-need")];
  await act(async () => button("Approve", rows[0]).click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/lead-plans/p1/approve", {});
  await act(async () => button("Approve all", rows[1]).click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/a1/approve");
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/a2/approve");
  await act(async () => button("Confirm", rows[2]).click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/meetings/m1/confirm", {});
});

test("a lead's question is answered in a dialog", async () => {
  await act(async () => root.render(<Home />));
  await flush();
  await act(async () => button("Answer", section("hm-needs-title")).click());
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("Answer Kavya Nair");
  const area = dialog.querySelector("textarea");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, "Yes, from 15 December."); area.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => dialog.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/a3/reply", { subject: "", message: "Yes, from 15 December." });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

test("a message goes to the AI Manager and its reply streams into the docked chat", async () => {
  mockRun.mockImplementation(async (message, history, onText) => { onText("3 leads went cold."); return "3 leads went cold."; });
  await act(async () => root.render(<Home />));
  await flush();
  expect(button("Who owes the ₹80K outstanding?", container)).toBeTruthy();
  await act(async () => button("How is this month going?", container).click());
  await flush();
  expect(mockRun).toHaveBeenCalledWith("How is this month going?", [], expect.any(Function), { agentMode: true, conversationId: "conversation", requestId: "request", onEvent: expect.any(Function) });
  expect(container.querySelector(".hm-user").textContent).toBe("How is this month going?");
  expect(container.textContent).toContain("3 leads went cold.");
  expect(mockShell.reloadCounts).toHaveBeenCalled();
  await act(async () => button("Open AI mode", container).click());
  expect(mockShell.openAi).toHaveBeenCalled();
});

test("a request handed over in the address is sent to the AI Manager once and then removed", async () => {
  mockParams = new URLSearchParams("ask=Look at these 2 leads together");
  mockSetParams.mockImplementation((change) => { mockParams = change(mockParams); });
  mockRun.mockResolvedValue();
  await act(async () => root.render(<Home />));
  await flush();
  expect(mockRun).toHaveBeenCalledTimes(1);
  expect(mockRun.mock.calls[0][0]).toBe("Look at these 2 leads together");
  expect(mockSetParams).toHaveBeenCalledWith(expect.any(Function), { replace: true });
  expect(mockParams.get("ask")).toBeNull();
  await act(async () => root.render(<Home />));
  await flush();
  expect(mockRun).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("Look at these 2 leads together");
});

test("nothing waiting, a finished set-up and an empty day read as such", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-ops/today") ? { settings: { timezone: "UTC", enabled: false, lead_plans: "auto" }, actions: [], meetings: [], lead_plans: [], agents: [] }
    : url.endsWith("/home-summary") ? { new_leads: { today: 0, week: 0, called_today: 0, sources: [] }, followups: { due_today: 0, overdue: 0, next: [] }, calls: { placed: 0, answered: 0, to_place: 0, last_at: null },
      strategist: { plans_written: 0, from_template: 0, approved: 0, waiting: 0, last: null }, roles: [], stopped: [], stopped_total: 0 }
    : url.endsWith("/sales/briefing") ? { ...briefing(), profile_ready: true, priorities: [] } : url.endsWith("/onboarding/checklist") ? { done: 2, total: 2, next: null, items: [{ key: "brain", title: "Train", done: true }] } : { states: [], fields: [] } }));
  await act(async () => root.render(<Home />));
  await flush();
  expect(container.querySelector('[aria-labelledby="hm-setup-title"]')).toBeNull();
  expect(section("hm-needs-title").textContent).toContain("Nothing needs you. The AI is working from its own plans.");
  expect(container.querySelector(".hm-head").textContent).toContain("Nothing needs you right now.");
  expect(section("hm-ai-title").textContent).toContain("Daily run off");
  expect(section("hm-ai-title").textContent).toContain("Lead plans run on their own");
  expect(section("hm-ai-title").textContent).not.toContain("STOPPED TODAY");
  expect(section("hm-today-title").textContent).toContain("None placed or planned");
  expect(section("hm-insights-title").textContent).toContain("No lead at risk in the recorded data.");
  expect(section("hm-insights-title").textContent).not.toContain("Complete sales setup");
  expect(section("hm-new-title").textContent).toContain("No new leads in the last 7 days.");
});

test("helpers: pipeline stages, plan steps and chart bars", () => {
  expect(pipelineStages([{ key: "new" }, { key: "ai_qualified" }, { key: "meeting_booked" }, { key: "won" }, { key: "lost" }]).map((state) => state.key)).toEqual(["new", "ai_qualified", "meeting_booked", "won"]);
  expect(planSteps({ steps: [{ channel: "task", after_hours: 0 }, { channel: "call", after_hours: 72 }] })).toBe("Task for you now → Call in 3 days");
  const days = activityBars([{ date: "2026-09-09", leads: 2, payments_collected: "1,500" }], "day", "2026-09-10", 3);
  expect(days.map((bar) => [bar.label, bar.leads, bar.collected])).toEqual([["8 Sep", 0, 0], ["9 Sep", 2, 1500], ["10 Sep", 0, 0]]);
  expect(activityBars([{ month: "2026-09", leads: 13 }], "month", "2026-12-08", 4).map((bar) => bar.label)).toEqual(["Sep 2026", "Oct 2026", "Nov 2026", "Dec 2026"]);
});
