import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Leads, { pageList, contactTimes, dayLabel, filterParams, leadStatusLine, nextOwner, parseCsv, stageTone } from "./Leads";
import api from "../../lib/api";

let mockParams = new URLSearchParams("");
const mockNavigate = jest.fn();
let aiToday = { actions: [] };
const mockSetParams = jest.fn((next) => { mockParams = new URLSearchParams(next); });
const mockShell = { reloadCounts: jest.fn(), analytics: { totals: { leads: 38 }, status_counts: { new: 14, ai_qualified: 9, won: 6, lost: 3 } } };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1", name: "Northwind Studio" }, shell: mockShell }), useSearchParams: () => [mockParams, mockSetParams], useNavigate: () => mockNavigate,
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() } }));
jest.mock("../../components/LeadSmsCompose", () => ({ open }) => (open ? <div data-testid="sms" /> : null));
jest.mock("../../components/LeadWhatsAppCompose", () => ({ open }) => (open ? <div data-testid="whatsapp" /> : null));
jest.mock("../../components/AuthenticatedDocumentLink", () => ({ href, children }) => <a href={href}>{children}</a>);
jest.mock("../../lib/pushNotifications", () => ({ currentDevice: () => Promise.resolve({ supported: false }), enablePush: jest.fn() }));
jest.mock("../../components/SalesTeam", () => ({ useSalesPeople: () => [{ id: "a1", name: "Ravi", role: "sales_agent", active: true }, { id: "p1", name: "Northstar", role: "channel_partner", active: true }] }));
jest.mock("../../lib/timezone", () => ({ ...jest.requireActual("../../lib/timezone"), inputToUtc: (value) => `${value}:00Z` }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));

const STATES = [{ key: "new", label: "New" }, { key: "ai_qualified", label: "Qualified" }, { key: "won", label: "Won" }, { key: "lost", label: "Lost" }];
const FIELDS = [{ key: "full_name", label: "Name", type: "text", required: true }, { key: "phone", label: "Phone", type: "phone", required: true }, { key: "email", label: "Email", type: "email" }];
const PRIYA = { id: "l1", status: "ai_qualified", field_values: { full_name: "Priya Sharma", company: "Lumen Labs", source: "Meta ad", phone: "+919820144518", email: "priya@lumenlabs.io" }, qualification_score: 82, qualification_status: "qualified", qualification_data: { budget: "₹2–3 lakh" }, lead_notes: [{ id: "n1", body: "Proposal drafted", created_at: new Date().toISOString() }] };
const MEERA = { id: "l2", status: "new", field_values: { full_name: "Meera Joshi", company: "Atlas Learning" }, qualification_call: { status: "in_progress" } };
const tomorrow = new Date(Date.now() + 86400000).toISOString();
const SNAPSHOTS = { l1: { last_response: "Send the proposal by Wednesday.", last_response_at: new Date().toISOString(), last_response_source: "call", next_action: { id: "r1", title: "Approve proposal email", due_at: tomorrow } }, l2: { last_response: "", next_action: null } };

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.includes(text));
const serve = () => api.get.mockImplementation((url, options) => Promise.resolve({ data:
  url.endsWith("/settings") ? { states: STATES, fields: FIELDS }
  : url.endsWith("/follow-ups/snapshots") ? SNAPSHOTS
  : url.endsWith("/insights") ? { next_action: "Lead with the 6-week launch plan.", signals: [] }
  : url.endsWith("/ai-ops/today") ? aiToday
  : url.endsWith("/qualification/profiles") ? { calling_settings: { call_mode: "scheduled", calling_window: { start: "09:30", end: "19:00" } } }
  : url.endsWith("/pipeline-value") ? { value_minor: 1250000, currency: "INR" }
  : url.endsWith("/leads/l1") ? PRIYA
  : options?.params?.status ? { items: options.params.status === "new" ? [MEERA] : options.params.status === "ai_qualified" ? [PRIYA] : [], total: options.params.status === "new" ? 14 : options.params.status === "ai_qualified" ? 1 : 0 }
  : { items: [PRIYA, MEERA], total: 38, page: 1, limit: 20 } }));
