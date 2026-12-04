import React, { act } from "react";
import { createRoot } from "react-dom/client";
import DailyPlan from "./DailyPlan";
import api from "../../lib/api";

jest.mock("react-router-dom", () => ({ useParams: () => ({ wsId: "w1" }), useSearchParams: () => [new URLSearchParams("")], Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../components/DailyAiSettings", () => () => <div data-testid="run-settings" />);
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const now = new Date();
const at = (hour, minute = 0) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, minute)).toISOString();
const plan = (extra = {}) => ({
  settings: { enabled: true, timezone: "UTC", run_time: "08:45" }, connectors: { calendar: { connected: true } },
  agents: [{ id: "g1", name: "Ping", role: "Follow-up", enabled: true, actions: ["call", "email"], stages: [], categories: ["warm"] }],
  run: { status: "completed", created_at: at(8, 45), approval: { status: "pending" }, report: { sent: true, to: "sarah@example.com" }, strategy: { headline: "Win back the quiet ones", summary: "Four leads went quiet.", focus: [], risks: [] } },
  actions: [
    { id: "a2", kind: "email", status: "awaiting_approval", lead_id: "l2", lead_name: "Rahul Kapoor", agent_name: "Ping", scheduled_for: at(10), reason: "Gentle nudge on the proposal.", payload: { subject: "Following up" }, category: "warm" },
    { id: "a1", kind: "call", status: "awaiting_approval", lead_id: "l1", lead_name: "Ananya Mehta", agent_name: "Ping", scheduled_for: at(9, 30), reason: "Answer her question on timelines.", category: "warm" },
    { id: "a3", kind: "task", status: "suggested", lead_id: "l3", lead_name: "Priya Sharma", scheduled_for: at(11), reason: "Send the proposal.", allowed: ["task"] },
    { id: "r1", kind: "lead_request", status: "awaiting_admin", lead_id: "l4", lead_name: "Omar Haddad", payload: { requests: ["Can you also handle hosting?"] } },
  ],
  meetings: [{ id: "m1", lead_id: "l4", lead_name: "Omar Haddad", status: "confirmed", start: at(14, 30), topic: "booked on the AI call", duration_minutes: 30 },
    { id: "m2", lead_id: "l5", lead_name: "Jia Chen", status: "proposed", start: at(17), duration_minutes: 30 }],
  ...extra,
});

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.includes(text));

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.post.mockResolvedValue({ data: { approved: 1 } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the plan waits for approval, in time order, and unticked actions are left out", async () => {
  api.get.mockResolvedValue({ data: plan() });
  await act(async () => root.render(<DailyPlan />));
  await flush();
  expect(container.querySelector("h1").textContent).toBe("Today’s plan");
  expect(container.textContent).toContain("Today’s plan is waiting for your approval");
  expect(container.textContent).toContain("3 actions · 1 AI call, 1 email, 1 reminder.");
  const rows = [...container.querySelectorAll('[aria-label="Today’s actions"] li')];
  expect(rows.map((row) => row.querySelector(".dp-time").textContent)).toEqual(["9:30", "10:00", "11:00"]);
  expect(rows[0].textContent).toContain("AI callAnanya Mehta· Ping");
  expect(rows[0].textContent).toContain("Why: Answer her question on timelines.");
  expect(rows[2].textContent).toContain("Reminder for mePriya Sharma· You");
  expect(container.textContent).toContain("Omar Haddad asked: “Can you also handle hosting?”");
  expect(container.textContent).toContain("Today 14:30 · booked on the AI call");
  expect(button("Confirm this time")).toBeDefined();
  expect(container.textContent).toContain("read your CRM at 8:45");
  expect(container.textContent).toContain("emailed to sarah@example.com");

  await act(async () => container.querySelector('[aria-label="Include Rahul Kapoor in the plan"]').click());
  expect(container.textContent).toContain("2 actions · 1 AI call, 1 reminder.");
  await act(async () => button("Approve plan").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/plan/approve", { skip: ["a2"] });
});

test("a lead request is answered by email and a plan that is switched off shows the setup", async () => {
  api.get.mockResolvedValue({ data: plan() });
  await act(async () => root.render(<DailyPlan />));
  await flush();
  const answer = container.querySelector("textarea");
  act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(answer, "Yes, we do."); answer.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => button("Send answer").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/r1/reply", { message: "Yes, we do." });

  act(() => root.unmount()); root = createRoot(container);
  api.get.mockResolvedValue({ data: plan({ settings: { enabled: false, timezone: "UTC" }, run: null, actions: [], meetings: [] }) });
  await act(async () => root.render(<DailyPlan />));
  await flush();
  expect(container.querySelector('[data-testid="run-settings"]')).not.toBeNull();
  expect(button("Run now")).toBeUndefined();
});
