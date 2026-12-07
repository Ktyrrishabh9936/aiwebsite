import React, { act } from "react";
import { createRoot } from "react-dom/client";
import LeadDetail, { historyTitle } from "./LeadDetail";
import api from "../../lib/api";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useParams: () => ({ wsId: "w1", leadId: "l1" }), useNavigate: () => mockNavigate, useOutletContext: () => ({ ws: { id: "w1", currency: "INR" } }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../components/LeadQualificationPanel", () => () => <div data-testid="qualification" />);
jest.mock("../../components/LeadLabels", () => () => <div data-testid="labels" />);
jest.mock("../../components/ShareLead", () => () => <div data-testid="share" />);
jest.mock("../../components/OpportunitySelector", () => () => <div data-testid="opportunity" />);
jest.mock("../../components/LeadSmsCompose", () => ({ open }) => (open ? <div data-testid="sms" /> : null));
jest.mock("../../components/LeadWhatsAppCompose", () => ({ open }) => (open ? <div data-testid="whatsapp" /> : null));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("../../lib/timezone", () => ({ inputToUtc: (value) => `${value}:00Z`, appDate: () => "2026-12-04" }));
jest.mock("../../components/LeadContactSetting", () => () => <div data-testid="contact-rules" />);
jest.mock("../../components/LeadAttribution", () => () => null);
jest.mock("../../components/SalesTeam", () => ({ SalesAssignment: () => <div data-testid="assignment" /> }));
jest.mock("../../components/AuthenticatedDocumentLink", () => ({ href, children }) => <a href={href}>{children}</a>);
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));

const now = new Date().toISOString();
const LEAD = { id: "l1", status: "proposal", created_at: now, field_values: { full_name: "Priya Sharma", company: "Lumen Labs", phone: "+91 98201 44518", email: "priya@lumenlabs.io", source: "Meta ad" },
  qualification_score: 82, qualification_status: "qualified", sales_assignment: { sales_agent_name: "Sarah Mitchell" },
  lead_notes: [{ id: "n1", body: "Co-founder joins the next call.", author: "Sarah", source: "manual", created_at: now }, { id: "n2", summary: "Answered · qualified (82/100)", call_key: "c1", created_at: now }] };
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const type = (node, value) => act(() => { Object.getOwnPropertyDescriptor(node.constructor.prototype, "value").set.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true })); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/leads/l1") ? LEAD : url.endsWith("/settings") ? { states: [{ key: "proposal", label: "Proposal" }, { key: "won", label: "Won" }] }
    : url.endsWith("/insights") ? { next_action: "Lead with the 6-week launch plan.", signals: [] }
    : { l1: { last_response: "Wants the proposal by Wednesday.", last_response_at: now, next_action: { id: "r1", title: "Send the proposal", due_at: now, note: "" } } } }));
  api.patch.mockResolvedValue({ data: { ...LEAD, status: "won" } });
  api.post.mockResolvedValue({ data: { ...LEAD, lead_notes: [...LEAD.lead_notes, { id: "n3", body: "Bring 2 case studies.", author: "You", source: "manual", created_at: now }] } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the lead page shows the next action, qualification, insight, history, details and payments", async () => {
  await act(async () => root.render(<LeadDetail />));
  await flush();
  expect(container.querySelector("h1").textContent).toBe("Priya Sharma");
  expect(container.querySelector(".ld-head p").textContent).toBe("Lumen Labs · Proposal");
  const text = container.textContent;
  expect(text).toContain("Wants the proposal by Wednesday.");
  expect(text).toContain("Send the proposal");
  expect(text).toContain("82 / 100 · qualified");
  expect(text).toContain("Lead with the 6-week launch plan.");
  expect([...container.querySelectorAll(".lx-history li p:first-child")].map((row) => row.textContent.replace(/Today.*/, ""))).toEqual(["Note", "AI call"]);
  expect(text).toContain("Sales agentSarah Mitchell");
  expect(text).toContain("Convert this lead to a customer");
  expect(container.querySelector('a[href="tel:+919820144518"]')).not.toBeNull();
  expect(historyTitle({ source: "ai_manager" })).toBe("AI Manager");

  await act(async () => button("WhatsApp").click());
  expect(container.querySelector('[data-testid="whatsapp"]')).not.toBeNull();
});

test("an outcome, a note and a stage change are saved from the page", async () => {
  await act(async () => root.render(<LeadDetail />));
  await flush();
  await act(async () => button("Record the outcome").click());
  type(container.querySelector(".lx-inline input"), "Sent it");
  await act(async () => container.querySelector(".lx-inline").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/reminders/r1", { status: "done", outcome: "Sent it" });

  type(container.querySelector("textarea"), "Bring 2 case studies.");
  await act(async () => container.querySelector("textarea").form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/notes", { body: "Bring 2 case studies." });
  expect(container.textContent).toContain("— Bring 2 case studies.");

  const select = container.querySelector("select");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "won"); select.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { status: "won" });
});

const CUSTOMER = { ...LEAD, status: "won", customer_status: "customer", conversion_type: "single_payment", payment_summary: { total_amount: "50000", total_paid: "20000", due_amount: "30000" },
  receipts: [{ id: "rc1", receipt_number: "REC-0001", payment_stage: "Single Payment", payment_date: "2026-12-01", payment_method: "UPI", amount: "20000" }] };
