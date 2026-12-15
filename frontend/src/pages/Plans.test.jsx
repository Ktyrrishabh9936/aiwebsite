import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Plans from "./Plans";
import api from "../lib/api";

let mockQuery = "ws=w1";
jest.mock("react-router-dom", () => ({ useSearchParams: () => [new URLSearchParams(mockQuery), jest.fn()], Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => (typeof value === "string" ? value : value?.message || "error"), default: { get: jest.fn(), post: jest.fn(), delete: jest.fn() } }));

const REGION = { code: "IN", name: "India", currency: "INR", symbol: "₹", zone: "IST", tax_rate: 18, tax_name: "GST" };
const ADDONS = [["leads_100", "growth", "+100 leads", 300], ["leads_200", "growth", "+200 leads", 450], ["member_1", "growth", "+1 team member", 500], ["member_3", "growth", "+3 team members", 1100],
  ["member_2", "growth_pro", "+2 team members", 1300], ["member_5", "growth_pro", "+5 team members", 1700]].map(([id, plan, label, price]) => ({ id, plan, label, price }));
const state = (extra = {}) => ({
  region: REGION, addons: ADDONS, extra_lead_price: 2, billing_country: "IN", grace_days: 15, payments_enabled: false, coupon: null, invoices: [], grace: null,
  plans: [{ id: "free", name: "Free", price: 0 }, { id: "growth", name: "Growth", price: 5000 }, { id: "growth_pro", name: "Growth Pro", price: 15000 }],
  current: { plan: "free", name: "Free", price: 0, period_end: null, addons: [] }, limits: { leads: null, team: 1, workspaces: 1 }, usage: { leads: 3, team: 1, workspaces: 1 },
  trial: { status: "active", calls_total: 5, calls_used: 2, calls_left: 3, days_left: 9 }, ...extra,
});

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.includes(text));
const serve = (plans) => api.get.mockImplementation((url) => Promise.resolve({ data: url === "/workspaces" ? [{ id: "w1", name: "Main campaign", access_role: "owner" }] : plans }));

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); localStorage.clear(); mockQuery = "ws=w1"; });

