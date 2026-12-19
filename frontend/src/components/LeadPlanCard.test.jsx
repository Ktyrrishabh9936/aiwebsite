import React, { act } from "react";
import { createRoot } from "react-dom/client";
import LeadPlanCard from "./LeadPlanCard";
import OwnerCallSetting from "./OwnerCallSetting";
import OwnerApproval from "../pages/OwnerApproval";
import api from "../lib/api";

jest.mock("../lib/api", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn() }, formatError: (detail) => (detail ? String(detail) : "") }));
let mockToken = "tok";
jest.mock("react-router-dom", () => ({ useSearchParams: () => [{ get: () => mockToken }] }), { virtual: true });
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

let container, root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const byTest = (id) => container.querySelector(`[data-testid="${id}"]`);
const STEPS = [
  { id: "s1", channel: "email", agent_name: "Follow-up Agent", after_hours: 2, purpose: "Send the recap.", subject: "Recap", status: "planned", talking_points: [] },
  { id: "s2", channel: "call", agent_name: "Proposal Agent", after_hours: 24, purpose: "Walk through pricing.", status: "planned", talking_points: ["Confirm 20 seats"] },
];
const PLAN = { id: "p1", status: "pending", goal: "Book the demo", learned: ["Needs 20 seats"], steps: STEPS };

