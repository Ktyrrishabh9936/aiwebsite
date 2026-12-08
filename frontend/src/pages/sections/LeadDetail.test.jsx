import React, { act } from "react";
import { createRoot } from "react-dom/client";
import LeadDetail, { historyRows, historyTitle } from "./LeadDetail";
import api from "../../lib/api";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useParams: () => ({ wsId: "w1", leadId: "l1" }), useNavigate: () => mockNavigate, useOutletContext: () => ({ ws: { id: "w1", currency: "INR" } }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../components/LeadSmsCompose", () => ({ open }) => (open ? <div data-testid="sms" /> : null));
jest.mock("../../components/LeadWhatsAppCompose", () => ({ open }) => (open ? <div data-testid="whatsapp" /> : null));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() } }));
jest.mock("../../lib/timezone", () => ({ ...jest.requireActual("../../lib/timezone"), inputToUtc: (value) => `${value}:00Z`, appDate: () => "2026-12-04" }));
jest.mock("../../lib/pushNotifications", () => ({ currentDevice: () => Promise.resolve({ supported: false }), enablePush: jest.fn() }));
jest.mock("../../components/SalesTeam", () => ({ useSalesPeople: () => [{ id: "a1", name: "Sarah Mitchell", role: "sales_agent", active: true }, { id: "p1", name: "Northstar Realty", role: "channel_partner", active: true }] }));
jest.mock("../../components/AuthenticatedDocumentLink", () => ({ href, children }) => <a href={href}>{children}</a>);
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));

const now = new Date().toISOString();
const LEAD = { id: "l1", status: "proposal", created_at: now, field_values: { full_name: "Priya Sharma", company: "Lumen Labs", phone: "+91 98201 44518", email: "priya@lumenlabs.io", source: "Meta ad" },
  qualification_score: 82, qualification_status: "qualified", sales_assignment: { sales_agent_id: "a1", sales_agent_name: "Sarah Mitchell", acquisition_channel: "marketing" }, tags: ["Hot"], call_attempt_count: 1,
  stage_history: [{ from: "meeting", to: "proposal", by: "Sarah", source: "manual", at: "2020-01-02T10:00:00Z" }],
  qualification_call: { transcript: "Agent: Hello Priya.", recording_url: "https://files.example.test/call.mp3", engine_result: { qualification_score: 82, lead_status: "qualified", call_outcome: "answered", next_action: "book_meeting",
    qualification_data: { budget: { min: 200000, max: 300000, currency: "INR" }, purchase_timeline: "6 weeks", decision_maker_status: "shared" }, score_breakdown: { budget_eligibility: 30, purchase_timeline: 20, decision_readiness: 0 } } },
  lead_notes: [{ id: "n1", body: "Co-founder joins the next call.", author: "Sarah", source: "manual", created_at: now }, { id: "n2", summary: "Answered · qualified (82/100)", call_key: "c1", created_at: now }] };
