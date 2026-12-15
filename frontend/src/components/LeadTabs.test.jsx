import React, { act } from "react";
import { createRoot } from "react-dom/client";
import LeadTabs, { LEAD_TABS, rememberedTab } from "./LeadTabs";
import api from "../lib/api";

jest.mock("react-router-dom", () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../lib/api", () => ({ __esModule: true, API: "", formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() } }));
jest.mock("../lib/pushNotifications", () => ({ currentDevice: () => Promise.resolve({ supported: true, configured: true, enabled: false }), enablePush: jest.fn() }));
jest.mock("./SalesTeam", () => ({ useSalesPeople: () => [{ id: "a1", name: "Sarah Mitchell", role: "sales_agent", active: true }] }));
jest.mock("./AuthenticatedDocumentLink", () => ({ href, children }) => <a href={href}>{children}</a>);
jest.mock("./LeadPlanCard", () => () => <div data-testid="lead-plan" />);
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));

const SETTINGS = { states: [{ key: "new", label: "New" }, { key: "won", label: "Won" }], tag_library: [{ label: "Hot", color: "rose" }],
  fields: [{ key: "full_name", label: "Full name", type: "text", required: true }, { key: "notes_long", label: "Requirement", type: "long_text" }, { key: "source", label: "Source", type: "text", editable: false }, { key: "old", label: "Old", type: "text", active: false }] };
const LEAD = { id: "l1", status: "new", created_at: "2026-12-01T09:00:00Z", is_test_lead: false, auto_qualification_enabled: false, tags: ["Hot"],
  field_values: { full_name: "Priya Sharma", phone: "+919820144518", source: "Meta ad" },
  utm: { utm_source: "meta", utm_medium: "cpc", utm_campaign: "launch", gclid: "g-1", referrer: "https://ref.example.test", first_touch: { utm_source: "google", fbclid: "f-1", landing_page: "https://site.example.test/a" } },
  utm_last_touch: { utm_source: "newsletter" }, form_id: "f1", form_name: "Enquiry form", phone_country_code: "+91", landing_page_url: "https://site.example.test/p",
  communication_summary: { latest_summary: "Wants a site visit on Friday.", total_call_count: 2, last_duration: 95, disconnection_reason: "customer hung up", qualification_category: "hot", last_recording_url: "https://files.example.test/r.mp3" },
  qualification_call: { status: "scheduled", scheduled_for: "2026-12-09T10:00:00Z", engine_result: { qualification_score: 71, lead_status: "qualified", lead_temperature: "warm", confidence_score: 88, next_action: "book_meeting", qualification_data: { budget: "5 lakh" }, score_breakdown: {} } },
  lead_notes: [{ id: "n1", body: "Asked about parking.", author: "Sarah", source: "manual", created_at: "2026-12-02T09:00:00Z" },
    { id: "n2", body: "Call finished.", source: "call_agent", call_provider: "plivo", call_direction: "outbound", status: "completed", duration: 95, author: "AI", created_at: "2026-12-03T09:00:00Z",
      answers: ["Budget is 5 lakh"], collected_information: { city: "Pune" }, pending_discussion: "Loan options", recommended_next_steps: ["Send brochure"], transcript: "Agent: Hello.", recording_url: "https://files.example.test/n2.mp3" }] };
const CUSTOMER = { ...LEAD, status: "won", customer_status: "customer", conversion_type: "payment_plan", customer_id: "c1", opportunity_kind: "upsell", repeat_request: "Second flat",
  payment_plan: { total_amount: "90000", total_paid: "30000", due_amount: "60000", stages: [{ id: "s1", name: "Advance", amount: "30000", paid_amount: "30000", status: "paid" }, { id: "s2", name: "On delivery", amount: "60000", status: "pending", source: "manual" }] },
  receipts: [{ id: "rc1", receipt_number: "REC-0001", stage_id: "s1", payment_stage: "Advance", transaction_id: "TXN-9", payment_date: "2026-12-01", payment_method: "UPI", amount: "30000" }],
  final_invoice: { id: "inv1", invoice_number: "INV-0001", generated_at: "2026-12-05", total_paid: "30000", receipts: [{ id: "rc1", receipt_number: "REC-0001", payment_stage: "Advance", amount: "30000" }] } };

