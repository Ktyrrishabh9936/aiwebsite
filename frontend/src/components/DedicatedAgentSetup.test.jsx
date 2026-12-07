import React, { act } from "react";
import { createRoot } from "react-dom/client";
import DedicatedAgentSetup from "./DedicatedAgentSetup";
import VoiceAgentDetails from "./VoiceAgentDetails";
import api from "../lib/api";

jest.mock("./SarvamPasteSignIn", () => () => null);
jest.mock("./VoiceProviders", () => () => <div data-testid="manual-setup" />);
jest.mock("../lib/api", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() }, formatError: (detail) => String(detail) }));

const PROFILE = { agent_name: "Priya", business_name: "Doon Alliance", business_details: "Premium gated townships.", behaviour: "Ask the budget first." };
const routes = (keySaved) => (url) => Promise.resolve({ data:
  url.endsWith("/sarvam/account") ? { status: "connected", connected_by: "owner@example.com" }
  : url.endsWith("/sarvam/account/connections") ? { connections: [{ connection_id: "conn-1", name: "Main line", provider: "exotel", phone_numbers: ["+917971413693"] }] }
  : url.endsWith("/sarvam/account/voices") ? { voices: [] }
  : [{ provider: "sarvam", configured_secrets: keySaved ? ["api_key"] : [] }] });

let container, root;
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });
const button = (text) => [...container.querySelectorAll("button")].find((item) => item.textContent.trim() === text);
const field = (label) => [...container.querySelectorAll("label")].find((item) => item.textContent.startsWith(label)).querySelector("input, select, textarea");
const type = async (element, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
  element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
});

test("the design's fields are shown and the agent is created with them", async () => {
  api.get.mockImplementation(routes(true));
  api.post.mockResolvedValue({ data: { creation: { agent_name: "Doon Alliance Lead Qualifier", app_version: 1 }, provider: { status: "connected" } } });
  const onConnected = jest.fn();
  await act(async () => root.render(<DedicatedAgentSetup workspaceId="A" profile={PROFILE} configured={false} onConnected={onConnected} />));
  expect(container.textContent).toContain("Connected as owner@example.com");
  expect(field("Phone line").value).toBe("conn-1|+917971413693");
  expect(field("Phone line").textContent).toContain("Main line · +917971413693");
  expect(container.querySelectorAll('.va-langs input[type="checkbox"]')).toHaveLength(13);
  expect(field("Opening line").value).toBe("Hi, am I speaking with {{lead_name}}?");
  expect(container.querySelector('input[type="password"]')).toBeNull(); // the saved key is never asked for again
  expect(button("Save changes and publish")).toBeUndefined();           // nothing to publish to yet
  await act(async () => button("Create agent").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/A/voice-providers/sarvam/agents", {
    creation_key: expect.any(String), agent_name: "Doon Alliance Lead Qualifier", business_name: "Doon Alliance", offer: "Premium gated townships.", objective: "",
    instructions: "Ask the budget first.", connection_id: "conn-1", agent_phone_number: "+917971413693", initial_language: "English", supported_languages: ["English", "Hindi"] });
  expect(onConnected).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[role="status"]').textContent).toContain("Connection verified");
  expect([...container.querySelectorAll(".va-steps li")].map((item) => [item.textContent, item.hasAttribute("data-done")])).toEqual([["✓Agent created in Sarvam", true], ["✓Your instructions written", true],
    ["✓Checked", true], ["✓Published as version 1", true], ["✓Saved to SalesMars: calls use it now", true]]);
});

test("objective, languages and opening line are sent when the owner sets them", async () => {
  api.get.mockImplementation(routes(true));
  api.post.mockResolvedValue({ data: { creation: { agent_name: "x" }, provider: { status: "connected" } } });
  await act(async () => root.render(<DedicatedAgentSetup workspaceId="A" profile={PROFILE} configured={false} />));
  await type(field("Call objective"), "Book a site visit");
  await type(field("Opening line"), "Namaste {{lead_name}}, this is Priya.");
  await act(async () => [...container.querySelectorAll(".va-langs label")].find((item) => item.textContent === "Tamil").querySelector("input").click());
  await act(async () => button("Create agent").click());
  expect(api.post.mock.calls[0][1]).toMatchObject({ objective: "Book a site visit", intro_message: "Namaste {{lead_name}}, this is Priya.", supported_languages: ["English", "Hindi", "Tamil"] });
});

