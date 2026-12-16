import React, { act } from "react";
import { createRoot } from "react-dom/client";
import BookMeeting from "./BookMeeting";
import api from "../lib/api";

jest.mock("react-router-dom", () => ({ useParams: () => ({ key: "bk_test" }), useSearchParams: () => [new URLSearchParams("utm_source=ads")] }), { virtual: true });
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => (typeof value === "string" ? value : ""), default: { get: jest.fn(), post: jest.fn() } }));

// Two free times on a day two days from now (whatever today is), and the calendar day they fall on here.
const DAY = new Date(Date.now() + 2 * 86400000);
const at = (h, m) => new Date(Date.UTC(DAY.getUTCFullYear(), DAY.getUTCMonth(), DAY.getUTCDate(), h, m)).toISOString();
const SLOTS = [at(10, 0), at(10, 30)];
const DAY_NUMBER = String(Number(new Intl.DateTimeFormat("en-CA", { day: "2-digit" }).format(new Date(SLOTS[0]))));
const CONFIG = { name: "Intro call", status: "active", business: "Studio", duration_minutes: 30, timezone: "UTC", max_days_ahead: 60, min_notice_hours: 0,
  days: [0, 1, 2, 3, 4], default_country: "IN", countries: [{ iso: "IN", name: "India", dial: "+91" }],
  questions: { email_required: false, note_enabled: true, note_label: "Topic", custom: [] }, appearance: { title: "Book a call", description: "", accent: "#FF5A1F", theme: "light" } };

let root, container;
const flush = () => act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); await new Promise((done) => setTimeout(done, 0)); });
const button = (match) => [...container.querySelectorAll("button")].find((node) => match(node));
const type = (input, value) => act(() => { const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; setter.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/slots") ? { slots: SLOTS, timezone: "UTC" } : CONFIG }));
  api.post.mockResolvedValue({ data: { ok: true, start: SLOTS[1], end: at(11, 0), meeting_link: "https://meet.google.com/x", duration_minutes: 30 } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("a visitor picks a free day and time, fills in the details and is booked", async () => {
  act(() => root.render(<BookMeeting />));
  await flush();
  expect(container.textContent).toContain("Book a call");
  expect(container.textContent).toContain("Powered by SalesMars");
  const day = button((node) => node.classList.contains("bk-day") && node.textContent === DAY_NUMBER);
  expect(day.disabled).toBe(false);
  expect(container.querySelectorAll(".bk-day[data-open]")).toHaveLength(1);
  act(() => day.click());
  const slot = [...container.querySelectorAll(".bk-slot")];
  expect(slot).toHaveLength(2);
  act(() => slot[1].click());
  type(container.querySelector('input[autocomplete="name"]'), "Asha Rao");
  type(container.querySelector('input[type="tel"]'), "9876543210");
  await act(async () => { container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await flush();
  expect(api.post).toHaveBeenCalledWith("/public/booking/bk_test/book", expect.objectContaining({
    name: "Asha Rao", phone: "9876543210", country_code: "IN", start: SLOTS[1], utm: { utm_source: "ads" } }));
  expect(container.textContent).toContain("You're booked");
  expect(container.querySelector('a[href="https://meet.google.com/x"]')).not.toBeNull();
});

test("Book by chat shows the chat panel and says when chat booking is not ready", async () => {
  api.post.mockRejectedValueOnce({ response: { status: 503, data: { detail: "Chat booking is being set up" } } });
  act(() => root.render(<BookMeeting />));
  await flush();
  act(() => button((node) => node.textContent.includes("Book by chat")).click());
  type(container.querySelector('input[aria-label="Message"]'), "Tomorrow at 4?");
  await act(async () => { container.querySelector(".bk-chat-form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await flush();
  expect(api.post).toHaveBeenCalledWith("/public/booking/bk_test/chat", expect.objectContaining({ message: "Tomorrow at 4?" }));
  expect(container.textContent).toContain("Booking by chat is not available yet");
});