let root, container, today;
function serve(lead, settings = {}, insight = {}, snapshot = {}) {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/leads/l1") ? lead : url.endsWith("/settings") ? { states: [{ key: "meeting", label: "Meeting" }, { key: "proposal", label: "Proposal" }, { key: "won", label: "Won" }], ...settings }
    : url.endsWith("/insights") ? insight : url.endsWith("/follow-ups/snapshots") ? { l1: snapshot }
    : url.endsWith("/reminders") ? { items: [{ id: "r0", status: "done", title: "Call back", outcome: "Loved the demo", completed_at: "2020-01-03T10:00:00Z" }], total: 1 }
    : url.endsWith("/ai-ops/today") ? today : url.endsWith("/qualification/profiles") ? { profiles: [{ id: "p1", product_name: "Website care", is_default: true, retry: { max_attempts: 3 } }] }
    : url.endsWith("/offerings") ? { items: [{ module: "services", id: "o1", kind: "service", name: "Monthly care", price_minor: 500000 }], currency: "INR" } : [] }));
}
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const openTab = (name) => act(async () => [...container.querySelectorAll('[role="tab"]')].find((node) => node.textContent === name).click());
const type = (node, value) => act(() => { Object.getOwnPropertyDescriptor(node.constructor.prototype, "value").set.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true })); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.sessionStorage.clear();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); today = { actions: [] };
  serve(LEAD, {}, { next_action: "Lead with the 6-week launch plan.", signals: [] }, { last_response: "Wants the proposal by Wednesday.", last_response_at: now, next_action: { id: "r1", title: "Send the proposal", due_at: now, note: "" } });
  api.put.mockResolvedValue({ data: LEAD });
  api.patch.mockResolvedValue({ data: { ...LEAD, status: "won" } });
  api.post.mockResolvedValue({ data: { ...LEAD, lead_notes: [...LEAD.lead_notes, { id: "n3", body: "Bring 2 case studies.", author: "You", source: "manual", created_at: now }] } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the lead page shows the next action and the eight tabs with qualification, insight, history and details", async () => {
  await act(async () => root.render(<LeadDetail />));
  await flush();
  expect(container.querySelector("h1").textContent).toBe("Priya Sharma");
  expect(container.querySelector(".ld-head p").textContent).toBe("Lumen Labs · Proposal");
  const text = container.textContent;
  expect(text).toContain("Wants the proposal by Wednesday.");
  expect(text).toContain("Send the proposal");
  expect([...container.querySelectorAll('[role="tab"]')].map((node) => node.textContent)).toEqual(["AI Insights", "Details", "Qualification", "Follow-up", "Payments", "Receipts", "Invoice", "Notes"]);
  expect(container.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe("Details");
  expect([...container.querySelectorAll(".lx-history li")].map((row) => [row.dataset.tone, row.querySelector("p").firstChild.textContent, row.querySelector("p + p").textContent])).toEqual([
    [undefined, "Note", "Co-founder joins the next call."], ["call", "AI call · qualification", "Answered · qualified (82/100)"], ["done", "Follow-up completed", "“Loved the demo”"], ["stage", "Stage changed", "Meeting → Proposal · Sarah"]]);
  expect(container.querySelector('select[aria-label="Sales agent"]').value).toBe("a1");
  expect(text).toContain("Captured on");
  expect(container.querySelector(".lx-tag").textContent).toBe("Hot×");
  expect(text).toContain("Convert this lead to a customer");
  await openTab("Qualification");
  expect(container.querySelector(".lx-score").textContent).toBe("82/ 100 · Qualified");
  expect(container.textContent).toContain("Next action: book meeting");
  expect(container.textContent).toContain("Call outcome: answered · 1 of 3 attempts used");
  expect(container.textContent).toContain("Extraction confidence");
  expect([...container.querySelectorAll(".lx-facts tr")].map((row) => [...row.children].map((cell) => cell.textContent).join("|"))).toEqual(["Budget|INR 2,00,000 – 3,00,000|+30", "Timeline|6 weeks|+20", "Decision-maker|Shared|0"]);
  await act(async () => button("Transcript").click());
  expect(container.querySelector(".lx-transcript").textContent).toBe("Agent: Hello Priya.");
  await act(async () => button("Play recording").click());
  expect(container.querySelector("audio").getAttribute("src")).toBe("https://files.example.test/call.mp3");
  expect(container.querySelector(".lx-legacy")).toBeNull();
  expect(text).toContain("Lead with the 6-week launch plan.");
  await openTab("AI Insights");
  expect(container.querySelector('[aria-label="AI Manager lead insights"]').textContent).toContain("Lead with the 6-week launch plan.");
  expect(container.querySelector('a[href="tel:+919820144518"]')).not.toBeNull();
  expect(historyTitle({ source: "ai_manager" })).toBe("AI Manager insight");
  expect(historyRows({ stage_history: [{ from: "new", to: "won", source: "bulk", at: "2026-01-01" }] })[0].text).toBe("new → won · bulk change");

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

  await openTab("Notes");
  expect(container.textContent).toContain("Co-founder joins the next call.");
  type(container.querySelector('textarea[aria-label="Add an internal lead note"]'), "Bring 2 case studies.");
  await act(async () => container.querySelector('button[aria-label="Send note"]').click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/notes", { body: "Bring 2 case studies." });
  expect(container.textContent).toContain("Bring 2 case studies.");
  await openTab("Details");

  const select = container.querySelector('select[aria-label="Stage"]');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "won"); select.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { status: "won" });
});

const CUSTOMER = { ...LEAD, status: "won", customer_status: "customer", conversion_type: "single_payment", payment_summary: { total_amount: "50000", total_paid: "20000", due_amount: "30000" },
  receipts: [{ id: "rc1", receipt_number: "REC-0001", payment_stage: "Single Payment", payment_date: "2026-12-01", payment_method: "UPI", amount: "20000" }] };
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
  await openTab("Payments");
  expect(container.textContent).toContain("Customer · Payment plan");
  expect(button("Set the total")).toBeDefined();
});

