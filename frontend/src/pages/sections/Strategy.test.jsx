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
const type = (field, value) => act(async () => { Object.getOwnPropertyDescriptor((field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement).prototype, "value").set.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });

test("asks one question and shows the polished answer without saving an incomplete profile", async () => {
  api.get.mockResolvedValue({ data: { ...ready, ready: false, answered: 1, draft: { organisation: "Studio" }, question: { field: "offerings", text: "What do you sell?", optional: false } } });
  api.post.mockResolvedValue({ data: { ...ready, ready: false, answered: 2, draft: { organisation: "Studio", offerings: "Website design for local businesses" },
    messages: [{ role: "user", content: "we build websites" }, { role: "assistant", content: "Website design for local businesses" }], question: { field: "ideal_customer", text: "Who buys?", optional: false } } });
  await act(async () => root.render(<Strategy />));
  expect(container.querySelector("h1").textContent).toBe("Sales strategy");
  expect(container.querySelector('a[href="/app/w/workspace/brain"]').textContent).toBe("← Business brain");
  expect(container.textContent).toContain("What do you sell?");
  expect(container.textContent).toContain("0 of 6");
  expect(container.textContent).toContain("offeringsWaiting for your answer");
  expect([...container.querySelectorAll(".bn-brief")[0].querySelectorAll("li p:first-child span")].map((node) => node.textContent)).toEqual(["Revenue goal", "Team capacity", "Average project", "Focus segment", "Channels", "Constraints"]);
  expect(button("I’m not sure yet — skip")).toBeTruthy();   // always offered, also for a question the plan needs
  await type(container.querySelector("#sales-answer"), "we build websites");
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/conversation", { answer: "we build websites", field: "offerings", revision: 4 });
  expect(container.textContent).toContain("Who buys?");
  expect(container.textContent).toContain("✓ offeringsReviseWebsite design for local businesses");
  expect(api.put).not.toHaveBeenCalled();
});

test("quick replies answer in one click, and skipping a question sends no invented answer", async () => {
  const asking = { ...ready, ready: false, draft: { organisation: "Studio" }, facts: { average_deal: 240000 },
    question: { field: "ideal_customer", text: "Who do you want to win more of?", optional: false, suggestions: ["Funded startups", "Clinics and health brands", "Both equally"] } };
  api.get.mockResolvedValue({ data: asking }); api.post.mockResolvedValue({ data: asking });
  await act(async () => root.render(<Strategy />));
  expect([...container.querySelectorAll('[aria-label="Quick replies"] button')].map((node) => node.textContent)).toEqual(["Funded startups", "Clinics and health brands", "Both equally"]);
  expect(container.textContent).toContain("✓ Average project₹2.4L (from your won deals)");
  await act(async () => button("Both equally").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/conversation", { answer: "Both equally", field: "ideal_customer", revision: 4 });
  await act(async () => button("I’m not sure yet — skip").click());
  expect(api.post).toHaveBeenLastCalledWith("/workspaces/workspace/sales/conversation", { answer: "", field: "ideal_customer", revision: 4, skip: true });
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
    sales_strategy: { generated_at: "2026-06-01T05:00:00+00:00" }, roadmap: [{ month_number: 1, theme: "Fill the pipeline", goal: "20 qualified leads", kpis: ["Leads", "Win rate"], initiatives: ["Answer in 5 minutes"] }] };
  await act(async () => root.render(<Strategy />));
  expect(container.querySelector("#bn-strat").textContent).toBe("Win more agencies by answering first.");
  const plan = container.querySelector(".bn-plan").textContent;
  expect(plan).toContain("draft from 1 June");
  expect(plan).toContain("Follow up every proposal within a day.");
  expect(plan).toContain("Revenue₹2L/month");
  expect(plan).toContain("Sales budget₹50,000/month");
  expect(plan).toContain("MONTH 1Fill the pipeline20 qualified leadsAnswer in 5 minutesLeads · Win rate");
  await act(async () => container.querySelector('[aria-label="Revise team capacity"]').click());
  expect(container.textContent).toContain("Who handles sales, and how many conversations can they manage daily?");
  expect(button("Cancel revision")).toBeTruthy();
});

test("a plan with targets shows the three tiles and named months, and scheduling it reports what was added", async () => {
  mockWorkspace = { ...mockWorkspace, strategy_summary: "Grow from 7L to 12L. Focus on funded startups.", sales_profile: { ...profile, monthly_revenue_target: 1200000 },
    sales_strategy: { generated_at: new Date().toISOString(), current_monthly_revenue: 700000, target_monthly_revenue: 1200000, pipeline_needed: "~20 qualified leads/month", conversion_target: "Proposal → won: 35%",
      months: [{ month_number: 1, name: "December", target_revenue: 850000, theme: "Fill the pipeline", goal: "20 qualified leads", kpis: [], initiatives: [] }] } };
  api.post.mockResolvedValue({ data: { ok: true, created: 3, months: 1 } });
  await act(async () => root.render(<Strategy />));
  const plan = container.querySelector(".bn-plan");
  expect(plan.textContent).toContain("draft from this month");
  expect([...plan.querySelectorAll(".bn-tile")].map((node) => node.textContent)).toEqual(["Revenue₹7L → ₹12L/month", "Pipeline needed~20 qualified leads/month", "Conversion targetProposal → won: 35%"]);
  expect(plan.querySelector(".bn-months li").textContent).toBe("DECEMBERTarget ₹8.5LFill the pipeline20 qualified leads");
  expect(plan.textContent).toContain("“Schedule the plan” turns each month into tasks and follow-ups in Today’s plan. Nothing reaches leads until you approve it.");
  await act(async () => button("Schedule the plan").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/workspace/sales/strategy/schedule");
  expect(mockRefresh).toHaveBeenCalled();
});

test("the owner can write their own strategy with any sections, and a target said in words is shown as said", async () => {
  api.get.mockResolvedValue({ data: { ...ready, draft: { ...profile, monthly_revenue_target: null, revenue_target_note: "Double last year's sales", business_stage: "Franchise of a parent brand" } } });
  await act(async () => root.render(<Strategy />));
  expect(container.textContent).toContain("Double last year's sales");
  expect(container.textContent).toContain("Franchise of a parent brand");
  expect(container.querySelector("[aria-label='Give the AI more context']").textContent).toContain("Upload a document");
  await act(async () => button("Write my own strategy").click());
  const dialog = document.querySelector("[role='dialog']");
  await act(async () => [...dialog.querySelectorAll("button")].find((b) => b.textContent === "+ Add a section").click());
  const [summary, details] = dialog.querySelectorAll("textarea");
  const title = dialog.querySelector("input[type='text']");
  await type(summary, "Grow through referrals");
  await type(title, "Pricing rules");
  await type(details, "Never discount more than 10%");
  await act(async () => dialog.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(api.put).toHaveBeenCalledWith("/workspaces/workspace/sales/strategy", { strategy_summary: "Grow through referrals", sections: [{ title: "Pricing rules", body: "Never discount more than 10%" }] });
});
