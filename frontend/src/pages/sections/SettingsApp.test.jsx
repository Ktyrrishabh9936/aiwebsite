import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsApp from "./SettingsApp";
import api from "../../lib/api";

const mockSetWs = jest.fn();
const WS = { id: "w1", name: "Website leads", public_key: "pk_live_123", allowed_blog_origins: ["https://a.example"] };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: WS, setWs: mockSetWs, refresh: jest.fn() }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Sarah Mitchell", email: "sarah@example.com" } }) }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../components/InstallAppButton", () => () => <button type="button">Install app</button>);
jest.mock("../../components/PushNotificationSettings", () => () => <div data-testid="push" />);
jest.mock("../../components/TimezoneSettings", () => () => <div data-testid="timezone" />);

let root, container;
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.patch.mockResolvedValue({ data: WS }); api.post.mockResolvedValue({ data: { ...WS, public_key: "pk_live_456" } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("app and alerts holds phone install, alerts, timezone and the account", async () => {
  await act(async () => root.render(<SettingsApp />));
  expect(container.querySelector('[aria-label="Settings sections"] [aria-current="page"]').textContent).toBe("App & alerts");
  expect(container.textContent).toContain("Install on your phone");
  expect(button("Install app")).toBeTruthy();
  expect(container.querySelector('[data-testid="push"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="timezone"]')).not.toBeNull();
  expect(container.querySelector(".st-info").textContent).toBe("NameSarah MitchellEmailsarah@example.comRoleOwner");
  expect(container.textContent).not.toContain("mobile app preview");
  expect([...container.querySelectorAll('[aria-label="Settings sections"] a')].map((link) => link.textContent)).not.toContain("Developer");
});
