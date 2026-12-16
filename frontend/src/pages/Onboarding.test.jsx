import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Onboarding, { callTiming } from "./Onboarding";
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

test("the done screen words the call timing from the workspace's own calling settings", () => {
  expect(callTiming({ call_mode: "automatic", initial_delay_seconds: 0 })).toBe("get an AI call straight away");
  expect(callTiming({ call_mode: "automatic", initial_delay_seconds: 300 })).toBe("get an AI call about 5 minutes after they arrive");
  expect(callTiming({ call_mode: "automatic", initial_delay_seconds: 3600 })).toBe("get an AI call about 1 hour after they arrive");
  expect(callTiming({ call_mode: "scheduled" })).toBe("get an AI call at the time you set for each day");
  expect(callTiming({ call_mode: "manual" })).toBe("");   // no automatic call: the screen says so instead of promising one
  expect(callTiming(null)).toBe("");
});

test("with no voice agent able to call, step 5 has no call card or banner and Enter saves the agent and the owner's number", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data:
    url === "/onboarding/state" || url.startsWith("/onboarding") ? { step: "call", role: "founder", completed: false, workspace_id: "w1" }
      : url === "/workspaces/w1/voice-agent" ? { active_type: null, trial: { status: "expired" }, profile: { agent_name: "Priya", business_name: "Arevei" } }
        : url === "/workspaces/w1/onboarding/quick-start" ? { company: "Arevei", questions: [] } : { id: "w1" } }));
  api.put.mockResolvedValue({ data: { step: "done" } });
  await act(async () => root.render(<Onboarding />));
  await flush(); await flush();
  expect(container.textContent).toContain("Your AI agent and your number");
  expect(container.textContent).not.toContain("isn’t switched on");
  expect(container.querySelector(".qs-callcard")).toBeNull();
  expect(button("Call me")).toBeUndefined();
  expect(container.querySelector(".qs-intro").textContent).toContain("Priya");
  const input = container.querySelector("#qs-phone");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  await act(async () => { setter.call(input, "98765 43210"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => input.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/voice-agent", expect.objectContaining({ agent_name: "Priya", business_name: "Arevei" }));
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/lead-plans/settings", { owner_phone: "+919876543210" });
});
