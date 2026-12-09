import React, { act } from "react";
import { createRoot } from "react-dom/client";
import PlanApproval, { planDay } from "./PlanApproval";
import api from "../lib/api";

jest.mock("react-router-dom", () => ({ useSearchParams: () => [new URLSearchParams("t=tok")], Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn() } }));

const PLAN = { business: "Ayurooms", day: "2026-12-09", headline: "Call Vinay", summary: "Why today.", approval: "pending", timezone: "UTC", app_url: "/app/w/w1/daily-plan",
  actions: [{ id: "a1", kind: "task", status: "awaiting_approval", lead_name: "Rishabh", purpose_label: "Hand off", reason: "A person should call." },
    { id: "a2", kind: "email", status: "awaiting_approval", agent_name: "Customer Care Agent", lead_name: "Diya", purpose_label: "Payment reminder", reason: "Payment pending.", subject: "Your payment", scheduled_for: "2026-12-09T10:00:00Z" }] };
let root, container;
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the plan day reads as a date", () => {
  expect(planDay("2026-12-09")).toBe("Wednesday, 9 December");
});

test("the emailed plan shows in SalesMars, untick leaves an action out, approve sends the skip list", async () => {
  api.get.mockResolvedValue({ data: PLAN });
  api.post.mockResolvedValue({ data: { approved: 1, removed: 1 } });
  await act(async () => root.render(<PlanApproval />));
  expect(api.get).toHaveBeenCalledWith("/ai-ops/plan/tok");
  expect(container.querySelector("main").className).toBe("sm pa");
  expect(container.querySelector(".sm-logo").textContent).toContain("SalesMars");
  expect(container.querySelector(".pa-eyebrow").textContent).toBe("Daily AI plan · Ayurooms · Wednesday, 9 December");
  expect([...container.querySelectorAll(".pa-card h2")].map((node) => node.textContent)).toEqual(["For you and your team · 1", "Customer Care Agent · 1"]);
  const approve = container.querySelector('.pa-btn[data-kind="primary"]');
  expect(approve.textContent).toBe("Approve 2 actions");
  await act(async () => container.querySelector('input[aria-label="Include Hand off for Rishabh"]').click());
  expect(approve.textContent).toBe("Approve 1 action");
  await act(async () => approve.click());
  expect(api.post).toHaveBeenCalledWith("/ai-ops/plan/tok/approve", { skip: ["a1"] });
  expect(container.querySelector('[role="status"]').textContent).toContain("Plan approved1 action will run at the planned times, 1 removed");
  expect(container.querySelector(".pa-bar")).toBeNull();
});

test("a link that cannot be opened says so", async () => {
  api.get.mockRejectedValue({ response: { data: { detail: "This link has expired." } } });
  await act(async () => root.render(<PlanApproval />));
  expect(container.querySelector('[role="alert"]').textContent).toBe("This plan cannot be openedThis link has expired.");
});