test("the calling key is asked for when it is still needed", async () => {
  api.get.mockImplementation(routes(false));
  await act(async () => root.render(<DedicatedAgentSetup workspaceId="A" profile={PROFILE} configured={false} />));
  expect(container.querySelector('input[type="password"]')).not.toBeNull();
  expect(button("Create agent").disabled).toBe(true);
});

test("an agent in use can be re-published, and an expired sign-in is shown in amber with Reconnect", async () => {
  api.get.mockImplementation(routes(true));
  api.post.mockResolvedValue({ data: { current: 4, versions: [], intro_skipped: false } });
  const onConnected = jest.fn();
  await act(async () => root.render(<DedicatedAgentSetup workspaceId="A" profile={PROFILE} configured onConnected={onConnected} />));
  expect(button("Reconnect")).toBeTruthy();
  await act(async () => button("Save changes and publish").click());
  expect(api.post).toHaveBeenCalledWith("/workspaces/A/voice-providers/sarvam/republish", { offer: "Premium gated townships.", objective: "", instructions: "Ask the budget first.", initial_language: "English", supported_languages: ["English", "Hindi"] });
  expect(container.querySelector('[role="status"]').textContent).toContain("Published as version 4");
  expect(onConnected).toHaveBeenCalledTimes(1);

  api.post.mockRejectedValue({ response: { data: { detail: { code: "account_reconnect_required", message: "Sign in to Sarvam again." } } } });
  await act(async () => button("Save changes and publish").click());
  expect(container.querySelector('.va-note[data-tone="warn"]').textContent).toContain("Sign-in expired.");
  expect(button("Reconnect Sarvam")).toBeTruthy();
  expect(container.querySelector('.va-dot[data-state="expired"]')).not.toBeNull();
});

test("the connected agent is shown as a readable page with its greeting and instructions", async () => {
  api.get.mockResolvedValue({ data: { available: true, type: "own", name: "Doon Alliance", version: 2, greeting: ["Hi, am I speaking with ", { variable: "lead_name" }, "?"],
    sections: [{ title: "Role", lines: ["You are the voice lead-qualification assistant for Doon Alliance."] }, { title: "Call inputs", lines: ["Every call receives these:", "- lead_name: the lead's name"] },
      { title: "Objective", lines: ["Qualify the lead."] }, { title: "Business and offer", lines: ["Premium gated townships."] }, { title: "Conversation rules", lines: ["- Ask one question at a time."] }],
    inputs: [{ name: "lead_name", description: "Lead name" }], outputs: [{ name: "budget", description: "Explicit amount" }], settings: [["Calls from", "+917971413693"]], note: "Created with these instructions." } });
  await act(async () => root.render(<VoiceAgentDetails workspaceId="A" />));
  expect(api.get).toHaveBeenCalledWith("/workspaces/A/ai-agents/voice-details");
  expect(container.textContent).toContain("Doon Alliance / v2");
  expect(container.textContent).toContain("Hi, am I speaking with {} lead_name?");
  expect([...container.querySelectorAll("h5")].map((item) => item.textContent)).toEqual(["Role", "Call inputs", "Objective", "Business and offer"]);
  expect(container.querySelector("li").textContent).toBe("lead_name: the lead's name");
  await act(async () => button("Show all instructions (1 more sections)").click());
  expect(container.querySelectorAll("h5")).toHaveLength(5);
  await act(async () => [...container.querySelectorAll('[role="tab"]')].find((item) => item.textContent === "Variables").click());
  expect(container.textContent).toContain("budget");
  await act(async () => [...container.querySelectorAll('[role="tab"]')].find((item) => item.textContent === "Settings").click());
  expect(container.textContent).toContain("+917971413693");
});
