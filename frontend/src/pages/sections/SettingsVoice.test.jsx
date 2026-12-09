import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsVoice from "./SettingsVoice";
import api from "../../lib/api";

const WS = { id: "w1", name: "Website leads", model_id: "m" };
const mockSetWs = jest.fn();
let mockAgent;
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: WS, setWs: mockSetWs }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), put: jest.fn(), delete: jest.fn(), patch: jest.fn() } }));
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Sarah" } }) }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../components/VoiceAgentSetup", () => ({ __esModule: true, default: ({ initialChoice }) => <div data-testid="voice-setup" data-choice={initialChoice} />, useVoiceAgent: () => [mockAgent, jest.fn(), jest.fn()] }));
jest.mock("../../components/ConnectorsSettings", () => () => <div data-testid="connectors" />);
jest.mock("../../components/TwilioSmsSettings", () => () => <div data-testid="sms" />);
jest.mock("../../components/VoiceProviders", () => ({ initialProvider }) => <div data-testid="providers" data-provider={initialProvider} />);
jest.mock("../../components/PlivoAgents", () => ({ base }) => <div data-testid="plivo-agents" data-base={base} />);
jest.mock("../../components/ModelPicker", () => ({ ModelPicker: () => <div data-testid="model" /> }));

const DATA = {
  "/workspaces/w1/connectors": { email: { mode: "gmail", sending_from: "sarah@northlight.studio", platform_ready: true }, google: { account_email: "sarah@northlight.studio" }, calendar: { google: true }, calendly: { connected: false } },
  "/workspaces/w1/crm/sms/config": { enabled: false },
  "/ai-manager/voice/workspaces/w1/connection": { connected: false, caller_phone: "", service_enabled: true },
};
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...document.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockAgent = { loading: false, active_type: "master", calling_enabled: true, profile: { business_name: "Northlight Studio" }, trial: { status: "active", calls_total: 5, calls_used: 2, calls_left: 3, days_left: 9 } };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: DATA[url] }));
  api.put.mockResolvedValue({ data: { connected: true, caller_phone: "+919876543210", service_enabled: true } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("shows the trial agent, the channels and opens the existing voice setup", async () => {
  await act(async () => root.render(<SettingsVoice />));
  await flush();
  expect(container.querySelector('[aria-label="Settings sections"] [aria-current="page"]').textContent).toBe("Voice & channels");
  expect(container.querySelector(".st-active").textContent).toContain("SalesMars trial agentSarvam · calls as Northlight Studio · nothing to set up3 of 5 free calls left");
  expect(container.querySelectorAll(".st-pips span[data-used]").length).toBe(2);
  expect([...container.querySelectorAll(".st-rows li")].map((row) => row.textContent)).toEqual(["EmailGoogle · sarah@northlight.studioConnected", "CalendarGoogle Calendar · sarah@northlight.studioConnected",
    "CalendlyYour booking linkNot set", "SMSTwilioNot set", "WhatsAppOpens WhatsApp with the message ready: you send itNo setup needed"]);
  expect(document.querySelector('[data-testid="voice-setup"]')).toBeNull();
  expect(container.textContent).not.toContain("Coming soon");
  expect(container.querySelector(".st-legacy")).toBeNull();
  // The daily run lives in one place: AI crew > Autonomy.
  expect(button("Change time and rules")).toBeUndefined();
  expect([...container.querySelectorAll("a")].find((link) => link.textContent === "AI crew › Autonomy").getAttribute("href")).toBe("/app/w/w1/agents/autonomy");
  await act(async () => button("Connect Sarvam").click());
  expect(document.querySelector('[data-testid="voice-setup"]').getAttribute("data-choice")).toBe("dedicated");
  await act(async () => button("Connect Plivo").click());
  expect(document.querySelector('[data-testid="voice-setup"]')).toBeNull();
  expect(document.querySelector('[data-testid="providers"]').getAttribute("data-provider")).toBe("plivo");
  expect(document.querySelector('[data-testid="plivo-agents"]').getAttribute("data-base")).toBe("/workspaces/w1/crm");   // Plivo agents live here, not in CRM setup
  // Inbound calls are a step inside the Sarvam set-up, not a second button to the same panel.
  expect(button("Set up inbound calls")).toBeUndefined();
  expect(container.textContent).toContain("Letting leads call the agent back is a step inside this set-up.");
  await act(async () => button("Manage voice agent").click());
  expect(document.querySelector('[data-testid="voice-setup"]').getAttribute("data-choice")).toBe("");
  await act(async () => button("Manage").click());
  expect(document.querySelector('[data-testid="connectors"]')).not.toBeNull();
  expect(document.querySelector('[data-testid="sms"]')).not.toBeNull();
});

test("connects the phone that calls the AI Manager", async () => {
  await act(async () => root.render(<SettingsVoice />));
  await flush();
  await act(async () => button("Set up").click());
  const input = document.querySelector('[role="dialog"] input[placeholder="+919876543210"]');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, " +919876543210 "); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => button("Connect phone").click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/ai-manager/voice/workspaces/w1/connection", { caller_phone: "+919876543210" });
  expect(container.textContent).toContain("Connected to Website leads.");
});

test("a workspace with its own agent shows it as active", async () => {
  mockAgent = { loading: false, active_type: "dedicated", calling_enabled: true, dedicated: { agent_name: "Priya", calling_number: "+911234" }, profile: { business_name: "Ayurooms" } };
  await act(async () => root.render(<SettingsVoice />));
  await flush();
  expect(container.querySelector(".st-active").textContent).toContain("PriyaCalls as Ayurooms · from +911234 · billed by your providerActive");
});

test("the AI Manager phone line is not shown where Arevei has not switched it on", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/connection") ? { connected: false, caller_phone: "", service_enabled: false } : DATA[url] }));
  await act(async () => root.render(<SettingsVoice />));
  await flush();
  expect(container.textContent).not.toContain("Call your AI Manager");
  expect(button("Set up")).toBeUndefined();
});
