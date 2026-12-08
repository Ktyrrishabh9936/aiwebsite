import React, { act } from "react";
import { createRoot } from "react-dom/client";
import FollowUps, { dayKey, monthCells, taskKind } from "./FollowUps";
import api from "../../lib/api";

const mockShell = { reloadCounts: jest.fn() };
const mockSetParams = jest.fn();
// Follow-ups opens on the calendar; most tests start from the list (?view=list).
const mockStart = { query: "view=list" };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1" }, shell: mockShell }), useSearchParams: () => { const [query, setQuery] = require("react").useState(() => new URLSearchParams(mockStart.query)); return [query, (next) => { mockSetParams(next.toString()); setQuery(new URLSearchParams(next)); }]; },
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("../../lib/timezone", () => ({ inputToUtc: (value) => `${value}:00Z`, zonedInput: (value) => String(value).slice(0, 16) }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));

const at = (days, hour) => { const date = new Date(); date.setHours(hour, 0, 0, 0); date.setDate(date.getDate() + days); return date.toISOString(); };
const reminder = (id, lead, title, when, extra = {}) => ({ id, lead_id: `lead-${id}`, lead_name: lead, title, scheduled_time: when, lead_available: true, ...extra });
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url, options) => {
    const params = options?.params || {};
    if (url.endsWith("/ai-ops/today")) return Promise.resolve({ data: { actions: [
      { id: "a1", kind: "call", status: "scheduled", lead_id: "lead-a1", lead_name: "Ananya Mehta", agent_name: "Ping", reason: "answer her question on timelines", scheduled_for: at(0, 16) },
      { id: "a2", kind: "task", status: "suggested", lead_id: "x", lead_name: "Ignored", scheduled_for: at(0, 9) }],
      meetings: [{ id: "m1", lead_id: "lead-m1", lead_name: "Kavya Nair", start: at(1, 15), status: "confirmed" }, { id: "m2", lead_id: "lead-m2", lead_name: "No time yet", status: "needs_time" }],
      agents: [{ id: "g1", name: "Rova", enabled: true, actions: ["call"] }] } });
    if (params.status === "all") return Promise.resolve({ data: { items: [reminder("d1", "Tom Becker", "Send invoice", at(0, 8), { status: "done", outcome: "Sent" }),
      reminder("c1", "Imran Sheikh", "Payment reminder", at(0, 9), { status: "cancelled" }), reminder("r1", "Priya Sharma", "Send the proposal", at(0, 11), { status: "pending" })], total: 3 } });
    if (!params.start) return Promise.resolve({ data: { items: [reminder("o1", "Rahul Kapoor", "Chase the proposal", at(-4, 11))], total: 1 } });
    return Promise.resolve({ data: { items: [reminder("r1", "Priya Sharma", "Send the proposal", at(0, 11)), reminder("r2", "Dev Rao", "Rebook meeting", at(2, 11))], total: 2 } });
  });
  api.patch.mockResolvedValue({ data: {} });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("today mixes your follow-ups with the AI's, and the other tabs split them by time and owner", async () => {
  await act(async () => root.render(<FollowUps />));
  await flush();
  expect([...container.querySelectorAll('[aria-label="When"] button')].map((tab) => tab.textContent)).toEqual(["Today 2", "Overdue 1", "This week 4", "Done"]);
  const rows = () => [...container.querySelectorAll(".fu-list li")].map((row) => row.textContent);
  expect(rows()).toEqual(["11:00Priya SharmaSend the proposalYouDone", "16:00Ananya MehtaAI call: answer her question on timelinesAI · PingEdit"]);
  expect(container.querySelector(".fu-list a").getAttribute("href")).toBe("/app/w/w1/leads/lead-r1");
  expect(container.querySelector(".fu-side").textContent).toContain("Rahul Kapoor: Chase the proposal — 4 days overdue.");
  expect(taskKind("Onboarding call")).toBe("won");
  expect(taskKind("Send the proposal")).toBe("task");

  // The overdue card can hand the call to the AI: only after a yes, and API refusals are shown.
  const { toast } = require("sonner");
  window.confirm = jest.fn(() => false);
  await act(async () => button("Let Rova call them").click());
  expect(window.confirm).toHaveBeenCalledWith("Let Rova call Rahul Kapoor now? This places a real phone call and uses your AI calls.");
  expect(api.post).not.toHaveBeenCalled();
  window.confirm = jest.fn(() => true);
  api.post.mockRejectedValue({ response: { data: { detail: "This lead is marked Do not call" } } });
  await act(async () => button("Let Rova call them").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/lead-o1/calls/outbound", {});
  expect(toast.error).toHaveBeenCalledWith("This lead is marked Do not call");

  // Meetings sit in the week with a blue "You" pill and no Done button; AI items are today only, and the page says so.
  await act(async () => button("This week 4").click());
  const meeting = [...container.querySelectorAll(".fu-list li")].find((row) => row.textContent.includes("Kavya Nair"));
  expect(meeting.textContent).toContain("Kavya NairMeetingYou");
  expect(meeting.querySelector(".fu-pill").dataset.kind).toBe("meeting");
  expect(meeting.querySelector(".ld-mini")).toBeNull();
  expect(container.querySelector(".fu-note").textContent).toContain("AI calls and emails are shown for today only.");
  await act(async () => button("Today 2").click());

  await act(async () => button("AI").click());
  expect(rows()).toEqual(["16:00Ananya MehtaAI call: answer her question on timelinesAI · PingEdit"]);
  await act(async () => button("Everyone").click());
  await act(async () => button("Done").click());
  await flush();
  expect(rows()).toEqual([expect.stringContaining("Tom BeckerSend invoice — SentYouReopen")]);
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/reminders", { params: expect.objectContaining({ status: "all", offset: 0, limit: 100 }) });
  await act(async () => button("Cancelled").click());
  expect(rows()).toEqual([expect.stringContaining("Imran SheikhPayment reminder · CancelledYouReopen")]);
  await act(async () => button("Reopen").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/reminders/c1", { status: "pending" });

  // Calendar is a view, not a tab: it hides the When tabs and is the default, so the address drops ?view.
  await act(async () => button("Calendar").click());
  await flush();
  expect(mockSetParams).toHaveBeenLastCalledWith("");
  expect(container.querySelector('[aria-label="When"]')).toBeNull();
  // The calendar counts what is due each day (cancelled left out, today's AI work in) and lists the chosen day.
  const today = dayKey(new Date());
  const cell = container.querySelector(`.fu-cal-grid button[aria-pressed="true"]`);
  expect(cell.getAttribute("aria-label")).toMatch(/: 3 due$/);
  expect(rows().map((row) => row.slice(0, 5))).toEqual(["08:00", "11:00", "16:00"]);
  expect(container.querySelector(".fu-day").textContent).toContain("· 3 due");
  expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test("a month calendar starts on Monday", () => {
  const cells = monthCells(new Date(2026, 11, 1));   // 1 December 2026 is a Tuesday
  expect(cells[0].day).toBeUndefined();
  expect(cells[1]).toEqual({ key: "2026-12-01", day: 1 });
  expect(cells).toHaveLength(1 + 31);
});

test("marking a follow-up done records what happened", async () => {
  await act(async () => root.render(<FollowUps />));
  await flush();
  await act(async () => container.querySelector(".fu-list li .ld-mini").click());
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("Priya Sharma: Send the proposal");
  const input = dialog.querySelector("input");
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Sent it"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => dialog.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/reminders/r1", { status: "done", outcome: "Sent it" });
  expect(mockShell.reloadCounts).toHaveBeenCalled();
});

test("AI work waiting for approval is approved, changed or skipped in place", async () => {
  const waiting = (id, lead, hour) => ({ id, kind: "call", status: "awaiting_approval", lead_id: `lead-${id}`, lead_name: lead, agent_id: "g1", agent_name: "Rova", stage: "new",
    reason: "Untouched new lead, first conversation needed", scheduled_for: at(0, hour) });
  const TODAY = { actions: [waiting("w1", "Meera Iyer", 17), waiting("w2", "Arjun Das", 18)], meetings: [], agents: [{ id: "g1", name: "Rova", enabled: true, actions: ["call"], stages: ["new"] }],
    settings: { enabled: true, plan_approval: "review", calls: "auto", lead_emails: "auto", timezone: "UTC" } };
  const reminders = api.get.getMockImplementation();
  api.get.mockImplementation((url, options) => (url.endsWith("/ai-ops/today") ? Promise.resolve({ data: TODAY }) : reminders(url, options)));
  // The server's side: approve schedules the action, cancel removes it.
  api.post.mockImplementation((url) => { const [, id, verb] = url.match(/actions\/([^/]+)\/(\w+)$/); const list = TODAY.actions; const index = list.findIndex((item) => item.id === id);
    if (verb === "approve") list[index] = { ...list[index], status: "scheduled" }; else list.splice(index, 1); return Promise.resolve({ data: {} }); });
  await act(async () => root.render(<FollowUps />));
  await flush();
  const row = (lead) => [...container.querySelectorAll(".fu-list li")].find((node) => node.textContent.includes(lead));
  const inRow = (lead, text) => [...row(lead).querySelectorAll("button")].find((node) => node.textContent === text);
  expect(row("Meera Iyer").textContent).toContain("Needs approval");
  expect(container.querySelector(".fu-waiting").textContent).toContain("2 AI actions are waiting for your approval.");
  expect(container.querySelector('[data-testid="fu-how"]').textContent).toContain("Necessary work never waits for approval");

  await act(async () => inRow("Meera Iyer", "Approve").click());
  expect(row("Meera Iyer").textContent).not.toContain("Needs approval");   // changes before the reload
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/w1/approve");

  await act(async () => inRow("Arjun Das", "Skip").click());
  expect(row("Arjun Das")).toBeUndefined();
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/w2/cancel");

  // Edit opens the plan's own editor in a dialog and saves through the same endpoint.
  api.patch.mockResolvedValue({ data: {} });
  await act(async () => inRow("Meera Iyer", "Edit").click());
  const dialog = container.ownerDocument.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("Edit action for Meera Iyer");
  const time = dialog.querySelector('input[aria-label="Planned time"]');
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(time, "2030-01-02T10:30"); time.dispatchEvent(new Event("input", { bubbles: true })); });
  const save = [...dialog.querySelectorAll("button")].find((node) => /^Save/.test(node.textContent));
  await act(async () => save.click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/w1", { scheduled_for: "2030-01-02T10:30:00Z" });
});

test("Approve all waiting approves every waiting row shown", async () => {
  const waiting = (id, hour) => ({ id, kind: "email", status: "awaiting_approval", lead_id: `lead-${id}`, lead_name: `Lead ${id}`, scheduled_for: at(0, hour) });
  const TODAY = { actions: [waiting("e1", 17), waiting("e2", 18)], meetings: [], agents: [] };
  const reminders = api.get.getMockImplementation();
  api.get.mockImplementation((url, options) => (url.endsWith("/ai-ops/today") ? Promise.resolve({ data: TODAY }) : reminders(url, options)));
  // The server's side: approve schedules the action, cancel removes it.
  api.post.mockImplementation((url) => { const [, id, verb] = url.match(/actions\/([^/]+)\/(\w+)$/); const list = TODAY.actions; const index = list.findIndex((item) => item.id === id);
    if (verb === "approve") list[index] = { ...list[index], status: "scheduled" }; else list.splice(index, 1); return Promise.resolve({ data: {} }); });
  await act(async () => root.render(<FollowUps />));
  await flush();
  await act(async () => button("Approve all waiting").click());
  await flush();
  expect(api.post.mock.calls.map(([url]) => url)).toEqual(["/workspaces/w1/ai-ops/actions/e1/approve", "/workspaces/w1/ai-ops/actions/e2/approve"]);
  expect(container.querySelector(".fu-waiting")).toBeNull();
});
