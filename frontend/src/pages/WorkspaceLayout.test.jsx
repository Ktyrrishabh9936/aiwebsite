import React, { act } from "react";
import { createRoot } from "react-dom/client";
import WorkspaceLayout, { activeKey, mainNavigation } from "./WorkspaceLayout";
import api from "../lib/api";

let mockLocation = { pathname: "/app/w/w1", search: "" };
const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  useParams: () => ({ wsId: "w1" }), useNavigate: () => mockNavigate, useLocation: () => mockLocation, Outlet: ({ context }) => <div data-testid="page"><button type="button" onClick={context?.shell?.openAi}>Open AI Manager</button></div>,
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}), { virtual: true });
jest.mock("@tanstack/react-query", () => {
  const client = { fetchQuery: ({ queryFn }) => queryFn(), setQueryData: () => {}, invalidateQueries: () => {}, clear: () => {} };
  return { useQueryClient: () => client };
});
jest.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1", name: "Sarah Mitchell", email: "sarah@example.com", onboarding: { timezone: "Asia/Kolkata" } }, logout: jest.fn() }) }));
jest.mock("../components/ModelPicker", () => ({ ModelPicker: ({ compact }) => <button type="button" data-testid="model-picker" data-compact={String(Boolean(compact))}>model</button> }));
jest.mock("../components/ProductUpdates", () => () => null);
jest.mock("../components/ManagerChatWidget", () => ({ ManagerChatWidget: () => <div data-testid="chat-widget" /> }));
jest.mock("../components/AgentWorkspace", () => ({ AgentWorkspace: () => <div data-testid="ai-mode" /> }));
jest.mock("../hooks/useReminderNotifications", () => () => {});
jest.mock("./SalesPortal", () => () => <div data-testid="sales-portal" />);
jest.mock("../lib/checkout", () => ({ startCheckout: jest.fn(), money: (region, value) => `₹${value}`, taxNote: () => "" }));
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const WORKSPACE = { id: "w1", name: "Website leads", access_role: "owner", model_id: "model", modules: { real_estate: false, agency: true } };
const PLAN = { current: { plan: "free", name: "Free" }, trial: { status: "active", calls_total: 5, calls_used: 2, calls_left: 3 }, usage: { leads: 38 }, limits: { leads: null }, grace: null };
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const serve = (workspace = WORKSPACE, list = [workspace, { id: "w2", name: "Second campaign", access_role: "owner" }]) => api.get.mockImplementation((url) => Promise.resolve({ data:
  url.endsWith("/bootstrap") ? { workspace, workspaces: list, notifications: [{ id: "n1", title: "Lead qualified", kind: "success" }] } : url === "/workspaces" ? list
  : url.endsWith("/analytics/overview") ? { totals: { leads: 38 } } : url.endsWith("/crm/reminders") ? { total: 5, items: [] } : url === "/plans" ? PLAN : [] }));

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockLocation = { pathname: "/app/w/w1", search: "" };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("navigation has the seven destinations and names the catalogue for the workspace", () => {
  expect(mainNavigation({ agency: true }).map((item) => item.label)).toEqual(["Home", "Business brain", "Leads", "Follow-ups", "AI crew", "Properties", "Projects", "Reports"]);
  expect(mainNavigation({ real_estate: false, agency: true }).map((item) => item.label)).toEqual(["Home", "Business brain", "Leads", "Follow-ups", "AI crew", "Projects", "Reports"]);
  expect(mainNavigation({ real_estate: true })[5]).toEqual({ key: "properties", label: "Properties", to: "properties" });
  // Both modules on: both catalogue pages are in the sidebar, Properties first.
  expect(mainNavigation({ real_estate: true, agency: true }).slice(5, 7).map((item) => item.to)).toEqual(["properties", "products-services"]);
  expect(mainNavigation({ real_estate: false, agency: false }).map((item) => item.label)).toContain("Products & services");
  expect(mainNavigation(undefined)[5].label).toBe("Properties");
  expect(activeKey("crm", "?tab=reminders")).toBe("followups");
  expect(activeKey("crm", "")).toBe("leads");
  expect(activeKey("", "")).toBe("manager");
  expect(["daily-plan", "customers", "qualification", "ai", "properties", "reports", "settings", "tasks", "overview", "manager", "setup"].map((section) => activeKey(section, "")))
    .toEqual(["manager", "leads", "crew", "crew", "properties", "reports", "settings", "", "", "", ""]);
});

test("the shell shows the sidebar, counts, trial card and switches workspace", async () => {
  serve();
  await act(async () => root.render(<WorkspaceLayout />));
  await flush();
  const side = container.querySelector('[aria-label="Sidebar"]');
  expect([...side.querySelectorAll("nav a")].map((link) => link.textContent)).toEqual(["Home", "Business brain", "Leads38", "Follow-ups5", "AI crew", "Projects", "Reports"]);
  expect(side.querySelector('[aria-current="page"]').textContent).toBe("Home");
  expect(side.querySelector('[data-testid="nav-followups"]').getAttribute("href")).toBe("/app/w/w1/follow-ups");
  expect(side.textContent).toContain("FREE TRIAL3 of 5 AI calls left");
  expect(side.querySelector(".sh-plan").getAttribute("href")).toBe("/app/plans?ws=w1");
  expect(container.querySelector("h1").textContent).toBe("Home");
  expect(container.querySelector(".sh-top-title").textContent).toMatch(/· IST$/);
  expect(container.querySelector(".sh-free").textContent).toBe("3 free calls");
  expect(container.querySelector('[data-testid="chat-widget"]')).not.toBeNull();   // Home has the same floating chat as every page
  expect(container.querySelector('[aria-label="Notifications, 1 recent"]')).not.toBeNull();

  await act(async () => side.querySelector('[aria-label="Switch workspace"]').click());
  await act(async () => [...side.querySelectorAll('[role="menuitemradio"]')].find((node) => node.textContent.includes("Second campaign")).click());
  expect(mockNavigate).toHaveBeenCalledWith("/app/w/w2");

  await act(async () => [...container.querySelectorAll("button")].find((node) => node.textContent === "AI mode").click());
  expect(container.querySelector('[data-testid="ai-mode"]')).not.toBeNull();
  expect(container.querySelector("main").hidden).toBe(true);
});

