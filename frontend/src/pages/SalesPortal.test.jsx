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

test("members change the stage through the member API and cannot edit the phone", async () => {
  await show("/app/w/ws/leads/lead");
  const select = container.querySelector('select[aria-label="Stage"]');
  await act(async () => { select.value = "contacted"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(api.patch).toHaveBeenCalledWith("/workspaces/ws/sales-portal/leads/lead", { status: "contacted" });
  await act(async () => button("Edit").click());
  const labels = [...container.querySelectorAll('[aria-label="Details"] label')].map((item) => item.textContent);
  expect(labels).toEqual(["Name"]);
});

test("members add notes, plan and finish follow-ups on the member API", async () => {
  await show("/app/w/ws/leads/lead");
  await typeIn(container.querySelector('textarea[placeholder="Add a note…"]'), "Asked for brochure");
  await act(async () => button("Add note").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/ws/sales-portal/leads/lead/notes", { body: "Asked for brochure" });
  await typeIn(container.querySelector('input[placeholder="Call back about the quote"]'), "Discuss pricing");
  await act(async () => button("Save follow-up").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/ws/sales-portal/leads/lead/reminders", expect.objectContaining({ title: "Discuss pricing", note: "" }));
  await act(async () => button("Mark done").click());
  expect(api.patch).toHaveBeenCalledWith("/workspaces/ws/sales-portal/reminders/reminder", { status: "done", outcome: "" });
});

test("members convert their lead on the member API", async () => {
  window.confirm = jest.fn(() => true);
  await show("/app/w/ws/leads/lead");
  const convert = [...container.querySelectorAll('[aria-label="Payments"] button')].find((item) => /convert/i.test(item.textContent));
  await act(async () => convert.click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/ws/sales-portal/leads/lead/convert", expect.objectContaining({ conversion_type: "single_payment" }));
  expect(urls().every((url) => url.startsWith("/workspaces/ws/sales-portal"))).toBe(true);
});

test("AI mode opens the AI manager for the shared workspace", async () => {
  await show();
  await act(async () => button("AI mode").click());
  expect(container.textContent).toContain("Agent workspace for Royal Estates Pvt Ltd");
  expect(container.querySelector("#workspace-content").hidden).toBe(true);
});