const render = async () => { await act(async () => root.render(<Leads />)); await flush(); };

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockParams = new URLSearchParams(""); aiToday = { actions: [] }; window.sessionStorage.clear(); window.localStorage.clear();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  serve();
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("helpers describe stages, days, call states and CSV rows", () => {
  expect([stageTone("new"), stageTone("ai_qualified"), stageTone("site_visit"), stageTone("proposal"), stageTone("won"), stageTone("lost")]).toEqual(["new", "qualified", "meeting", "proposal", "won", "lost"]);
  const now = new Date("2026-12-04T10:00:00");
  expect(dayLabel("2026-12-04T14:30:00", true, now)).toBe("Today 14:30");
  expect(dayLabel("2026-12-05T09:00:00", false, now)).toBe("Tomorrow");
  expect(leadStatusLine(MEERA, null, now)).toEqual(["AI call in progress", "hot"]);
  expect(leadStatusLine({ qualification_call: { status: "no_answer" } }, null, now)).toEqual(["Called · no answer", "muted"]);
  expect(leadStatusLine({}, { next_action: { title: "Call back", due_at: "2026-12-03T09:00:00" } }, now)[1]).toBe("error");
  expect(parseCsv('Name,Phone\n"Shah, Karan",+91 98\n')).toEqual({ headers: ["Name", "Phone"], rows: [["Shah, Karan", "+91 98"]] });
});

test("the list shows stage tabs with counts, last response and next action, and filters by stage", async () => {
  await render();
  expect([...container.querySelectorAll(".ld-tabs button")].map((tab) => tab.textContent)).toEqual(["All 38", "New 14", "Qualified 9", "Won 6"]);
  // The stage cell is a dropdown; its option names are left out of the row text.
  const rows = [...container.querySelectorAll("tbody tr")].map((row) => { const copy = row.cloneNode(true); copy.querySelectorAll("select").forEach((select) => select.replaceWith(row.querySelector(`select[aria-label="${select.getAttribute("aria-label")}"]`).selectedOptions[0].textContent)); return copy.textContent; });
  expect(rows[0]).toContain("Priya SharmaLumen Labs · Meta adQualifiedSend the proposal by Wednesday.call · TodayApprove proposal emailTomorrow");
  expect(rows[0]).toContain(" · You");
  expect(rows[1]).toContain("Meera JoshiAtlas LearningNew—AI call in progress · AI");
  expect(container.querySelector(".ld-foot").textContent).toBe("Filters include created date, lead source, acquisition channel, sales agent, channel partner, tags, Lost, Junk, test leads and Trash. Select several leads to change stage, assign or ask the AI Manager to act on them together.");
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/follow-ups/snapshots", { params: { lead_ids: "l1,l2" } });
  await act(async () => button("New 14").click());
  expect(mockSetParams.mock.calls.at(-1)[0].toString()).toBe("stage=new");
  await act(async () => container.querySelector(".ld-name").click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("lead")).toBe("l1");
});

test("the pipeline shows a column per open stage with a few leads and a way to see more", async () => {
  mockParams = new URLSearchParams("view=pipeline");
  await render();
  const columns = [...container.querySelectorAll(".ld-col")];
  expect(columns.map((column) => column.querySelector(".ld-col-head").textContent)).toEqual(["NEW14", "QUALIFIED1", "WON0"]);
  expect(columns[0].textContent).toContain("Meera JoshiAtlas LearningAI call in progress");
  expect(columns[0].textContent).toContain("Show 13 more");
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/leads", { params: { status: "new", page: 1, limit: 3 } });
  expect(container.querySelector("h1").textContent).toBe("Pipeline");
  expect(container.querySelector(".ld-head p").textContent).toBe("Sales Superintelligence Pipeline · Northwind Studio");
  expect(container.querySelector(".ld-hint").textContent).toBe("Drag a card to change its stage");
  expect(container.querySelector(".ld-value").textContent).toMatch(/^Pipeline value .*12,500/);
  // The Calling button sits in the header row beside Add lead and opens Settings › CRM settings › Calling.
  const calling = container.querySelector(".ld-head-actions .ld-calling");
  expect(calling.getAttribute("href")).toBe("/app/w/w1/settings/crm/calling");
  expect(calling.textContent).toBe("Calling · Scheduled · 09:30");
  expect(button("Filters")).toBeTruthy();
  expect(button("Import CSV")).toBeUndefined();
  // A card opens the full lead page.
  await act(async () => columns[0].querySelector(".ld-card-open").click());
  expect(mockNavigate).toHaveBeenCalledWith("/app/w/w1/leads/l2");
  // Dragging the card onto another column changes its stage.
  api.patch.mockResolvedValue({ data: {} });
  const fire = (node, type) => act(async () => { const event = new Event(type, { bubbles: true, cancelable: true }); event.dataTransfer = { setData: jest.fn() }; node.dispatchEvent(event); });
  await fire(columns[0].querySelector(".ld-card"), "dragstart");
  await fire(columns[1], "dragover");
  expect(container.querySelectorAll(".ld-col")[1].dataset.over).toBe("true");
  await fire(columns[1], "drop");
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l2", { status: "ai_qualified" });
  // The same move without dragging: the card's own list.
  const move = container.querySelector(".ld-col .ld-card-move");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(move, "won"); move.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l2", { status: "won" });
});