test("a waiting plan shows the insight and steps, and approving sends only the steps that were kept", async () => {
  api.get.mockResolvedValue({ data: { plan: PLAN, insights: [{ at: "2026-11-17T05:00:00Z", text: "Ready once the price is clear.", signals: ["Asked for a demo"], risks: [] }], writing: false, mode: "review" } });
  api.post.mockResolvedValue({ data: {} });
  await act(async () => root.render(<LeadPlanCard wsId="w1" leadId="l1" />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/lead-plans/lead/l1");
  expect(container.textContent).toContain("Waiting for your approval");
  expect(container.textContent).toContain("Ready once the price is clear.");
  expect(container.textContent).toContain("Proposal Agent");
  expect(container.textContent).toContain("Confirm 20 seats");
  expect(byTest("lead-plan-approve").textContent).toContain("Approve 2 steps");
  await act(async () => container.querySelector('input[type="checkbox"]').click());
  expect(byTest("lead-plan-approve").textContent).toContain("Approve 1 step");
  await act(async () => byTest("lead-plan-approve").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/lead-plans/p1/approve", { skip: ["s1"] });
});

test("with no plan yet the owner can ask for one, and a switched-off workspace is told where to turn it on", async () => {
  api.get.mockResolvedValue({ data: { plan: null, insights: [], writing: false, mode: "review" } });
  api.post.mockResolvedValue({ data: {} });
  await act(async () => root.render(<LeadPlanCard wsId="w1" leadId="l1" />));
  await flush();
  await act(async () => byTest("lead-plan-write").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/lead-plans/lead/l1/write");

  api.get.mockResolvedValue({ data: { plan: null, insights: [], writing: false, mode: "off" } });
  await act(async () => root.render(<LeadPlanCard wsId="w1" leadId="l2" />));
  await flush();
  expect(container.textContent).toContain("Lead plans are switched off");
  expect(byTest("lead-plan-write")).toBeNull();
});

test("approval calls cannot be switched on without a number, and switching on saves the number with it", async () => {
  api.get.mockResolvedValue({ data: { lead_plans: "review", owner_calls: false, owner_phone: "", suggested_phone: "", voice_agent_ready: true, follows_autonomy: true } });
  api.put.mockResolvedValue({ data: { lead_plans: "review", owner_calls: true, owner_phone: "+919811112222", voice_agent_ready: true, follows_autonomy: true } });
  await act(async () => root.render(<OwnerCallSetting wsId="w1" />));
  await flush();
  const toggle = container.querySelector('[role="switch"]');
  expect(toggle.disabled).toBe(true);
  const input = container.querySelector("#ljp-owner-phone");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "+91 98111 12222"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(toggle.disabled).toBe(false);
  await act(async () => toggle.click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/lead-plans/settings", { owner_calls: true, owner_phone: "+919811112222" });
  expect(toggle.getAttribute("aria-checked")).toBe("true");
});

test("the emailed link approves with a POST and shows a used link as already decided", async () => {
  api.get.mockResolvedValue({ data: { kind: "lead_plan", business: "Studio", lead_name: "Asha Rao", status: "pending", open: true, steps: STEPS, app_url: "https://app/x" } });
  api.post.mockResolvedValue({ data: { kind: "lead_plan", business: "Studio", lead_name: "Asha Rao", status: "approved", open: false, approved: 2, steps: STEPS, app_url: "https://app/x" } });
  await act(async () => root.render(<OwnerApproval />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/ai-ops/approve/tok");
  expect(api.post).not.toHaveBeenCalled();  // opening the link never approves anything
  await act(async () => byTest("owner-approve").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/ai-ops/approve/tok/approve", { skip: [] });
  expect(container.textContent).toContain("Approved. 2 steps will run");
  expect(byTest("owner-approve")).toBeNull();

  api.get.mockResolvedValue({ data: { kind: "meeting", business: "Studio", lead_name: "Asha Rao", status: "confirmed", open: false, start: "2026-11-19T09:30:00Z", timezone: "Asia/Kolkata", app_url: "https://app/x" } });
  mockToken = "used";
  await act(async () => root.render(<OwnerApproval key="used" />));
  await flush();
  expect(container.textContent).toContain("already decided");
});

test("a template plan and a lead nobody reached are labelled, and every step that did not run says why", async () => {
  const steps = [
    { id: "s1", channel: "task", agent_name: null, purpose: "Suggested call (the AI cannot place it): Try again.", status: "suggested", changed_reason: "unanswered_limit", changed_text: "Left to you because the AI stops calling after 6 unanswered tries." },
    { id: "s2", channel: "call", agent_name: "Follow-up Agent", purpose: "One more call.", status: "scheduled", scheduled_for: "2026-11-19T04:00:00Z", defer_reason: "call_limit", deferrals: 1, result: "Today's limit of 20 AI calls was reached. Moved to the next calling hours.", talking_points: [] },
    { id: "s3", channel: "email", agent_name: "Follow-up Agent", purpose: "Write to them.", status: "skipped", skip_reason: "agent_off", result: "The Follow-up Agent was switched off after the plan was made.", subject: "Hello" },
    { id: "s4", channel: "email", agent_name: "Follow-up Agent", purpose: "Recap.", status: "done", result: "Email sent to asha@example.com.", subject: "Recap" },
  ];
  api.get.mockResolvedValue({ data: { plan: { id: "p2", status: "approved", template: true, situation: "no_answer", call_attempts: 3, goal: "Reach the lead", steps }, insights: [], writing: false, mode: "auto" } });
  await act(async () => root.render(<LeadPlanCard wsId="w1" leadId="l1" />));
  await flush();
  expect(byTest("lead-plan-template").textContent).toContain("Template plan, AI was unavailable.");
  expect(byTest("lead-plan-no-answer").textContent).toContain("Not reached after 3 calls.");
  const reasons = [...container.querySelectorAll('[data-testid="lead-plan-step-reason"]')].map((node) => node.textContent);
  expect(reasons).toEqual([
    "Left to you because the AI stops calling after 6 unanswered tries.",
    "Moved: Today's limit of 20 AI calls was reached. Moved to the next calling hours.",
    "Not done: The Follow-up Agent was switched off after the plan was made.",
  ]);
  expect(container.textContent).toContain("Email sent to asha@example.com.");
});

test("a plan the AI wrote after a conversation carries neither label", async () => {
  api.get.mockResolvedValue({ data: { plan: { ...PLAN, template: false, situation: "conversation" }, insights: [], writing: false, mode: "review" } });
  await act(async () => root.render(<LeadPlanCard wsId="w1" leadId="l1" />));
  await flush();
  expect(byTest("lead-plan-template")).toBeNull();
  expect(byTest("lead-plan-no-answer")).toBeNull();
  expect(container.querySelector('[data-testid="lead-plan-step-reason"]')).toBeNull();
});

test("before approval the owner can delete a step and the AI's notes, and the save sends what was removed", async () => {
  api.get.mockResolvedValue({ data: { plan: PLAN, insights: [], writing: false, mode: "review" } });
  api.patch.mockResolvedValue({ data: {} });
  await act(async () => root.render(<LeadPlanCard wsId="w1" leadId="l1" />));
  await flush();
  const change = [...container.querySelectorAll("button")].find((b) => b.textContent === "Change");
  await act(async () => change.click());
  expect(container.querySelectorAll('[data-testid="lead-plan-edit-step"]').length).toBe(2);
  await act(async () => container.querySelector('[aria-label="Delete step 1"]').click());
  await act(async () => container.querySelector('[aria-label="Delete note 1"]').click());
  expect(container.querySelectorAll('[data-testid="lead-plan-edit-step"]').length).toBe(1);
  expect(container.querySelector('[aria-label="Delete step 1"]').disabled).toBe(true);   // one step must stay
  await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent.includes("Save changes")).click());
  await flush();
  const [url, body] = api.patch.mock.calls[0];
  expect(url).toBe("/workspaces/w1/lead-plans/p1");
  expect(body.remove).toEqual(["s1"]);
  expect(body.learned).toEqual([]);
  expect(body.steps).toEqual([{ id: "s2", purpose: "Walk through pricing.", after_hours: 24, talking_points: ["Confirm 20 seats"] }]);
});
