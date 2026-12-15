import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsBilling from "./SettingsBilling";
import api from "../../lib/api";
import { openBillingPortal } from "../../lib/checkout";

let mockWs = { id: "w1", name: "Website leads" };
let mockUser = { name: "Sarah" };
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: mockWs }), Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock("../../lib/checkout", () => ({ ...jest.requireActual("../../lib/checkout"), openBillingPortal: jest.fn(() => Promise.resolve()) }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: mockUser }) }));

const SUB = { id: "sub_1", status: "active", status_text: "Active", tone: "ok", plan: "growth_pro", plan_name: "Growth Pro", started_at: "2026-12-12T10:52:12+00:00",
  period_start: "2026-12-12T10:52:12+00:00", period_end: "2027-01-12T10:52:23+00:00", cancel_at_period_end: false, auto_renew: true,
  amount: { total: 17700, tax: 2700, subtotal: 15000, currency: "INR" }, coupon: null, can_manage: true };
const BILLING = { payments_enabled: true, plan: { id: "growth_pro", name: "Growth Pro" }, subscription: SUB, granted: null,
  payment_method: { kind: "card", brand: "visa", last4: "1450", label: "Visa •••• 1450" },
  billing: { name: "Vinay S", email: "owner@example.com", country: "IN", zipcode: "560001" },
  payments: [{ payment_id: "pay_1", date: "2026-12-12T10:52:12+00:00", description: "Growth Pro · 12 Dec – 12 Jan", plan: "growth_pro", total: 17700, tax: 2700, subtotal: 15000,
    currency: "INR", status: "paid", status_text: "Paid", method_label: "Visa •••• 1450", error: "", invoice: true },
  { payment_id: "pay_0", date: "2026-12-11T10:00:00+00:00", description: "Growth Pro", plan: "growth_pro", total: 17700, tax: 2700, subtotal: 15000,
    currency: "INR", status: "failed", status_text: "Failed", method_label: "UPI", error: "Payment declined by the bank", invoice: false }] };

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...document.querySelectorAll("button")].find((node) => node.textContent.trim() === text);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); mockWs = { id: "w1", name: "Website leads" }; mockUser = { name: "Sarah" }; });

test("billing shows the subscription, payment method, details and every payment with its status", async () => {
  api.get.mockResolvedValue({ data: BILLING });
  await act(async () => root.render(<SettingsBilling />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/plans/billing");
  expect(document.querySelector('[aria-label="Settings sections"] [aria-current="page"]').textContent).toBe("Billing");
  const sub = container.querySelector('[aria-label="Subscription"]');
  expect(sub.textContent).toContain("Growth Pro");
  expect(sub.querySelector(".st-pill").textContent).toBe("Active");
  expect(sub.textContent).toContain("₹17,700 / month, incl. ₹2,700 tax");
  expect(sub.textContent).toContain("Next charge12 January 2027");
  expect(container.textContent).toContain("Visa •••• 1450");
  expect(container.textContent).toContain("CountryIndia");
  const rows = [...container.querySelectorAll(".sb-table tbody tr")].map((row) => row.textContent);
  expect(rows).toEqual(["12 Dec 2026Growth Pro · 12 Dec – 12 JanVisa •••• 1450₹17,700incl. ₹2,700 taxPaidInvoice",
    "11 Dec 2026Growth ProPayment declined by the bankUPI₹17,700incl. ₹2,700 taxFailed—"]);
  openBillingPortal.mockResolvedValue();
  await act(async () => button("Update payment method").click());
  expect(openBillingPortal).toHaveBeenCalled();
});

test("cancelling asks first, then shows the plan ends on the paid date; resume turns renewal back on", async () => {
  api.get.mockResolvedValue({ data: BILLING });
  const cancelled = { ...BILLING, subscription: { ...SUB, cancel_at_period_end: true, auto_renew: false, status_text: "Cancels on 12 Jan 2027", tone: "warn" } };
  api.post.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/cancel") ? cancelled : BILLING }));
  await act(async () => root.render(<SettingsBilling />));
  await flush();
  await act(async () => button("Cancel subscription").click());
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("stays on until 12 January 2027");
  expect(dialog.textContent).toContain("Your leads, pipeline and settings stay.");
  expect(api.post).not.toHaveBeenCalled();
  await act(async () => [...dialog.querySelectorAll("button")].find((node) => node.textContent === "Cancel subscription").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/plans/subscription/cancel", {});
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(container.textContent).toContain("Cancels on 12 Jan 2027");
  expect(container.textContent).toContain("Plan ends12 January 2027");
  await act(async () => button("Resume subscription").click());
  await flush();
  expect(api.post).toHaveBeenLastCalledWith("/plans/subscription/resume", {});
  expect(button("Cancel subscription")).toBeTruthy();
});

test("free accounts see an empty state and no payments; members are told the owner manages billing", async () => {
  api.get.mockResolvedValue({ data: { ...BILLING, plan: { id: "free", name: "Free" }, subscription: null, payment_method: null, payments: [], billing: { name: "Sarah", email: "s@example.com", country: "IN", zipcode: "" } } });
  await act(async () => root.render(<SettingsBilling />));
  await flush();
  expect(container.textContent).toContain("You’re on the Free plan");
  expect([...container.querySelectorAll("a")].find((node) => node.textContent === "Choose a plan").getAttribute("href")).toBe("/app/plans?ws=w1");
  expect(container.textContent).toContain("No payments yet.");
  expect(container.textContent).toContain("No payment method on file yet.");
  act(() => root.unmount());
  jest.clearAllMocks();
  mockWs = { id: "w1", name: "Website leads", access_role: "sales_agent" };
  root = createRoot(container);
  await act(async () => root.render(<SettingsBilling />));
  await flush();
  expect(api.get).not.toHaveBeenCalled();
  expect(container.textContent).toContain("managed by the owner of this workspace");
});
