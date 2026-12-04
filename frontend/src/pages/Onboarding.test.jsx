import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Onboarding from "./Onboarding";
import api from "../lib/api";
import { useAuth } from "../context/AuthContext";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate, Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../context/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn() } }));

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.includes(text));

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.scrollTo = jest.fn();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  useAuth.mockReturnValue({ user: { name: "Sarah Mitchell" }, updateOnboarding: jest.fn(), updateUser: jest.fn() });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); localStorage.clear(); });

test("a new account starts on step 1 and saves the chosen role before step 2", async () => {
  api.get.mockResolvedValue({ data: { step: "company", completed: false } });
  api.put.mockImplementation((url, body) => Promise.resolve({ data: url === "/onboarding/profile" ? { step: "company", role: body.role } : { step: body.step, role: "agency" } }));
  await act(async () => root.render(<Onboarding />));
  await flush();
  expect(container.textContent).toContain("STEP 1 OF 5");
  expect(container.querySelector('[aria-current="step"]').textContent).toContain("Company");
  expect(button("Continue").disabled).toBe(true);
  expect(button("Skip for now")).toBeUndefined();

  act(() => button("Agency").click());
  await act(async () => container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();

  expect(api.put).toHaveBeenCalledWith("/onboarding/profile", { role: "agency" });
  expect(container.textContent).toContain("STEP 2 OF 5");
  expect(container.querySelector('input[autocomplete="name"]').value).toBe("Sarah Mitchell");
  expect(button("Skip for now")).toBeDefined();
});

test("steps that need a workspace fall back to Your business when it is missing", async () => {
  api.get.mockResolvedValue({ data: { step: "channels", role: "founder", completed: false } });
  await act(async () => root.render(<Onboarding />));
  await flush();
  expect(container.textContent).toContain("STEP 3 OF 5");
  expect(button("Read my website")).toBeDefined();
});

test("skipping completes onboarding and opens the app", async () => {
  api.get.mockResolvedValue({ data: { step: "about", role: "founder", completed: false } });
  api.post.mockResolvedValue({ data: { step: "done", completed: true } });
  await act(async () => root.render(<Onboarding />));
  await flush();
  await act(async () => button("Skip for now").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/onboarding/complete", { skipped: true });
  expect(mockNavigate).toHaveBeenCalledWith("/app", { replace: true });
});
