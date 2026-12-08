import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Autonomy from "./Autonomy";
import api from "../../lib/api";

jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1", name: "Website leads" } }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), put: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../components/OwnerCallSetting", () => ({ __esModule: true, default: ({ onChanged }) => <button type="button" data-testid="owner-call-setting" onClick={() => onChanged({ lead_plans: "off" })}>plans off</button> }));

const SETTINGS = { enabled: false, run_time: "09:00", timezone: "Asia/Kolkata", plan_approval: "review", calls: "auto", lead_emails: "auto", max_calls_per_day: 20, max_emails_per_day: 30, report_email: "",
  meeting_mode: "auto", meeting_duration_minutes: 30, meeting_hours: { start: "10:00", end: "18:00" }, meeting_days: [0, 1, 2, 3, 4], configured: true, lead_plans: "review", lead_plans_chosen: false };

let root, container;
const flush = () => act(async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); });
const card = () => container.querySelector('[data-testid="lead-plan-auto"]');
const toggle = () => card().querySelector('input[type="checkbox"]');
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-ops/settings") ? SETTINGS : { channels: {} } }));
  api.put.mockImplementation((url, body) => Promise.resolve({ data: { ...body } }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("lead plans wait for approval by default, and switching them on says real calls and emails go out without a click", async () => {
  await act(async () => root.render(<Autonomy />));
  await flush();
  expect(toggle().checked).toBe(false);
  expect(card().textContent).toContain("Nothing is called or emailed until you approve that plan.");
  expect(card().textContent).toContain("If you switch this on, real calls and emails go out without a click.");
  expect(card().textContent).toContain("This does not depend on the daily run.");

  await act(async () => toggle().click());
  await flush();
  // saved at once through the lead-plan setting, never through the daily-run form
  expect(api.put).toHaveBeenCalledTimes(1);
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/lead-plans/settings", { lead_plans: "auto" });
  expect(toggle().checked).toBe(true);
  expect(card().textContent).toContain("real calls and emails go out to leads without a click from you");

  await act(async () => toggle().click());
  await flush();
  expect(api.put).toHaveBeenLastCalledWith("/workspaces/w1/lead-plans/settings", { lead_plans: "review" });
  expect(toggle().checked).toBe(false);
});

test("with lead plans switched off the switch is disabled and says where to turn them on", async () => {
  await act(async () => root.render(<Autonomy />));
  await flush();
  await act(async () => container.querySelector('[data-testid="owner-call-setting"]').click());
  await flush();
  expect(toggle().disabled).toBe(true);
  expect(card().textContent).toContain("Lead plans are switched off below");
});

test("the meeting choice defaults to a phone call to the owner and necessary work is shown as always on", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-ops/settings")
    ? { ...SETTINGS, meeting_mode: "owner_call", necessary: ["First call to every new lead", "One missed-call email after the second unanswered call"] } : { channels: {} } }));
  await act(async () => root.render(<Autonomy />));
  await flush();
  const group = container.querySelector('[aria-label="When a lead asks for a meeting"]');
  const pressed = () => [...group.querySelectorAll("button")].find((b) => b.getAttribute("aria-pressed") === "true").textContent;
  expect([...group.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Ask me by phone first (recommended)", "Book automatically", "Ask me in the app only"]);
  expect(pressed()).toBe("Ask me by phone first (recommended)");
  expect(container.querySelector('[data-testid="meeting-mode-text"]').textContent).toContain("phones you right after the call");
  const always = container.querySelector('[data-testid="necessary-work"]');
  expect(always.textContent).toContain("One missed-call email after the second unanswered call");
  expect(always.textContent).toContain("never dropped");
  expect(container.textContent).toContain("Necessary work (below) keeps running.");

  await act(async () => [...group.querySelectorAll("button")][2].click());
  await act(async () => container.querySelector('button[type="submit"]').click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/ai-ops/settings", expect.objectContaining({ meeting_mode: "app" }));
});
