import React, { act } from "react";
import { createRoot } from "react-dom/client";
import AdminPricing from "./AdminPricing";
import api from "../lib/api";

jest.mock("react-router-dom", () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { role: "admin" } }) }));
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), put: jest.fn() } }));

const IN = { code: "IN", name: "India", currency: "INR", symbol: "₹", growth: 5000, growth_pro: 15000, tax_rate: 18, tax_name: "GST", multiplier: 1, setup: "₹78K / ₹45K / ₹25K", countries: ["IN"], active: true };
const US = { code: "US", name: "United States", currency: "USD", symbol: "$", growth: 169, growth_pro: 499, tax_rate: 0, tax_name: "", multiplier: 3, setup: "", countries: ["US"], active: true };
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const type = (input, value) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockResolvedValue({ data: { regions: [IN, US], payments_enabled: true } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("regions show in the admin layout and a new price is saved from the edit form", async () => {
  await act(async () => root.render(<AdminPricing />));
  await flush();
  expect(container.querySelector('[aria-label="Admin"] [aria-current="page"]').textContent).toBe("Region pricing");
  expect([...container.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["Region", "Currency", "× India", "Growth / month", "Growth Pro / month", "Tax", "Setup (internal)", "Edit"]);
  const rows = [...container.querySelectorAll("tbody tr")].map((row) => row.textContent);
  expect(rows[0]).toBe("India₹ INR1×₹5,000₹15,000+18% GST₹78K / ₹45K / ₹25KEdit");
  expect(rows[1]).toBe("United States$ USD3×$169$499NoneQuoteEdit");

  await act(async () => container.querySelector('[aria-label="Edit United States"]').click());
  const form = container.querySelector('[role="dialog"]');
  const growth = [...form.querySelectorAll("label")].find((label) => label.textContent.startsWith("Growth / month")).querySelector("input");
  type(growth, "179");
  api.put.mockResolvedValue({ data: { regions: [IN, { ...US, growth: 179 }], payments_enabled: true } });
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.put).toHaveBeenCalledWith("/plans/admin/regions", expect.objectContaining({ code: "US", growth: 179, growth_pro: 499, countries: ["US"], setup: "" }));
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.textContent).toContain("$179");
});