test("a payment is recorded, receipts are listed and the final invoice waits until nothing is due", async () => {
  serve(CUSTOMER);
  api.post.mockResolvedValue({ data: { ...CUSTOMER, payment_summary: { total_amount: "50000", total_paid: "50000", due_amount: "0" }, receipts: [...CUSTOMER.receipts, { id: "rc2", receipt_number: "REC-0002", payment_stage: "Single Payment", amount: "30000" }] } });
  await act(async () => root.render(<LeadDetail />));
  await flush();
  await openTab("Receipts");
  expect(container.textContent).toContain("REC-0001No transaction ID · Single Payment · 2026-12-01 · UPI");
  expect(container.querySelector('a[href$="/workspaces/w1/crm/leads/l1/receipts/rc1/pdf"]')).not.toBeNull();
  await openTab("Invoice");
  expect(container.textContent).toContain("Generate receipts and mark every payment stage paid to enable final invoice.");
  expect(button("Generate final invoice").disabled).toBe(true);
  await openTab("Payments");
  expect(container.textContent).toContain("Customer · Single payment");
  await act(async () => button("Record a payment").click());
  const amount = container.querySelector(".lx-pay input");
  expect(amount.value).toBe("30000");
  type(amount, "40000");
  expect(button("Save and generate receipt").disabled).toBe(true);
  type(amount, "30000");
  await submit(".lx-pay");
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/receipts", { amount: "30000", payment_date: "2026-12-04", payment_method: "Bank Transfer", transaction_id: "", description: "", status: "Paid", payment_stage: "Single Payment", total_amount: "50000" });
  await openTab("Receipts");
  expect(container.textContent).toContain("REC-0002");
  await openTab("Invoice");
  expect(container.textContent).toContain("All payment stages are paid. Final invoice can be generated.");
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
  await openTab("Payments");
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

test("details save on leaving a field, read-only fields stay read-only and an AI call needs a confirmation", async () => {
  serve(LEAD, { fields: [{ key: "full_name", label: "Full name", type: "text" }, { key: "email", label: "Email", type: "email" }, { key: "source", label: "Source", type: "text", editable: false }] });
  await act(async () => root.render(<LeadDetail />));
  await flush();
  const email = container.querySelector('input[aria-label="Email"]');
  expect(container.querySelector('input[aria-label="Source"]')).toBeNull();
  expect([...container.querySelectorAll(".lt-ro")].map((node) => node.textContent)).toEqual(["SourceMeta ad", expect.stringContaining("Captured on")]);
  type(email, "priya@lumen.io");
  await act(async () => email.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  await flush();
  expect(container.textContent).toContain("Core details save automatically when you leave a field.");
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { field_values: { full_name: "Priya Sharma", email: "priya@lumen.io" } });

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

const change = (node, value) => act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(node, value); node.dispatchEvent(new Event("change", { bubbles: true })); });

test("junk, do-not-call, ownership, sharing, tags and the opportunity are saved from the page", async () => {
  window.confirm = jest.fn(() => true);
  api.patch.mockResolvedValue({ data: { ...LEAD, status: "lost", qualification_call: { ...LEAD.qualification_call, qualification_category: "junk" } } });
  await act(async () => root.render(<LeadDetail />));
  await flush();
  await openTab("Qualification");
  await act(async () => container.querySelector(".lx-check input").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/contact-preference", { preference: "do_not_call", reason: "" });
  await openTab("Details");

  await change(container.querySelector('select[aria-label="Channel partner"]'), "p1");
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/crm/sales-team/leads/l1", { sales_agent_id: "a1", sales_agent_name: "Sarah Mitchell", acquisition_channel: "marketing", channel_partner_id: "p1" });
  api.post.mockResolvedValue({ data: { share_path: "/sales/l1", lead: { ...LEAD, lead_share: { agent_id: "a1", agent_name: "Sarah Mitchell" } } } });
  await act(async () => button("Share lead").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/sales-team/leads/l1/share", { sales_agent_id: "a1" });
  expect(container.querySelector('input[aria-label="Lead link"]').value).toContain("/sales/l1");

  await act(async () => button("+ Tag").click());
  api.patch.mockResolvedValue({ data: { ...LEAD, tags: [] } });
  await act(async () => container.querySelector('button[aria-label="Remove tag Hot"]').click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/labels", { tags: [] });

  await change(container.querySelector('select[aria-label="Opportunity"]'), "services:o1");
  api.patch.mockResolvedValue({ data: LEAD });
  await act(async () => button("Link opportunity").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/opportunity", { module: "services", item_id: "o1", quantity: 1, amount: "5000" });

  api.patch.mockResolvedValue({ data: { ...LEAD, status: "lost", qualification_call: { qualification_category: "junk" } } });
  await act(async () => button("More ▾").click());
  await act(async () => button("Mark as junk").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/junk", { is_junk: true, reason: "" });
  expect(container.querySelector(".ld-head p").textContent).toContain("Junk");
  await act(async () => button("More ▾").click());
  expect(button("Not junk")).toBeDefined();
  expect(button("Call with AI")).toBeUndefined();
});

test("the phone summary shows the next step that needs a yes, the call facts and the insight", async () => {
  today = { actions: [{ id: "act1", lead_id: "l1", kind: "email", status: "awaiting_approval", purpose_label: "Send the proposal email", agent_name: "Ping" }] };
  api.post.mockResolvedValue({ data: {} });
  await act(async () => root.render(<LeadDetail />));
  await flush();
  const phone = container.querySelector(".lx-phone");
  expect(phone.querySelector("h2").textContent).toBe("Priya Sharma");
  expect(phone.querySelector(".lx-phone-sub").textContent).toBe("Lumen Labs · Proposal");
  expect([...phone.querySelectorAll(".lx-phone-actions .ld-btn")].map((node) => node.textContent)).toEqual(["Call", "WhatsApp", "Email"]);
  expect(phone.textContent).toContain("NEXT STEP · NEEDS YOUSend the proposal email");
  expect(phone.textContent).toContain("FROM THE AI CALLBudget INR 2,00,000 – 3,00,000 · Timeline 6 weeks · Decision-maker Shared");
  expect(phone.textContent).toContain("AI INSIGHTLead with the 6-week launch plan.");
  await act(async () => [...phone.querySelectorAll("button")].find((node) => node.textContent === "Approve and send").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/act1/approve", {});
  expect(phone.textContent).not.toContain("Approve and send");
});
