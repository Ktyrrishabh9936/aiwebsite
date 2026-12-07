import { act } from "react";
import { createRoot } from "react-dom/client";
import Strategy from "./Strategy";
import api from "../../lib/api";

const profile = { organisation: "Studio", offerings: "Consulting", ideal_customer: "Agencies", team_capacity: "Two salespeople", monthly_revenue_target: 200000, business_stage: "existing" };
let mockWorkspace;
const mockRefresh = jest.fn();
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: mockWorkspace, refresh: mockRefresh }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("sonner", () => ({ toast: { success: jest.fn() } }));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (v) => v, default: { get: jest.fn(), put: jest.fn(), post: jest.fn() } }));
let root, container;
const ready = { draft: profile, messages: [], revision: 4, ready: true, question: null, answered: 11, total: 11 };
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockWorkspace = { id: "workspace", name: "Studio", brain_status: "ready", currency: "INR" };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockResolvedValue({ data: ready }); api.put.mockResolvedValue({ data: {} }); api.post.mockResolvedValue({ data: {} });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });
const button = (text) => [...container.querySelectorAll("button")].find((b) => b.textContent === text);
const type = (field, value) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });

test("asks one question and shows the polished answer without saving an incomplete profile", async () => {
  api.get.mockResolvedValue({ data: { ...ready, ready: false, answered: 1, draft: { organisation: "Studio" }, question: { field: "offerings", text: "What do you sell?", optional: false } } });
  api.post.mockResolvedValue({ data: { ...ready, ready: false, answered: 2, draft: { organisation: "Studio", offerings: "Website design for local businesses" },
    messages: [{ role: "user", content: "we build websites" }, { role: "assistant", content: "Website design for local businesses" }], question: { field: "ideal_customer", text: "Who buys?", optional: false } } });
  await act(async () => root.render(<Strategy />));
  expect(container.querySelector("h1").textContent).toBe("Sales strategy");
  expect(container.querySelector('a[href="/app/w/workspace/brain"]').textContent).toBe("← Business brain");
  expect(container.textContent).toContain("What do you sell?");
  expect(container.textContent).toContain("1 of 11");
  expect(container.textContent).toContain("offeringsWaiting for your answer");
  await type(container.querySelector("#sales-answer"), "we build websites");
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/conversation", { answer: "we build websites", field: "offerings", revision: 4 });
  expect(container.textContent).toContain("Who buys?");
  expect(container.textContent).toContain("✓ offeringsReviseWebsite design for local businesses");
  expect(api.put).not.toHaveBeenCalled();
});

test("completes the reviewed context before preparing strategy", async () => {
  await act(async () => root.render(<Strategy />));
  await act(async () => button("Complete sales strategy").click());
  expect(api.put).toHaveBeenCalledWith("/workspaces/workspace/sales/profile", expect.objectContaining(profile));
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/strategy");
  expect(mockRefresh).toHaveBeenCalledTimes(2);
});

test("saves context without generating a strategy before Brain training", async () => {
  mockWorkspace.brain_status = "building";
  await act(async () => root.render(<Strategy />));
  await act(async () => button("Save sales context").click());
  expect(api.put).toHaveBeenCalled(); expect(api.post).not.toHaveBeenCalled();
});

test("failed answers remain in the composer and show the clarification", async () => {
  api.get.mockResolvedValue({ data: { ...ready, ready: false, question: { field: "monthly_revenue_target", text: "Revenue target?", optional: false } } });
  api.post.mockRejectedValue({ response: { data: { detail: "What target amount do you mean?" } } });
  await act(async () => root.render(<Strategy />));
  const field = container.querySelector("#sales-answer");
  await type(field, "a lot");
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(field.value).toBe("a lot"); expect(container.querySelector('[role="alert"]').textContent).toContain("What target amount");
});

test("shows the saved strategy with its headline, targets and month plan, and revising reopens a question", async () => {
  mockWorkspace = { ...mockWorkspace, strategy_summary: "Win more agencies by answering first. Follow up every proposal within a day.", sales_profile: { ...profile, monthly_sales_budget: 50000 },
    sales_strategy: { generated_at: "2026-12-01T05:00:00+00:00" }, roadmap: [{ month_number: 1, theme: "Fill the pipeline", goal: "20 qualified leads", kpis: ["Leads", "Win rate"], initiatives: ["Answer in 5 minutes"] }] };
  await act(async () => root.render(<Strategy />));
  expect(container.querySelector("#bn-strat").textContent).toBe("Win more agencies by answering first.");
  const plan = container.querySelector(".bn-plan").textContent;
  expect(plan).toContain("prepared 1 December");
  expect(plan).toContain("Follow up every proposal within a day.");
  expect(plan).toContain("Revenue target₹2,00,000/month");
  expect(plan).toContain("Sales budget₹50,000/month");
  expect(plan).toContain("MONTH 1Fill the pipeline20 qualified leadsAnswer in 5 minutesLeads · Win rate");
  await act(async () => container.querySelector('[aria-label="Revise team capacity"]').click());
  expect(container.textContent).toContain("Who handles sales, and how many conversations can they manage daily?");
  expect(button("Cancel revision")).toBeTruthy();
});