let root, container, onLead, insight, onChanged;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const tabs = () => [...container.querySelectorAll('[role="tab"]')];
const openTab = async (name) => { await act(async () => tabs().find((node) => node.textContent === name).click()); await flush(); };
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const type = (node, value) => act(() => { Object.getOwnPropertyDescriptor(node.constructor.prototype, "value").set.call(node, value); node.dispatchEvent(new Event(node.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
const render = async (lead = LEAD) => { await act(async () => root.render(<div className="sm ld"><LeadTabs wsId="w1" base="/workspaces/w1/crm" lead={lead} settings={SETTINGS} onLead={onLead} onChanged={onChanged} /></div>)); await flush(); };

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.sessionStorage.clear();
  onLead = jest.fn(); onChanged = jest.fn();
  insight = { next_action: "Call before Friday.", signals: [{ code: "a", reason: "Opened the proposal twice." }, { code: "b", reason: "Budget confirmed." }, { code: "c", reason: "Decision-maker joined." }, { code: "d", reason: "Asked for a site visit." }],
    basis: "Based on 2 calls and 1 note.", request: "Second flat", customer: { name: "Priya Sharma", currency: "INR", ltv: 30000, deals: [{}, {}], open_opportunities: 1, outstanding: 60000 } };
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/insights") ? insight
    : url.endsWith("/reminders") ? { items: [{ id: "r1", status: "pending", title: "Call about the site visit", scheduled_time: "2026-12-10T10:00:00Z", lead_id: "l1", lead_name: "Priya Sharma", lead_available: true, objective: "Confirm the time" }], total: 1 }
    : url.endsWith("/qualification/profiles") ? { profiles: [] } : url.endsWith("/offerings") ? { items: [], currency: "INR" }
    : url.endsWith("/qualification-review") ? { has_qualification: true, source: { engine_result: LEAD.qualification_call.engine_result }, source_version: "v1", review: { status: "not_reviewed", note: "", incorrect_fields: [] } } : [] }));
  api.patch.mockResolvedValue({ data: LEAD }); api.post.mockResolvedValue({ data: { lead: LEAD } }); api.delete.mockResolvedValue({ data: LEAD });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the eight tabs show in the old order, open on Details, move with the arrow keys and are remembered", async () => {
  await render();
  expect(LEAD_TABS).toEqual(["AI Insights", "Details", "Qualification", "Follow-up", "Payments", "Receipts", "Invoice", "Notes"]);
  expect(tabs().map((node) => node.textContent)).toEqual(LEAD_TABS);
  expect(container.querySelector('[role="tablist"]')).not.toBeNull();
  expect(tabs().map((node) => node.getAttribute("aria-selected"))).toEqual(["false", "true", "false", "false", "false", "false", "false", "false"]);
  expect(tabs().map((node) => node.tabIndex)).toEqual([-1, 0, -1, -1, -1, -1, -1, -1]);
  const key = (name) => act(async () => container.querySelector('[role="tablist"]').dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })));
  await key("ArrowRight");
  expect(container.querySelector('[aria-selected="true"]').textContent).toBe("Qualification");
  expect(document.activeElement.textContent).toBe("Qualification");
  await key("ArrowLeft"); await key("ArrowLeft"); await key("ArrowLeft");
  expect(container.querySelector('[aria-selected="true"]').textContent).toBe("Notes");
  await key("Home");
  expect(container.querySelector('[aria-selected="true"]').textContent).toBe("AI Insights");
  await key("End");
  expect(rememberedTab()).toBe("Notes");
  expect(container.querySelector('[role="tabpanel"]').getAttribute("aria-labelledby")).toBe(container.querySelector('[aria-selected="true"]').id);
});

