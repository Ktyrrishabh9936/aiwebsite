import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Dashboard from "./Dashboard";
import api from "../lib/api";

const mockNav = jest.fn();
const mockLocation = { pathname: "/app", search: "" };
jest.mock("react-router-dom", () => ({ useLocation: () => mockLocation, useNavigate: () => mockNav, Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Asha", email: "asha@example.com" }, logout: jest.fn() }) }));
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (v) => v, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
let root, container;
const rows = [{ id: "own", name: "My agency", access_role: "owner", lead_count: 3, website_url: "https://agency.example" }, { id: "ws", name: "Royal Estates", access_role: "sales_agent", shared_by: "Rishabh" }];

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockLocation.search = "";
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockResolvedValue({ data: rows });
  api.post.mockResolvedValue({ data: { id: "new" } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });
async function show() {
  await act(async () => root.render(<Dashboard />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
}
const typeIn = async (input, value) => act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });

test("opens the latest workspace straight away, as before", async () => {
  await show();
  expect(mockNav).toHaveBeenCalledWith("/app/w/own", { replace: true });
  expect(container.querySelector("h1")).toBeNull();
});

test("the picker lists own and shared workspaces", async () => {
  mockLocation.search = "?choose=1";
  await show();
  expect(mockNav).not.toHaveBeenCalled();
  expect(container.querySelector("h1").textContent).toBe("Choose a workspace");
  expect(container.querySelector('[data-testid="workspace-own"]').getAttribute("href")).toBe("/app/w/own");
  expect(container.querySelector('[data-testid="workspace-own"]').textContent).toContain("3 leads · https://agency.example");
  const shared = container.querySelector('[data-testid="workspace-ws"]').textContent;
  expect(shared).toContain("Shared by Rishabh");
  expect(shared).toContain("Sales agent");
});

test("a first visit creates the first workspace", async () => {
  api.get.mockResolvedValue({ data: [] });
  await show();
  expect(container.querySelector("h1").textContent).toBe("Create your first workspace");
  const submit = container.querySelector('[data-testid="create-workspace-submit"]');
  expect(submit.disabled).toBe(true);
  await typeIn(container.querySelector('[data-testid="workspace-url-input"]'), "https://shop.example");
  await act(async () => container.querySelector('[data-testid="create-workspace-form"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith("/workspaces", { website_url: "https://shop.example", name: "", model_id: "claude-sonnet-5-5" });
  expect(mockNav).toHaveBeenCalledWith("/app/w/new/sales-strategy", { replace: true });
});