test("shows the trial calls left, India prices with GST and the plan after trial", async () => {
  serve(state());
  await act(async () => root.render(<Plans />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/plans", { params: { workspace_id: "w1" } });
  expect(container.textContent).toContain("Free trial · 3 of 5 AI calls left");
  expect(container.querySelector('[aria-label="2 of 5 calls used"]').querySelectorAll("[data-used]").length).toBe(2);
  expect(container.textContent).toContain("₹5,000 / month + 18% GST");
  expect(container.textContent).toContain("₹15,000 / month + 18% GST");
  expect(container.textContent).toContain("+3 members ₹1,100/month");
  expect(button("Your plan after trial").disabled).toBe(true);
  expect(container.textContent).toContain("India · ₹ · IST");
});

test("when online payment is off, choosing a plan offers a request to Arevei", async () => {
  serve(state());
  api.post.mockImplementation((url) => url === "/plans/checkout"
    ? Promise.reject({ response: { data: { detail: { code: "payments_unavailable", message: "Online payment is not switched on yet." } } } })
    : Promise.resolve({ data: { ok: true } }));
  await act(async () => root.render(<Plans />));
  await flush();
  await act(async () => button("Choose Growth Pro").click());
  await flush();
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("Confirm your billing country");
  expect(dialog.querySelector("[data-total]").textContent).toBe("Every month₹17,700");
  expect(dialog.textContent).toContain("renews by itself every month until you cancel");
  expect(api.post).not.toHaveBeenCalled();
  await act(async () => dialog.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post).toHaveBeenCalledWith("/plans/checkout", { plan: "growth_pro", country: "IN" });
  expect(container.textContent).toContain("Online payment is not switched on yet.");
  await act(async () => button("Send request").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/plans/requests", { kind: "upgrade", plan: "growth_pro", workspace_id: "w1" });
  expect(container.textContent).toContain("Request sent.");
});

test("a coupon is applied and a wrong code shows why", async () => {
  serve(state());
  api.post.mockRejectedValueOnce({ response: { data: { detail: "That code is not valid" } } }).mockResolvedValueOnce({ data: {} });
  await act(async () => root.render(<Plans />));
  await flush();
  const input = container.querySelector('input[placeholder="Enter code"]');
  const type = (value) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
  type("nope");
  await act(async () => input.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(container.querySelector('[role="alert"]').textContent).toBe("That code is not valid");
  serve(state({ coupon: { code: "PARTNER20", label: "20% off Growth for 3 months" } }));
  type("partner20");
  await act(async () => input.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post).toHaveBeenLastCalledWith("/plans/coupon", { code: "partner20" });
  expect(container.textContent).toContain("✓ PARTNER20 applied · 20% off Growth for 3 months");
});

test("reaching the lead limit opens the grace-period prompt with add-ons for the plan", async () => {
  serve(state({ current: { plan: "growth", name: "Growth", price: 5000, period_end: "2027-01-01T00:00:00+00:00", addons: [] }, trial: null,
    limits: { leads: 500, team: 3, workspaces: 1 }, usage: { leads: 500, team: 2, workspaces: 1 }, grace: { until: "2026-12-17T10:00:00+00:00", days: 15, active: true } }));
  await act(async () => root.render(<Plans />));
  await flush();
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("You’ve reached 500 leads this month");
  expect(dialog.textContent).toContain("15-day grace period");
  expect([...dialog.querySelectorAll("label b")].map((node) => node.textContent)).toEqual(["Add 200 leads", "Add 100 leads", "Upgrade to Growth Pro"]);
  expect(container.textContent).toContain("Growth · ₹5,000/month + 18% GST");
  await act(async () => button("Remind me later").click());
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});

test("a pending coupon shows its discount at checkout and can be removed", async () => {
  const coupon = { code: "PARTNER20", label: "20% off Growth for 3 months", percent: 20, plans: ["growth"], pending: true };
  serve(state({ coupon }));
  api.delete.mockResolvedValue({ data: state() });
  await act(async () => root.render(<Plans />));
  await flush();
  await act(async () => button("Choose Growth").click());
  await flush();
  let dialog = container.querySelector('[role="dialog"]');
  expect(dialog.querySelector("[data-discount]").textContent).toBe("Code PARTNER20 · 20% off−₹1,000");
  expect(dialog.querySelector("[data-total]").textContent).toBe("First payment₹4,720");
  await act(async () => button("Cancel").click());
  await act(async () => button("Choose Growth Pro").click());
  await flush();
  dialog = container.querySelector('[role="dialog"]');
  expect(dialog.querySelector("[data-discount]")).toBeNull();
  expect(dialog.querySelector("[data-total]").textContent).toBe("Every month₹17,700");
  await act(async () => button("Cancel").click());
  await act(async () => button("Remove").click());
  await flush();
  expect(api.delete).toHaveBeenCalledWith("/plans/coupon");
  expect(container.textContent).not.toContain("PARTNER20 applied");
});

test("back from the payment page, a paid charge shows a receipt with a link to billing", async () => {
  mockQuery = "ws=w1&subscription_id=sub_1&status=active";
  const paid = state({ current: { plan: "growth_pro", name: "Growth Pro", price: 15000, period_end: "2027-01-12T00:00:00+00:00", addons: [] }, trial: null,
    subscription: { status: "active", auto_renew: true, can_manage: true },
    last_payment: { payment_id: "pay_1", status: "paid", total: 17700, tax: 2700, currency: "INR", description: "Growth Pro · 12 Dec – 12 Jan" } });
  serve(state());
  api.post.mockResolvedValue({ data: paid });
  await act(async () => root.render(<Plans />));
  await flush();
  expect(api.post).toHaveBeenCalledWith("/plans/dodo/sync", { subscription_id: "sub_1" });
  expect(container.textContent).toContain("Payment received · ₹17,700 for Growth Pro.");
  const link = [...container.querySelectorAll("a")].find((node) => node.textContent === "View billing and invoices");
  expect(link.getAttribute("href")).toBe("/app/w/w1/settings/billing");
});

test("back from the payment page, a failed charge says why", async () => {
  mockQuery = "ws=w1&subscription_id=sub_1&status=failed";
  serve(state());
  api.post.mockResolvedValue({ data: state({ last_payment: { payment_id: "pay_2", status: "failed", error: "Card declined", total: 5900, currency: "INR" } }) });
  await act(async () => root.render(<Plans />));
  await flush();
  expect(container.querySelector('[role="alert"]').textContent).toContain("The payment did not go through: Card declined.");
});
