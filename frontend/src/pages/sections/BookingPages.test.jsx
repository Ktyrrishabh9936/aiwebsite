import React, { act } from "react";
import { createRoot } from "react-dom/client";
import BookingPages from "./BookingPages";
import api from "../../lib/api";

jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1" } }), Link: ({ to, children }) => <a href={to}>{children}</a> }), { virtual: true });
jest.mock("../../components/landingForms/InstallPanel", () => ({ __esModule: true, apiBase: () => "https://api.test" }));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

let root, container, calendar;
const page = { id: "b1", name: "Intro call", page_key: "bk_1", status: "paused", duration_minutes: 30, days: [0, 1], hours: { start: "10:00", end: "18:00" }, timezone: "Asia/Kolkata",
  buffer_minutes: 0, min_notice_hours: 4, max_days_ahead: 30, questions: { email_required: false, note_enabled: true, note_label: "x", custom: [] },
  appearance: { title: "Book", description: "", mode: "auto", accent: "#FF5A1F", radius: "rounded", font: "inherit" }, defaults: { source_label: "Meeting booking", tags: [], trigger_ai_call: false }, stats: {} };
const flush = () => act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); await new Promise((done) => setTimeout(done, 0)); });
const button = (text) => [...document.querySelectorAll("button")].find((node) => node.textContent === text);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  calendar = false;
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/connectors")
    ? { calendar: { google: calendar }, google: { services: calendar ? ["calendar"] : [], account_email: calendar ? "owner@example.com" : "" } }
    : { items: [page], calendar_connected: calendar } }));
  api.post.mockResolvedValue({ data: { url: "https://accounts.google.com/x" } });
  window.open = jest.fn(() => ({}));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

test("a new page asks for Google Calendar first and keeps the rest locked", async () => {
  await act(async () => root.render(<BookingPages />)); await flush();
  expect(button("Switch on").disabled).toBe(true);
  await act(async () => button("New booking page").click()); await flush();
  expect(document.body.textContent).toContain("First, connect Google Calendar");
  expect(button("Create page").disabled).toBe(true);
  expect(document.querySelector(".locked")).toBeTruthy();
  await act(async () => button("Connect").click()); await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/connectors/google/start", { services: ["calendar"] });
  expect(window.open).toHaveBeenCalled();

  calendar = true;
  await act(async () => window.dispatchEvent(new MessageEvent("message", { data: { type: "CONNECTOR_CONNECTED" } }))); await flush();
  expect(document.body.textContent).toContain("Google Calendar connected");
  expect(document.querySelector(".locked")).toBeNull();
  expect(button("Create page").disabled).toBe(false);
  expect(button("Switch on").disabled).toBe(false);
});

test("extra settings sit under More options and there are no colour code inputs", async () => {
  calendar = true;
  await act(async () => root.render(<BookingPages />)); await flush();
  await act(async () => button("Edit").click()); await flush();
  const more = document.querySelector("details.mo");
  expect(more.open).toBe(false);
  expect(more.textContent).toContain("Minimum notice");
  expect(document.querySelector('.md-box input[type="color"]')).toBeNull();
});