test("Open AI Manager on a page opens the same AI mode as the top bar switch", async () => {
  serve();
  await act(async () => root.render(<WorkspaceLayout />));
  await flush();
  expect(container.querySelector('[data-testid="ai-mode"]')).toBeNull();
  await act(async () => [...container.querySelectorAll("button")].find((node) => node.textContent === "Open AI Manager").click());
  expect(container.querySelector('[data-testid="ai-mode"]')).not.toBeNull();
  expect(container.querySelector("main").hidden).toBe(true);
});

test("other pages keep the floating chat and team members get their own portal", async () => {
  mockLocation = { pathname: "/app/w/w1/follow-ups", search: "" };
  serve();
  await act(async () => root.render(<WorkspaceLayout />));
  await flush();
  expect(container.querySelector('[aria-label="Sidebar"] [aria-current="page"]').textContent).toBe("Follow-ups5");
  expect(container.querySelector('[data-testid="chat-widget"]')).not.toBeNull();

  act(() => root.unmount()); root = createRoot(container); api.get.mockClear();
  serve({ ...WORKSPACE, access_role: "sales_agent" });
  await act(async () => root.render(<WorkspaceLayout />));
  await flush();
  expect(container.querySelector('[data-testid="sales-portal"]')).not.toBeNull();
  expect(api.get).not.toHaveBeenCalledWith("/plans", expect.anything());
});

test("every page keeps the top bar: trail on the left, AI model, activity and account on the right", async () => {
  serve();
  for (const [pathname, trail] of [["/app/w/w1/leads", "Leads"], ["/app/w/w1/agents/automations/a1", "AI crew›Automations"], ["/app/w/w1/settings/usage", "Settings›Plan and usage"], ["/app/w/w1/leads/l1", "Leads›Lead"]]) {
    mockLocation = { pathname, search: "" };
    await act(async () => root.render(<WorkspaceLayout />));
    await flush();
    const bar = container.querySelector(".sh-top");
    expect(bar.querySelector('[aria-label="Breadcrumb"]').textContent).toBe(trail);
    expect(bar.querySelectorAll('[data-testid="model-picker"][data-compact="true"]')).toHaveLength(1);
    expect(bar.querySelector('[data-testid="notifications-btn"]')).not.toBeNull();
    expect(bar.querySelector('[aria-label="Mode"]')).not.toBeNull();
    expect(container.querySelector("h1")).toBeNull();
  }
  await act(async () => container.querySelector('[data-testid="account-menu-btn"]').click());
  const menu = container.querySelector('[aria-label="Account"]');
  expect(menu.querySelector('[data-testid="model-picker"]')).toBeNull();
  expect([...menu.querySelectorAll("a")].map((link) => link.textContent)).toEqual(["Plan and usage", "Billing and invoices", "Plans", "Workspaces", "Settings", "Help and support"]);
});

test("on a phone the menu button opens the sidebar as a drawer holding the mode, AI model, workspace and account", async () => {
  serve();
  mockLocation = { pathname: "/app/w/w1/leads", search: "" };
  await act(async () => root.render(<WorkspaceLayout />));
  await flush();
  expect(container.querySelector(".sh-tabs")).toBeNull();
  const side = container.querySelector('[aria-label="Sidebar"]');
  const opener = container.querySelector('[data-testid="drawer-open"]');
  expect(container.querySelector(".sh-top-phone").contains(opener)).toBe(true);
  expect(side.hasAttribute("data-open")).toBe(false);
  expect(side.querySelector('[aria-label="Switch workspace"]')).not.toBeNull();
  expect(side.querySelector('[aria-label="Mode"]')).not.toBeNull();
  expect(side.querySelector('[data-testid="model-picker"]')).not.toBeNull();
  expect(side.querySelector('[data-testid="drawer-logout"]')).not.toBeNull();
  expect(side.querySelector(".sh-drawer-account").textContent).toContain("sarah@example.com");

  await act(async () => opener.click());
  expect(side.getAttribute("data-open")).toBe("true");
  expect(side.getAttribute("aria-modal")).toBe("true");
  expect(opener.getAttribute("aria-expanded")).toBe("true");
  expect(document.body.style.overflow).toBe("hidden");
  expect(side.contains(document.activeElement)).toBe(true);
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(side.hasAttribute("data-open")).toBe(false);
  expect(document.body.style.overflow).toBe("");
  expect(document.activeElement).toBe(opener);

  await act(async () => opener.click());
  await act(async () => container.querySelector('[data-testid="drawer-veil"]').dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  expect(side.hasAttribute("data-open")).toBe(false);
  expect(container.querySelector('[data-testid="drawer-veil"]')).toBeNull();

  await act(async () => opener.click());
  await act(async () => side.querySelector('[aria-label="Close menu"]').click());
  expect(side.hasAttribute("data-open")).toBe(false);

  await act(async () => opener.click());
  mockLocation = { pathname: "/app/w/w1/follow-ups", search: "" };
  await act(async () => root.render(<WorkspaceLayout />));
  await flush();
  expect(side.hasAttribute("data-open")).toBe(false);
});