const serve = (lead, settings = {}) => api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/leads/l1") ? lead : url.endsWith("/settings") ? { states: [{ key: "proposal", label: "Proposal" }, { key: "won", label: "Won" }], ...settings }
  : url.endsWith("/insights") ? {} : { l1: {} } }));
const submit = (selector) => act(async () => container.querySelector(selector).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

test("a lead is converted to a customer from the page after confirming", async () => {
  window.confirm = jest.fn(() => true);
  api.post.mockResolvedValue({ data: { ...CUSTOMER, conversion_type: "payment_plan", payment_plan: { stages: [] }, payment_summary: undefined, receipts: [] } });
  await act(async () => root.render(<LeadDetail />));
  await flush();
  await act(async () => container.querySelector('input[value="payment_plan"]').click());
  await act(async () => button("Convert lead").click());
  await flush();
  expect(window.confirm).toHaveBeenCalled();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/convert", { conversion_type: "payment_plan", payment_plan: {} });
  expect(container.textContent).toContain("Customer · Payment plan");
  expect(button("Set the total")).toBeDefined();
});

test("a payment is recorded, receipts are listed and the final invoice waits until nothing is due", async () => {
  serve(CUSTOMER);
  api.post.mockResolvedValue({ data: { ...CUSTOMER, payment_summary: { total_amount: "50000", total_paid: "50000", due_amount: "0" }, receipts: [...CUSTOMER.receipts, { id: "rc2", receipt_number: "REC-0002", payment_stage: "Single Payment", amount: "30000" }] } });
  await act(async () => root.render(<LeadDetail />));
  await flush();
  expect(container.textContent).toContain("Customer · Single payment");
  expect(container.textContent).toContain("REC-0001Single Payment · 2026-12-01 · UPI");
  expect(container.querySelector('a[href$="/workspaces/w1/crm/leads/l1/receipts/rc1/pdf"]')).not.toBeNull();
  expect(button("Generate final invoice").disabled).toBe(true);
  await act(async () => button("Record a payment").click());
  const amount = container.querySelector(".lx-pay input");
  expect(amount.value).toBe("30000");
  type(amount, "40000");
  expect(button("Save and generate receipt").disabled).toBe(true);
  type(amount, "30000");
  await submit(".lx-pay");
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/receipts", { amount: "30000", payment_date: "2026-12-04", payment_method: "Bank Transfer", transaction_id: "", description: "", status: "Paid", payment_stage: "Single Payment", total_amount: "50000" });
  expect(container.textContent).toContain("REC-0002");
  expect(button("Generate final invoice").disabled).toBe(false);
  api.post.mockResolvedValue({ data: { id: "inv" } });
  await act(async () => button("Generate final invoice").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/final-invoice", {});
});

test("a payment plan is paid stage by stage against the current stage", async () => {
  const planned = { ...CUSTOMER, conversion_type: "payment_plan", payment_summary: undefined, receipts: [], payment_plan: { total_amount: "90000", total_paid: "0", due_amount: "90000",
    stages: [{ id: "s1", name: "Advance", amount: "30000", paid_amount: "", status: "pending", source: "system" }, { id: "s2", name: "On delivery", amount: "60000", status: "pending", source: "manual" }] } };
  serve(planned);
  api.post.mockResolvedValue({ data: planned });
  await act(async () => root.render(<LeadDetail />));
  await flush();
  expect([...container.querySelectorAll(".lx-stages li")].map((row) => row.querySelector("span").textContent)).toEqual(["Advance", "On delivery"]);
  await act(async () => button("Record a payment").click());
  expect(container.querySelector(".lx-pay").textContent).toContain("For Advance");
  await submit(".lx-pay");
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/receipts", expect.objectContaining({ amount: "30000", stage_id: "s1", payment_stage: "Advance" }));
  await act(async () => button("Edit plan").click());
  type(container.querySelector(".lx-pay input"), "100000");
  api.patch.mockResolvedValue({ data: planned });
  await submit(".lx-pay");
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/payment-plan", expect.objectContaining({ total_amount: "100000", stages: [expect.objectContaining({ id: "s1", name: "Advance" }), expect.objectContaining({ id: "s2" })] }));
});

test("details are edited, the owner panel opens and an AI call needs a confirmation", async () => {
  serve(LEAD, { fields: [{ key: "full_name", label: "Full name", type: "text" }, { key: "email", label: "Email", type: "email" }, { key: "source", label: "Source", type: "text", editable: false }] });
  await act(async () => root.render(<LeadDetail />));
  await flush();
  await act(async () => button("Edit details").click());
  const inputs = container.querySelectorAll(".lx-edit input");
  expect(inputs.length).toBe(2);
  type(inputs[1], "priya@lumen.io");
  await submit(".lx-edit");
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { field_values: { full_name: "Priya Sharma", email: "priya@lumen.io" } });

  expect(container.querySelector('[data-testid="assignment"]')).toBeNull();
  await act(async () => button("Change owner").click());
  expect(container.querySelector('[data-testid="assignment"]')).not.toBeNull();
  expect(container.querySelector('a[href*="/crm"]')).toBeNull();

  window.confirm = jest.fn(() => false);
  await act(async () => button("More ▾").click());
  await act(async () => button("Call with AI").click());
  expect(window.confirm).toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
  window.confirm = jest.fn(() => true);
  api.post.mockResolvedValue({ data: { status: "started", agent_display_name: "Rova" } });
  await act(async () => button("More ▾").click());
  await act(async () => button("Call with AI").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/calls/outbound", {});
});
