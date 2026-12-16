import React, { act } from "react";
import { createRoot } from "react-dom/client";
import WebsiteChat from "./WebsiteChat";
import api from "../lib/api";

jest.mock("react-router-dom", () => ({ useParams: () => ({ key: "wc_test" }), useSearchParams: () => [new URLSearchParams("embed=1&parent=https://studio.com&utm_source=ads")] }), { virtual: true });
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => (typeof value === "string" ? value : ""), default: { get: jest.fn(), post: jest.fn() } }));

const CONFIG = { name: "Site chat", status: "active", business: "Studio", voice_enabled: true, call_me_enabled: true, booking_enabled: true, default_country: "IN",
  countries: [{ iso: "IN", name: "India", dial: "+91" }], appearance: { title: "Talk to Studio", greeting: "Hello! Ask me anything.", accent: "#4f46e5", position: "right", theme: "light" } };

let root, container;
const flush = () => act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); await new Promise((done) => setTimeout(done, 0)); });
const type = (input, value) => act(() => { const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; setter.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
const button = (label) => [...container.querySelectorAll("button")].find((node) => node.getAttribute("aria-label") === label || node.textContent.trim() === label);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockResolvedValue({ data: CONFIG });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("shows the greeting and Powered by SalesMars, sends a message and books a time from the buttons", async () => {
  api.post
    .mockResolvedValueOnce({ data: { reply: "I have Thu 10:00 AM or 10:30 AM.", slots: [{ start: "2026-12-17T04:30:00+00:00", label: "Thu 17 Dec, 10:00 AM" }, { start: "2026-12-17T05:00:00+00:00", label: "Thu 17 Dec, 10:30 AM" }], lead_saved: false } })
    .mockResolvedValueOnce({ data: { reply: "Booked!", slots: [], booked: { start: "2026-12-17T05:00:00+00:00", end: "2026-12-17T05:30:00+00:00", meeting_link: "https://meet.google.com/x" }, lead_saved: true } });
  act(() => root.render(<WebsiteChat />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/public/chat/wc_test", { params: { parent: "https://studio.com" } });
  expect(container.textContent).toContain("Talk to Studio");
  expect(container.textContent).toContain("Hello! Ask me anything.");
  expect(container.textContent).toContain("Powered by SalesMars");
  expect(container.querySelector(".wc-powered a").getAttribute("href")).toBe("https://salesmars.si");

  type(container.querySelector('input[aria-label="Message"]'), "Can we meet Thursday?");
  await act(async () => container.querySelector(".wc-form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  const [url, body] = api.post.mock.calls[0];
  expect(url).toBe("/public/chat/wc_test/message");
  expect(body).toMatchObject({ message: "Can we meet Thursday?", parent: "https://studio.com", utm: { utm_source: "ads" } });
  expect(body.session_id).toMatch(/^[A-Za-z0-9-]{8,}$/);
  const chips = [...container.querySelectorAll(".wc-chip")];
  expect(chips.map((chip) => chip.textContent)).toEqual(["Thu 17 Dec, 10:00 AM", "Thu 17 Dec, 10:30 AM"]);

  await act(async () => chips[1].click());
  await flush();
  expect(api.post.mock.calls[1][1].message).toBe("Book Thu 17 Dec, 10:30 AM");
  expect(container.querySelector(".wc-booked").textContent).toContain("Meeting booked");
  expect(container.querySelector(".wc-booked a").getAttribute("href")).toBe("https://meet.google.com/x");
  expect(container.querySelectorAll(".wc-chip")).toHaveLength(0);
  // The conversation survives moving to another page of the website.
  expect(JSON.parse(localStorage.getItem("salesmars_chat_wc_test")).messages).toHaveLength(4);
});

test("Call me now asks for name and phone and shows the honest result", async () => {
  api.post.mockResolvedValueOnce({ data: { ok: false, message: "We could not start the call right now. The team has your number and will call you back soon." } });
  act(() => root.render(<WebsiteChat />));
  await flush();
  await act(async () => button("Call me now").click());
  const form = container.querySelector('form[aria-label="Call me now"]');
  type(form.querySelector('input[aria-label="Your name"]'), "Asha");
  type(form.querySelector('input[aria-label="Phone number"]'), "9876543210");
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post.mock.calls[0][0]).toBe("/public/chat/wc_test/call-me");
  expect(api.post.mock.calls[0][1]).toMatchObject({ name: "Asha", phone: "9876543210", country_code: "IN" });
  expect(container.textContent).toContain("will call you back soon");
  expect(container.querySelector('form[aria-label="Call me now"]')).toBeNull();
});

test("a switched-off chat says so and has no message box", async () => {
  api.get.mockResolvedValue({ data: { ...CONFIG, status: "paused" } });
  act(() => root.render(<WebsiteChat />));
  await flush();
  expect(container.textContent).toContain("This chat is not available right now.");
  expect(container.querySelector('input[aria-label="Message"]')).toBeNull();
});