test("a selected lead opens beside the list with stage, contact actions and a follow-up to save", async () => {
  mockParams = new URLSearchParams("lead=l1");
  api.patch.mockResolvedValue({ data: { ...PRIYA, status: "won" } });
  api.post.mockResolvedValue({ data: {} });
  await render();
  const panel = container.querySelector('[aria-label="Lead: Priya Sharma"]');
  expect(panel.textContent).toContain("Lumen Labs · +919820144518 · priya@lumenlabs.io");
  expect(panel.querySelector('a[href="/app/w/w1/leads/l1"]').textContent).toBe("Open full view");
  expect([...panel.querySelectorAll(".ld-panel-actions a")].map((link) => link.getAttribute("href"))).toEqual(["mailto:priya@lumenlabs.io"]);
  expect([...panel.querySelectorAll(".ld-panel-actions button")].map((node) => node.textContent)).toEqual(["WhatsApp", "SMS", "Call with AI", "Trash"]);
  const tabs = [...panel.querySelectorAll('[role="tab"]')];
  expect(tabs.map((tab) => tab.textContent)).toEqual(["AI Insights", "Details", "Qualification", "Follow-up", "Payments", "Receipts", "Invoice", "Notes"]);
  expect(panel.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe("Details");
  expect(panel.querySelector(".lx-history").textContent).toContain("Proposal drafted");
  await act(async () => tabs[2].click());
  await flush();
  expect(panel.querySelector(".lx-score").textContent).toBe("82/ 100 · Qualified");
  await act(async () => tabs[0].click());
  await flush();
  expect(panel.textContent).toContain("Lead with the 6-week launch plan.");
  await act(async () => button("WhatsApp").click());
  expect(container.querySelector('[data-testid="whatsapp"]')).not.toBeNull();
  await act(async () => button("SMS").click());
  expect(container.querySelector('[data-testid="sms"]')).not.toBeNull();
  const select = panel.querySelector("select");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "won"); select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { status: "won" });

  await act(async () => button("Record outcome").click());
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("Approve proposal email");
  await act(async () => [...dialog.querySelectorAll("button")].find((node) => node.textContent === "Record outcome").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/reminders/r1", { status: "done", outcome: "" });
});

