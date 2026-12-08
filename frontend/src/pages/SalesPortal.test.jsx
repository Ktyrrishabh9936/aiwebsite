import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SalesPortal from "./SalesPortal";
import api from "../lib/api";

const mockLocation = { pathname: "/app/w/ws/leads", search: "" };
jest.mock("react-router-dom", () => ({ useLocation: () => mockLocation, useNavigate: () => jest.fn(), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Asha", email: "asha@example.com" }, logout: jest.fn() }) }));
jest.mock("../lib/api", () => ({ __esModule: true, API: "/api", formatError: (v) => v, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));
jest.mock("../components/AgentWorkspace", () => ({ AgentWorkspace: ({ ws }) => <div>Agent workspace for {ws.organization}</div> }));
jest.mock("../components/LeadSmsCompose", () => () => null);
let root, container;
const lead = { id: "lead", full_name: "Diya", phone: "+14155550123", status: "new", created_at: "2026-10-03T10:00:00Z", assigned_salesperson: "Asha", field_values: { full_name: "Diya", phone: "+14155550123", email: "" },
  follow_up: { last_response: "Shared brochure", next_action: { id: "reminder", title: "Call back", due_at: "2026-10-03T10:00:00Z" } }, lead_notes: [] };
const reminders = [{ id: "reminder", title: "Call back", scheduled_time: "2026-10-03T10:00:00Z", status: "pending" }];
const settings = { states: [{ key: "new", label: "New" }, { key: "contacted", label: "Contacted" }, { key: "won", label: "Won" }], fields: [{ key: "phone", label: "Phone", type: "phone", editable: false }, { key: "full_name", label: "Name", type: "text", editable: true }], tag_library: [] };
const workspace = { id: "ws", name: "Royal Estates", organization: "Royal Estates Pvt Ltd", access_role: "sales_agent", member_name: "Asha", shared_by: { name: "Rishabh", email: "owner@example.com" } };
const workspaces = [{ id: "own", name: "My agency", access_role: "owner" }, { id: "ws", name: "Royal Estates", access_role: "sales_agent" }];

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.sessionStorage.clear();
  mockLocation.pathname = "/app/w/ws/leads"; mockLocation.search = "";
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation(async (url) => ({ data:
    url.endsWith("/sales-portal/settings") ? settings
    : url.includes("/sales-portal/leads?") ? { items: [lead], total: 1, page: 1, limit: 20 }
    : url.endsWith("/history") ? []
    : url.endsWith("/insights") ? { next_action: "Call today", signals: [] }
    : url.endsWith("/leads/lead") ? { lead, reminders }
    : url.endsWith("/performance") ? { currency: "INR", item: { assigned_leads: 1, sales: 0, sales_minor: 0, introduced_leads: 0 } }
    : { items: [] } }));
  api.post.mockResolvedValue({ data: { lead: { ...lead, status: "won", customer_status: "customer", conversion_type: "single_payment" }, reminders: [] } });
  api.patch.mockResolvedValue({ data: { lead: { ...lead, status: "contacted" }, reminders } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

const button = (text) => [...container.querySelectorAll("button")].find((item) => item.textContent.trim() === text);
const typeIn = async (input, value) => act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
async function show(path = "/app/w/ws/leads") {
  mockLocation.pathname = path;
  await act(async () => root.render(<SalesPortal workspace={workspace} workspaces={workspaces} />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
}
const urls = () => [...api.get.mock.calls, ...api.post.mock.calls, ...api.patch.mock.calls].map(([url]) => url);

test("the shared page names who shared it and offers only Leads and Follow-ups", async () => {
  await show();
  const details = container.querySelector('[aria-label="Shared workspace details"]').textContent;
  expect(details).toContain("Shared by Rishabh (owner@example.com)");
  expect(details).toContain("Organization: Royal Estates Pvt Ltd");
  expect(details).toContain("You: Asha · Sales agent");
  const sidebar = [...container.querySelectorAll('aside nav[aria-label="Main"] a')].map((item) => item.textContent);
  expect(sidebar).toEqual(["Leads", "Follow-ups"]);
  expect(container.textContent).not.toContain("Settings and billing stay with the owner.Settings");
  expect(container.querySelector('a[href$="/settings"]')).toBeNull();
  expect(container.querySelector('[aria-label="Open details for Diya"]').getAttribute("href")).toBe("/app/w/ws/leads/lead");
  expect(container.textContent).toContain("Call back");
  expect(urls().every((url) => url.startsWith("/workspaces/ws/sales-portal"))).toBe(true);
});

test("follow-ups list the next step of each shared lead", async () => {
  await show("/app/w/ws/follow-ups");
  expect(container.querySelector("h1").textContent).toBe("Follow-ups");
  expect(container.textContent).toContain("Call back");
  expect(button("+ Add referral lead")).toBeUndefined();
});

test("members change the stage through the member API and edit only editable fields", async () => {
  await show("/app/w/ws/leads/lead");
  const select = container.querySelector('select[aria-label="Stage"]');
  await act(async () => { select.value = "contacted"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(api.patch).toHaveBeenCalledWith("/workspaces/ws/sales-portal/leads/lead", { status: "contacted" });
  const fields = [...container.querySelectorAll('[aria-label="Lead details"] input')].filter((input) => !input.disabled).map((input) => input.closest("label")?.textContent);
  expect(fields.some((text) => /Phone/.test(text || ""))).toBe(false);
});

test("the lead page has the owner's eight tabs and calls only member endpoints", async () => {
  await show("/app/w/ws/leads/lead");
  const tabs = [...container.querySelectorAll('[aria-label="Lead sections"] [role="tab"]')].map((item) => item.textContent);
  expect(tabs).toEqual(["AI Insights", "Details", "Qualification", "Follow-up", "Payments", "Receipts", "Invoice", "Notes"]);
  for (const name of tabs) { await act(async () => button(name).click()); await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); }); }
  expect(container.textContent).not.toContain("Configure profiles");
  expect(container.querySelector('[aria-label="Test lead"]')).toBeNull();
  expect(urls().every((url) => url.startsWith("/workspaces/ws/sales-portal"))).toBe(true);
  expect(urls()).toContain("/workspaces/ws/sales-portal/leads/lead/insights");
});

test("members add notes, plan and finish follow-ups on the member API", async () => {
  await show("/app/w/ws/leads/lead");
  await act(async () => button("Notes").click());
  await typeIn(container.querySelector('textarea[aria-label="Add an internal lead note"]'), "Asked for brochure");
  await act(async () => container.querySelector('button[aria-label="Send note"]').click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/ws/sales-portal/leads/lead/notes", { body: "Asked for brochure" });
  await act(async () => button("Plan a follow-up").click());
  await typeIn(document.querySelector('input[placeholder="Call back about the quote"]'), "Discuss pricing");
  await act(async () => [...document.querySelectorAll("button")].find((item) => item.textContent.trim() === "Save follow-up").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/ws/sales-portal/leads/lead/reminders", expect.objectContaining({ title: "Discuss pricing", note: "" }));
  await act(async () => button("Mark done").click());
  expect(api.patch).toHaveBeenCalledWith("/workspaces/ws/sales-portal/reminders/reminder", { status: "done", outcome: "" });
});

test("members convert their lead on the member API", async () => {
  window.confirm = jest.fn(() => true);
  await show("/app/w/ws/leads/lead");
  const convert = [...container.querySelectorAll('[aria-label="Convert to customer"] button')].find((item) => /convert/i.test(item.textContent));
  await act(async () => convert.click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/ws/sales-portal/leads/lead/convert", expect.objectContaining({ conversion_type: "single_payment" }));
  expect(urls().every((url) => url.startsWith("/workspaces/ws/sales-portal"))).toBe(true);
});

test("a lost lead takes an optional reason through the member API", async () => {
  const lost = { ...lead, status: "lost" };
  api.get.mockImplementation(async (url) => ({ data: url.endsWith("/sales-portal/settings") ? { ...settings, states: [...settings.states, { key: "lost", label: "Lost" }] } : url.endsWith("/leads/lead") ? { lead: lost, reminders } : { items: [] } }));
  await show("/app/w/ws/leads/lead");
  await typeIn(container.querySelector('input[placeholder^="For example"]'), "Chose a competitor");
  await act(async () => container.querySelector("form.lt-lost").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(api.patch).toHaveBeenCalledWith("/workspaces/ws/sales-portal/leads/lead", { lost_reason: "Chose a competitor" });
});

test("the list filters by tag and created date and shows tag badges", async () => {
  const tagged = { ...lead, tags: ["VIP"] };
  const base = api.get.getMockImplementation();
  api.get.mockImplementation(async (url, config) => url.endsWith("/sales-portal/settings") ? { data: { ...settings, tag_library: [{ label: "VIP", color: "orange" }] } }
    : url.includes("/sales-portal/leads?") ? { data: { items: [tagged], total: 1 } } : base(url, config));
  await show();
  expect(container.querySelector('[aria-label="Leads"]').textContent).toContain("VIP");
  const tag = container.querySelector('select[aria-label="Tag"]');
  await act(async () => { tag.value = "VIP"; tag.dispatchEvent(new Event("change", { bubbles: true })); });
  const created = container.querySelector('select[aria-label="Created"]');
  await act(async () => { created.value = "7"; created.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  const last = api.get.mock.calls.map(([url]) => url).filter((url) => url.includes("/sales-portal/leads?")).at(-1);
  const params = new URLSearchParams(last.split("?")[1]);
  expect(params.get("tags")).toBe("VIP");
  expect(params.get("created_from")).toBeTruthy();
  expect(params.get("created_before")).toBeTruthy();
});

test("the pipeline shows value per stage and moves a lead through the member pipeline API", async () => {
  const base = api.get.getMockImplementation();
  api.get.mockImplementation(async (url, config) => url.endsWith("/sales-portal/pipeline") ? { data: { items: config.params.status === "new" ? [lead] : [], total: config.params.status === "new" ? 1 : 0, value_minor: config.params.status === "new" ? 500000 : 0, currency: "INR" } }
    : url.endsWith("/sales-portal/pipeline-value") ? { data: { value_minor: 500000, currency: "INR" } } : base(url, config));
  api.patch.mockResolvedValue({ data: { lead: { ...lead, status: "contacted" } } });
  await show();
  await act(async () => button("Pipeline").click());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(container.querySelector('[aria-label="Pipeline"]').textContent).toContain("Pipeline value");
  const move = container.querySelector('select[aria-label="Move Diya to another stage"]');
  await act(async () => { move.value = "contacted"; move.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(api.patch).toHaveBeenCalledWith("/workspaces/ws/sales-portal/pipeline/leads/lead", { status: "contacted" });
  expect(urls().every((url) => url.startsWith("/workspaces/ws/sales-portal"))).toBe(true);
});

test("follow-ups show done ones from the member list and can reopen them", async () => {
  const base = api.get.getMockImplementation();
  api.get.mockImplementation(async (url, config) => url.endsWith("/sales-portal/follow-ups") ? { data: { items: [{ id: "r1", lead_id: "lead", lead_name: "Diya", lead_available: true, title: "Sent quote", outcome: "Liked it", status: "done", scheduled_time: "2026-10-02T10:00:00Z" }], total: 1 } } : base(url, config));
  await show("/app/w/ws/follow-ups");
  await act(async () => button("Done").click());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(api.get).toHaveBeenCalledWith("/workspaces/ws/sales-portal/follow-ups", { params: { status: "done", offset: 0, limit: 50 } });
  expect(container.textContent).toContain("Liked it");
  await act(async () => button("Reopen").click());
  expect(api.patch).toHaveBeenCalledWith("/workspaces/ws/sales-portal/reminders/r1", { status: "pending" });
});

test("AI mode opens the AI manager for the shared workspace", async () => {
  await show();
  await act(async () => button("AI mode").click());
  expect(container.textContent).toContain("Agent workspace for Royal Estates Pvt Ltd");
  expect(container.querySelector("#workspace-content").hidden).toBe(true);
});

test("on a phone the menu button opens the sidebar as a drawer; there is no bottom tab bar", async () => {
  await show();
  expect(container.querySelector(".sh-tabs")).toBeNull();
  const side = container.querySelector('[aria-label="Sidebar"]');
  const opener = container.querySelector('[data-testid="drawer-open"]');
  expect(side.querySelector('[aria-label="Switch workspace"]')).not.toBeNull();
  expect(side.querySelector('[data-testid="drawer-logout"]')).not.toBeNull();
  await act(async () => opener.click());
  expect(side.getAttribute("data-open")).toBe("true");
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(side.hasAttribute("data-open")).toBe(false);
  await act(async () => opener.click());
  await act(async () => container.querySelector('[data-testid="drawer-veil"]').dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  expect(side.hasAttribute("data-open")).toBe(false);
});