test("AI Insights holds the lead plan, the next action, every signal, the basis and the customer lifecycle", async () => {
  await render();
  await openTab("AI Insights");
  expect(container.querySelector('[data-testid="lead-plan"]')).not.toBeNull();
  const text = container.querySelector('[aria-label="AI Manager lead insights"]').textContent;
  ["Call before Friday.", "Opened the proposal twice.", "Budget confirmed.", "Decision-maker joined.", "Asked for a site visit.", "Based on 2 calls and 1 note.", "Customer lifecycle", "Collected LTV: INR 30,000",
    "2 linked deals · 1 open opportunities · Outstanding INR 60000", "Current request: Second flat"].forEach((part) => expect(text).toContain(part));
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/sales/leads/l1/insights");
  api.get.mockImplementation(() => Promise.reject(new Error("down")));
  act(() => root.unmount()); root = createRoot(container);
  await render();
  expect(container.textContent).toContain("Lead insights are unavailable. Your CRM actions remain available.");
});

test("Details holds every field with save on leaving it, stage, tags, attribution, ownership, AI contact, test lead and history", async () => {
  await render();
  const panel = container.querySelector('[role="tabpanel"]');
  expect(panel.textContent).toContain("Convert this lead to a customer");
  expect([...panel.querySelectorAll(".lt-ro")].map((node) => node.textContent)[0]).toBe("SourceMeta ad");
  expect(panel.querySelector('[aria-label="Old"]')).toBeNull();
  expect(panel.textContent).toContain("Captured on");
  const name = panel.querySelector('input[aria-label="Full name"]');
  await act(async () => name.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  expect(api.patch).not.toHaveBeenCalled();
  type(name, "Priya S");
  api.patch.mockRejectedValueOnce({ message: "Could not save" });
  await act(async () => name.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  await flush();
  expect(panel.querySelector('[role="alert"]').textContent).toContain("Could not save");
  await act(async () => button("Retry saving").click());
  await flush();
  expect(api.patch).toHaveBeenLastCalledWith("/workspaces/w1/crm/leads/l1", { field_values: { full_name: "Priya S", notes_long: "" } });
  expect(onLead).toHaveBeenCalledWith(LEAD);

  await type(panel.querySelector('select[aria-label="Stage"]'), "won");
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { status: "won" });
  expect(panel.querySelector(".lx-tag")).toBeNull(); // tags sit at the top of the lead (LeadLabels), not in Details
  const text = panel.textContent;
  ["Source attribution · Enquiry form", "meta / cpc", "Campaign: launch", "Country code +91", "https://site.example.test/p", "Referrer: https://ref.example.test", "This visit", "Google click ID", "First visit", "Facebook click ID", "Landing page", "Latest re-submission",
    "Meta Attribution", "Sales ownership", "AI contact", "This is separate from the stage", "Select to exclude this lead from performance reports, sales metrics and pipeline value. Saves automatically. Uncheck to include it again.", "History"].forEach((part) => expect(text).toContain(part));
  expect([...panel.querySelector('select[aria-label="AI contact setting"]').options].map((option) => option.textContent)).toEqual(["Normal", "Do not call", "Completed · no contact"]);
  await type(panel.querySelector('select[aria-label="AI contact setting"]'), "no_contact");
  type(panel.querySelector('input[aria-label="Reason"]'), "Project delivered");
  await act(async () => button("Save").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/contact-preference", { preference: "no_contact", reason: "Project delivered" });
  await act(async () => panel.querySelector('[aria-label="Test lead"] input').click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/test-lead", { is_test_lead: true });
  expect(panel.querySelector(".lx-history").textContent).toContain("Asked about parking.");
});

test("Qualification holds the skipped-call notice, score card, temperature, confidence, the call summary with Cancel Call and the review", async () => {
  await render();
  await openTab("Qualification");
  const text = container.querySelector('[role="tabpanel"]').textContent;
  ["Automatic AI call was skipped when this lead was added. You can still use Call with AI when needed.", "71/ 100 · Qualified", "Temperaturewarm", "Extraction confidence88%", "Scheduled for", "Wants a site visit on Friday.", "2 calls tracked",
    "Reason: customer hung up", "95s", "Open recording", "AI Qualification Review", "Is this assessment correct?", "Do not call — block future AI calls", "Profile for the next call"].forEach((part) => expect(text).toContain(part));
  expect(container.querySelector('[aria-label="Latest call summary"] .ld-pill').textContent).toBe("hot");
  await act(async () => button("Cancel Call").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/calls/qualification/cancel", {});
  expect(onLead).toHaveBeenCalledWith(LEAD);
  expect(button("Save Review")).toBeDefined();
});

test("Follow-up holds the calendar, notifications, the plan form, filters and each follow-up with its actions", async () => {
  await render();
  await openTab("Follow-up");
  const panel = container.querySelector('[role="tabpanel"]');
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/reminders", { params: { status: "all", offset: 0, limit: 50, lead_id: "l1" } });
  expect(panel.querySelector('[aria-label="Follow-up calendar"]').querySelectorAll(".lt-cal button").length).toBe(42);
  ["Lead follow-ups", "Follow-up notifications", "Enable notifications", "Plan a follow-up", "What needs to happen?", "What to discuss or share", "Call about the site visit", "Confirm the time", "What happened?", "1 follow-ups"].forEach((part) => expect(panel.textContent).toContain(part));
  ["Today", "Add follow-up", "Refresh", "Complete follow-up", "Edit / reschedule", "Cancel follow-up", "Previous", "Next"].forEach((name) => expect(button(name)).toBeDefined());
  expect([...panel.querySelector('select[aria-label="Follow-up view"]').options].map((option) => option.textContent)).toEqual(["By date", "Overdue", "All dates"]);
  expect([...panel.querySelector('select[aria-label="Follow-up status"]').options].map((option) => option.textContent)).toEqual(["Pending", "Completed", "Cancelled", "All statuses"]);
  await act(async () => button("Cancel follow-up").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/reminders/r1", { status: "cancelled" });

  act(() => root.unmount()); root = createRoot(container);
  await render({ ...LEAD, deleted_at: "2026-12-01T00:00:00Z" });
  expect(container.querySelector('[role="tabpanel"]').textContent).toBe("Restore this lead to plan follow-ups.");
});

test("Payments, Receipts and Invoice ask to convert first, then hold the plan, the receipt history and the final invoice", async () => {
  await render();
  await openTab("Payments");
  expect(container.querySelector('[role="tabpanel"]').textContent).toBe("Convert this lead to a customer in Details to manage payments.");
  await openTab("Receipts");
  expect(container.querySelector('[role="tabpanel"]').textContent).toBe("Convert this lead first to use payments and documents.");
  await openTab("Invoice");
  expect(container.querySelector('[role="tabpanel"]').textContent).toBe("Convert this lead first to use payments and documents.");

  act(() => root.unmount()); root = createRoot(container);
  await render(CUSTOMER);
  expect(rememberedTab()).toBe("Invoice");
  let panel = container.querySelector('[role="tabpanel"]');
  ["Final invoice", "Generate receipts and mark every payment stage paid to enable final invoice.", "INV-0001", "Receipts on the invoice", "REC-0001", "Download receipt"].forEach((part) => expect(panel.textContent).toContain(part));
  expect(button("Regenerate invoice").disabled).toBe(true);
  expect(panel.querySelector('a[href$="/leads/l1/final-invoice/pdf"]')).not.toBeNull();
  await openTab("Receipts");
  panel = container.querySelector('[role="tabpanel"]');
  expect(panel.textContent).toContain("Receipt history");
  expect(panel.textContent).toContain("REC-0001TXN-9 · Advance · 2026-12-01 · UPI");
  expect(panel.querySelector('a[href$="/receipts/rc1/html"]').textContent).toBe("Open");
  expect(panel.querySelector('a[href$="/receipts/rc1/pdf"]').textContent).toBe("PDF");
  await openTab("Payments");
  panel = container.querySelector('[role="tabpanel"]');
  ["Customer · Payment plan", "Total", "Collected", "Outstanding", "Advance", "On delivery", "Paid", "Pending", "Open receipt", "Download receipt"].forEach((part) => expect(panel.textContent).toContain(part));
  expect(button("Record a payment")).toBeDefined();
  expect(button("Edit plan")).toBeDefined();
  await openTab("Details");
  expect(container.textContent).toContain("View customer lifecycle & LTV");
  expect(container.textContent).toContain("Linked upsell opportunity · Second flat");
  expect(container.querySelector('[aria-label="Convert to customer"]')).toBeNull();
});

test("Notes holds every note with what the call collected, and adds and removes notes", async () => {
  window.confirm = jest.fn(() => true);
  await render();
  await openTab("Notes");
  const text = container.querySelector('[role="tabpanel"]').textContent;
  ["Asked about parking.", "AI call", "outbound", "completed", "95s", "Call finished.", "Answers: Budget is 5 lakh", "Collected: city: Pune", "Pending: Loan options", "Next: Send brochure", "Transcript", "Agent: Hello.", "Open recording", "Sarah"].forEach((part) => expect(text).toContain(part));
  type(container.querySelector('textarea[aria-label="Add an internal lead note"]'), "Send the floor plan");
  await act(async () => container.querySelector('button[aria-label="Send note"]').click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/notes", { body: "Send the floor plan" });
  const removes = container.querySelectorAll('button[aria-label="Remove note"]');
  await act(async () => removes[removes.length - 1].click()); // newest first: the manual note is last
  await flush();
  expect(api.delete).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/notes/n1");
});

test("Notes puts the add box above the list, newest first, and a call is one line", async () => {
  await render({ ...LEAD, lead_notes: [LEAD.lead_notes[0],
    { id: "c1", kind: "ai_call", label: "AI call", source: "call_agent", body: "AI call · no answer · 2nd try · next try Tue 9 Dec, 5:30 PM", author: "Qualification Engine", created_at: "2026-12-04T09:00:00Z" }] });
  await openTab("Notes");
  const panel = container.querySelector('[role="tabpanel"]');
  const box = panel.querySelector(".lt-note-add");
  const list = panel.querySelector(".lt-notes");
  expect(box.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const bodies = [...list.querySelectorAll(".lt-note-body")].map((node) => node.textContent);
  expect(bodies).toEqual(["No answer · 2nd try · next try Tue 9 Dec, 5:30 PM", "Asked about parking."]);
  await openTab("Details");
  const history = container.querySelector('[aria-label="History"]').textContent;
  expect(history).toContain("AI call");
  expect(history).toContain("No answer · 2nd try · next try Tue 9 Dec, 5:30 PM");
  expect(history).not.toContain("qualification");
});

test("the owner tabs never call a team-member endpoint", async () => {
  await render(CUSTOMER);
  for (const name of LEAD_TABS) await openTab(name);
  const urls = [...api.get.mock.calls, ...api.post.mock.calls, ...api.patch.mock.calls].map(([url]) => url);
  expect(urls.length).toBeGreaterThan(5);
  expect(urls.every((url) => !url.includes("/sales-portal"))).toBe(true);
});

test("a Lost lead can be given an optional reason, saved on the lead for the business brain to read", async () => {
  await render(LEAD);
  await openTab("Details");
  expect(container.querySelector(".lt-lost")).toBeNull();   // asked only for Lost leads
  api.patch.mockResolvedValue({ data: { ...LEAD, status: "lost", lost_reason: "Chose a competitor" } });
  await render({ ...LEAD, status: "lost" });
  const input = container.querySelector(".lt-lost input");
  expect(button("Save reason").disabled).toBe(true);
  await type(input, " Chose a competitor ");
  await act(async () => button("Save reason").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { lost_reason: "Chose a competitor" });
  expect(onLead).toHaveBeenCalledWith(expect.objectContaining({ lost_reason: "Chose a competitor" }));
});