test("filters are sent to the list and several leads are changed together", async () => {
  expect(filterParams({ source: " Meta ", tags: "Hot", acquisition_channel: "referral", sales_agent_id: "a1", lost: true, junk: true, test_leads: true, trashed: false, created_from: "", created_before: "" }))
    .toEqual({ source: "Meta", tags: "Hot", acquisition_channel: "referral", sales_agent_id: "a1", status: "lost", junk: "only", test_leads: "only" });
  expect(nextOwner(MEERA, {}, undefined)).toEqual(["AI", "ai"]);
  expect(nextOwner(PRIYA, {}, { agent_name: "Ping" })).toEqual(["AI · Ping", "ai"]);
  expect(nextOwner(PRIYA, SNAPSHOTS.l1, { agent_name: "Ping" })).toEqual(["You", "you"]);

  aiToday = { actions: [{ id: "x1", lead_id: "l2", kind: "email", status: "awaiting_approval", purpose_label: "Send the intro email", agent_name: "Ping" }] };
  await render();
  expect([...container.querySelectorAll("tbody tr")][1].textContent).toContain("Send the intro emailWaiting for your yes · AI · Ping");
  await act(async () => button("Filters").click());
  const junk = [...container.querySelectorAll(".ld-filter-checks label")].find((label) => label.textContent === "Junk").querySelector("input");
  await act(async () => junk.click());
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/leads", { params: { page: 1, limit: 25, junk: "only" } });
  expect([...container.querySelectorAll(".ld-filters .sm-field")].map((label) => label.firstChild.textContent)).toEqual(["Lead source", "Campaign", "Acquisition channel", "Sales agent", "Lead brought by", "Channel partner", "Tag", "Created from", "Created until"]);

  expect(container.querySelector(".ld-bulk")).toBeNull();
  expect(container.querySelector('input[aria-label="Select all leads on this page"]')).toBeNull(); // no ticks until Select
  await act(async () => button("Select").click());
  expect(container.querySelector(".ld-bulk").textContent).toContain("Tick the leads");
  await act(async () => container.querySelector('input[aria-label="Select all leads on this page"]').click());
  expect(container.querySelector(".ld-bulk").textContent).toContain("2 selected");
  api.post.mockResolvedValue({ data: { updated: 1, updated_ids: ["l1"], failed: [{ id: "l2", detail: "Sales credit is locked after conversion" }] } });
  const pick = (label, value) => act(async () => { const node = container.querySelector(`select[aria-label="${label}"]`); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(node, value); node.dispatchEvent(new Event("change", { bubbles: true })); });
  await pick("Assign the selected leads", "a1");
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/bulk", { action: "assign", sales_assignment: { sales_agent_id: "a1" }, lead_ids: ["l1", "l2"] });
  expect(container.querySelector(".ld-bulk").textContent).toContain("1 selected"); // the lead that failed stays ticked
  api.post.mockResolvedValue({ data: { updated: 1, updated_ids: ["l2"], failed: [] } });
  await pick("Change stage of the selected leads", "won");
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/bulk", { action: "stage", status: "won", lead_ids: ["l2"] });
  expect(container.querySelector(".ld-bulk").textContent).toContain("Tick the leads");
  await act(async () => [...container.querySelectorAll(".ld-bulk button")].find((node) => node.textContent === "Cancel").click());
  expect(container.querySelector(".ld-bulk")).toBeNull();
  expect(container.querySelector(".ld-tick")).toBeNull();
});

