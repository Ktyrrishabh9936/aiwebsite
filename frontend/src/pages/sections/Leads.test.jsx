import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Leads, { dayLabel, leadStatusLine, parseCsv, stageTone } from "./Leads";
import api from "../../lib/api";

let mockParams = new URLSearchParams("");
const mockSetParams = jest.fn((next) => { mockParams = new URLSearchParams(next); });
const mockShell = { reloadCounts: jest.fn(), analytics: { totals: { leads: 38 }, status_counts: { new: 14, ai_qualified: 9, won: 6, lost: 3 } } };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1" }, shell: mockShell }), useSearchParams: () => [mockParams, mockSetParams],
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("../../lib/timezone", () => ({ inputToUtc: (value) => `${value}:00Z` }));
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
  : url.endsWith("/leads/l1") ? PRIYA
  : options?.params?.status ? { items: options.params.status === "new" ? [MEERA] : options.params.status === "ai_qualified" ? [PRIYA] : [], total: options.params.status === "new" ? 14 : options.params.status === "ai_qualified" ? 1 : 0 }
  : { items: [PRIYA, MEERA], total: 38, page: 1, limit: 20 } }));
const render = async () => { await act(async () => root.render(<Leads />)); await flush(); };

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockParams = new URLSearchParams("");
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
  expect([...container.querySelectorAll(".ld-tabs button")].map((tab) => tab.textContent)).toEqual(["All 38", "New 14", "Qualified 9", "Won 6", "Lost 3"]);
  const rows = [...container.querySelectorAll("tbody tr")].map((row) => row.textContent);
  expect(rows[0]).toContain("Priya SharmaLumen Labs · Meta adQualifiedSend the proposal by Wednesday.call · TodayApprove proposal emailTomorrow");
  expect(rows[1]).toContain("Meera JoshiAtlas LearningNew—AI call in progress");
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
});

test("a selected lead opens beside the list with stage, contact actions and a follow-up to save", async () => {
  mockParams = new URLSearchParams("lead=l1");
  api.patch.mockResolvedValue({ data: { ...PRIYA, status: "won" } });
  api.post.mockResolvedValue({ data: {} });
  await render();
  const panel = container.querySelector('[aria-label="Lead: Priya Sharma"]');
  expect(panel.textContent).toContain("Lumen Labs · +919820144518 · priya@lumenlabs.io");
  expect(panel.querySelector('a[href="/app/w/w1/crm?lead=l1"]').textContent).toBe("Open full view");
  expect([...panel.querySelectorAll(".ld-panel-actions a")].map((link) => link.getAttribute("href"))).toEqual(["tel:+919820144518", "https://wa.me/919820144518", "sms:+919820144518", "mailto:priya@lumenlabs.io"]);
  expect(panel.textContent).toContain("82 / 100 · qualified");
  expect(panel.textContent).toContain("Lead with the 6-week launch plan.");
  expect(panel.textContent).toContain("Today · Proposal drafted");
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
