import React, { act } from "react";
import { createRoot } from "react-dom/client";
import AdminCoupons, { compactMoney } from "./AdminCoupons";
import api from "../lib/api";
import { useAuth } from "../context/AuthContext";

jest.mock("react-router-dom", () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../context/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), put: jest.fn() } }));

const COUPONS = { coupons: [
  { code: "PARTNER20", kind: "percent", value: 20, plans: ["growth"], months: 3, partner: "Kavya Iyer", used: 14, max_uses: 50, expires_at: "2027-03-31T23:59:59+00:00", countries: [], status: "active" },
  { code: "DIWALI25", kind: "percent", value: 25, plans: [], months: 2, partner: "", used: 40, max_uses: 40, expires_at: "2026-11-05T23:59:59+00:00", countries: ["IN"], status: "ended" },
], stats: { active: 1, redemptions_this_month: 61, partner_signups: 20, discount_given: { INR: 190000 } } };
const REGIONS = { regions: [{ code: "IN", name: "India" }, { code: "US", name: "United States" }, { code: "OLD", name: "Old", active: false }] };

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const type = (input, value) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  useAuth.mockReturnValue({ user: { role: "admin" } });
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/coupons") ? COUPONS : REGIONS }));
  api.put.mockResolvedValue({ data: {} });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("lists coupons with their totals and creates a new one for chosen regions", async () => {
  await act(async () => root.render(<AdminCoupons />));
  await flush();
  expect([...container.querySelectorAll(".ac-stats p + p")].map((node) => node.textContent)).toEqual(["1", "61", "20", "₹1.9L"]);
  const rows = [...container.querySelectorAll("tbody tr")].map((row) => row.textContent);
  expect(rows[0]).toBe("PARTNER2020% offGrowth3 monthsKavya Iyer (partner)14 / 5031 Mar 2027Active");
  expect(rows[1]).toBe("DIWALI2525% offAll paid2 monthsSalesMars offer · IN40 / 405 Nov 2026Ended");
  expect(container.querySelector('[aria-current="page"]').textContent).toBe("Coupons & offers");
  expect(container.textContent).not.toContain("Old");

  const form = container.querySelector('form[aria-label="New coupon"]');
  type(form.querySelector('input[placeholder="AGENCY30"]'), "agency30");
  type(form.querySelector('input[placeholder="30%"]'), "30%");
  await act(async () => [...form.querySelectorAll(".ac-countries label")].find((label) => label.textContent === "United States").querySelector("input").click());
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.put).toHaveBeenCalledWith("/plans/admin/coupons", { code: "agency30", kind: "percent", value: 30, months: 1, plans: [], partner: "", max_uses: null, expires_at: null, countries: ["US"], active: true });
  expect(container.textContent).toContain("AGENCY30 is live.");
});

test("a coupon opens for editing, and people who are not Arevei admins see nothing", async () => {
  await act(async () => root.render(<AdminCoupons />));
  await flush();
  await act(async () => container.querySelector('[aria-label="Edit PARTNER20"]').click());
  const form = container.querySelector('form[aria-label="Edit coupon"]');
  expect(form.querySelector('input[placeholder="30%"]').value).toBe("20%");
  expect(form.textContent).toContain("Save coupon");
  expect(compactMoney("INR", 190000)).toBe("₹1.9L");
  expect(compactMoney("USD", 2500)).toBe("$2.5K");

  act(() => root.unmount()); root = createRoot(container); api.get.mockClear();
  useAuth.mockReturnValue({ user: { role: "user" } });
  await act(async () => root.render(<AdminCoupons />));
  await flush();
  expect(container.textContent).toContain("for the SalesMars team only");
  expect(api.get).not.toHaveBeenCalled();
});