test("clicking anywhere on a row opens the lead, but the row's own buttons keep their job", async () => {
  await render();
  const row = container.querySelector("tbody tr");
  await act(async () => row.querySelectorAll("td")[2].click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("lead")).toBe("l1");
  mockSetParams.mockClear();
  await act(async () => row.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(mockSetParams.mock.calls.at(-1)[0].get("lead")).toBe("l1");
  mockSetParams.mockClear();
  await act(async () => [...row.querySelectorAll("button")].find((node) => node.textContent === "Follow up").click());
  expect(mockSetParams.mock.calls.filter(([next]) => typeof next !== "function" && next.get("lead"))).toEqual([]);
});

test("the pager pages through the list with the page kept in the address", async () => {
  expect(pageList(1, 13)).toEqual([1, 2, "…", 13]);
  expect(pageList(6, 13)).toEqual([1, "…", 5, 6, 7, "…", 13]);
  expect(pageList(2, 3)).toEqual([1, 2, 3]);
  mockParams = new URLSearchParams("page=2");
  await render();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/leads", { params: { page: 2, limit: 25 } });
  expect(container.querySelector(".ld-pager-count").textContent).toBe("Showing 26–38 of 38");
  expect(container.querySelector('.ld-page[aria-current="page"]').textContent).toBe("2");
  await act(async () => container.querySelector('button[aria-label="Page 1"]').click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("page")).toBeNull();
  mockParams = new URLSearchParams("");
  await render();
  await act(async () => container.querySelector('button[aria-label="Next page"]').click());
  expect(mockSetParams.mock.calls.at(-1)[0].get("page")).toBe("2");
  await act(async () => { const node = container.querySelector('select[aria-label="Leads per page"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(node, "50"); node.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/leads", { params: { page: 1, limit: 50 } });
  expect(container.querySelector(".ld-pager-count").textContent).toBe("Showing 1–38 of 38");
});

test("the split panel offers approve and send, record outcome and suggest with AI", async () => {
  mockParams = new URLSearchParams("lead=l1");
  aiToday = { actions: [{ id: "x1", lead_id: "l1", kind: "email", status: "awaiting_approval", purpose_label: "Send the proposal email", agent_name: "Ping" }] };
  api.post.mockResolvedValue({ data: { title: "Call to confirm", reason: "She asked for a call" } });
  await render();
  const panel = container.querySelector('[aria-label="Lead: Priya Sharma"]');
  expect(container.querySelector(".ld-head p").textContent).toBe("Northwind Studio · 38 leads");
  expect([...panel.querySelector(".ld-panel-body > .ld-box").querySelectorAll(".ld-box-actions button")].map((node) => node.textContent)).toEqual(["Approve and send", "Record outcome", "Suggest with AI"]);
  expect([...container.querySelectorAll(".ld-chips button")].map((tab) => tab.textContent)).toEqual(["All 38", "New 14", "Qualified 9"]);
  await act(async () => button("Approve and send").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/x1/approve", {});
  await act(async () => button("Suggest with AI").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/follow-up/suggest");
  expect(container.querySelector('[role="dialog"] input[placeholder="Call to confirm the meeting"]').value).toBe("Call to confirm");
});

test("the panel starts an AI call, moves the lead to Trash, restores a trashed lead and remembers the tab", async () => {
  mockParams = new URLSearchParams("lead=l1");
  window.confirm = jest.fn(() => true);
  api.post.mockResolvedValue({ data: { status: "started", agent_display_name: "Rova" } });
  api.delete.mockResolvedValue({ data: {} });
  await render();
  let panel = container.querySelector('[aria-label="Lead: Priya Sharma"]');
  await act(async () => [...panel.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === "Notes").click());
  expect(panel.textContent).toContain("Proposal drafted");
  await act(async () => button("Call with AI").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/calls/outbound", {});
  await act(async () => button("Trash").click());
  await flush();
  expect(api.delete).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1");
  expect(mockSetParams).toHaveBeenCalled();

  act(() => root.unmount()); root = createRoot(container);
  mockParams = new URLSearchParams("lead=l1");
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/settings") ? { states: STATES, fields: FIELDS } : url.endsWith("/leads/l1") ? { ...PRIYA, deleted_at: "2026-12-01T00:00:00Z", delete_after: "2026-12-31T00:00:00Z", field_values: { ...PRIYA.field_values, phone: "" } }
    : url.endsWith("/follow-ups/snapshots") ? SNAPSHOTS : url.endsWith("/ai-ops/today") ? aiToday : { items: [], total: 0 } }));
  api.post.mockResolvedValue({ data: { ...PRIYA, deleted_at: null } });
  await render();
  panel = container.querySelector('[aria-label="Lead: Priya Sharma"]');
  expect(panel.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe("Notes");
  expect(panel.textContent).toContain("This lead is in trash and can be restored until 31 Dec 2026.");
  expect(button("Call with AI")).toBeUndefined();
  await act(async () => button("Restore").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/restore", {});
  expect(button("Call with AI").disabled).toBe(false);
});

test("the stage in a table row changes from its dropdown, without opening the lead", async () => {
  api.patch.mockResolvedValue({ data: {} });
  await render();
  const select = container.querySelector('tbody select[aria-label="Stage for Priya Sharma"]');
  expect(select.value).toBe("ai_qualified");
  const opened = mockSetParams.mock.calls.length;
  await act(async () => { select.value = "won"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { status: "won" });
  expect(mockSetParams.mock.calls.length).toBe(opened);
});

test("a booked meeting and the next AI call show in the lead's status line and its contact times", () => {
  const now = new Date("2026-12-14T12:00:00");
  const meeting = { status: "confirmed", start: "2026-12-15T14:00:00", owner_call: "not_needed" };
  expect(leadStatusLine({}, { meeting }, now)).toEqual(["Meeting · Tomorrow 14:00", "info"]);
  expect(leadStatusLine({}, { meeting: { status: "proposed", start: "2026-12-15T14:00:00" } }, now)[0]).toBe("Meeting asked · waiting for your yes");
  expect(leadStatusLine({}, { next_call: { at: "2026-12-14T15:30:00" } }, now)).toEqual(["AI call · Today 15:30", "amber"]);
  const rows = contactTimes({ last_call: { at: "2026-12-14T11:52:00", outcome: "CONNECTED" }, next_call: null, meeting }, { qualification_call: { status: "completed" } });
  expect(rows.map((row) => row[0])).toEqual(["LAST CALL", "NEXT AI CALL", "MEETING"]);
  expect(rows[0][1]).toMatch(/· answered$/);
  expect(rows[1][1]).toBe("None planned");
  expect(rows[2][1]).toMatch(/· confirmed$/);
  expect(rows[2][2]).toBe("Decided · no more calls to you");
});
