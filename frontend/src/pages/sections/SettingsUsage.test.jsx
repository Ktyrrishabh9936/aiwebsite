import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsUsage from "./SettingsUsage";
import Workspaces from "./Workspaces";
import api from "../../lib/api";
import { startCheckout } from "../../lib/checkout";

const mockNavigate = jest.fn();
const mockSetWs = jest.fn();
const WS = { id: "w1", name: "Website leads", currency: "INR", website_url: "https://northlight.studio/", model_id: "m", modules: { agency: true, real_estate: false } };
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate, useSearchParams: () => [new URLSearchParams(), jest.fn()], useOutletContext: () => ({ ws: WS, setWs: mockSetWs, refresh: jest.fn() }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("../../lib/checkout", () => ({ startCheckout: jest.fn(), openBillingPortal: jest.fn(), money: (region, value) => `${region?.symbol || ""}${Number(value).toLocaleString("en-IN")}`, moneyIn: (currency, value) => `₹${Number(value).toLocaleString("en-IN")}` }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Sarah Mitchell" } }) }));
jest.mock("../../components/AIUsageDashboard", () => () => <div data-testid="ai-usage" />);
jest.mock("../../components/BillingDashboard", () => () => <div data-testid="credit" />);

const PLAN = { region: { code: "IN", name: "India", symbol: "₹", tax_rate: 18, tax_name: "GST" }, grace_days: 15, billing_country: "IN",
  current: { plan: "growth", name: "Growth", price: 5000, period_end: "2027-01-01T00:00:00+00:00" }, subscription: { status: "active", auto_renew: true, can_manage: true },
  limits: { leads: 500, team: 3, workspaces: 1 }, usage: { leads: 412, team: 2, workspaces: 1 }, trial: null,
  ai_credits: { used: 8200, limit: 10000, left: 1800, percent: 82, state: "low", tokens_per_credit: 1000, enforced: false, resets_on: "2027-01-01" },
  addons: [{ id: "leads_100", plan: "growth", label: "+100 leads", price: 300 }, { id: "member_5", plan: "growth_pro", label: "+5 team members", price: 1700 }],
  invoices: [{ number: "pay_1", payment_id: "pay_1", date: "2026-12-01T05:00:00+00:00", description: "Growth · December", amount: 5000, currency: "INR" }] };
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...document.querySelectorAll("button")].find((node) => node.textContent.trim() === text);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url === "/plans" ? PLAN : url === "/workspaces" ? [WS, { id: "w2", name: "Partner referrals", access_role: "sales_agent" }]
    : { monthly_credit_usd: "100", estimated_usage_usd: "61", estimate_complete: true } }));
  api.patch.mockResolvedValue({ data: { ...WS, modules: { agency: true, real_estate: true } } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("plan and usage shows the plan, this month's meters, add-ons for the plan and invoices", async () => {
  startCheckout.mockResolvedValue({ status: "active", plan: { ...PLAN, limits: { ...PLAN.limits, leads: 600 } } });
  await act(async () => root.render(<SettingsUsage />));
  await flush();
  expect(document.querySelector('[aria-label="Settings sections"] [aria-current="page"]').textContent).toBe("Plan & usage");
  expect(document.querySelector('[data-testid="ai-usage"]')).not.toBeNull();
  expect(document.querySelector('[data-testid="credit"]')).not.toBeNull();
  const text = container.textContent;
  expect(text).toContain("CURRENT PLANGrowth · ₹5,000/month + GSTRenews 1 January · India pricing");
  expect(text).toContain("Leads412 of 500");
  expect(text).toContain("82% used. Over 500, you get a 15-day grace period");
  expect(document.querySelector('[aria-label="Leads"]').getAttribute("aria-valuenow")).toBe("82");
  // Both bars are past 80%, so both are amber; the credit note says plainly that nothing is charged.
  expect(document.querySelector('[aria-label="Leads"]').hasAttribute("data-over")).toBe(true);
  expect(text).toContain("AI credits8,200 of 10,00082% used. Nothing stops when they run out: extra use is not charged yet.");
  expect(text).toContain("reset on 1 January");
  expect(document.querySelector('[aria-label="AI credits"]').getAttribute("aria-valuenow")).toBe("82");
  expect(text).toContain("+100 leads₹300/month + GST");
  expect(text).not.toContain("+5 team members");
  expect(text).toContain("Recent paymentsAll payments and invoices1 Dec 2026Growth · December₹5,000GST invoice");
  expect([...document.querySelectorAll("a")].find((link) => link.textContent === "Manage billing").getAttribute("href")).toBe("/app/w/w1/settings/billing");
  const contact = [...document.querySelectorAll("a")].find((link) => link.textContent === "Contact us");
  expect(contact.getAttribute("href")).toBe("https://mail.google.com/mail/?view=cm&fs=1&to=support%40arevei.com&su=More%20leads%20or%20team%20members");
  expect(text).toContain("support@arevei.com");
  expect(text).not.toContain("vinay@");
  expect(startCheckout).not.toHaveBeenCalled();
});

test("workspaces lists campaigns, switches a module on and opens another workspace", async () => {
  await act(async () => root.render(<Workspaces />));
  await flush();
  expect(document.querySelector("h1").textContent).toBe("Workspaces");
  expect(container.textContent).toContain("trained from northlight.studio");
  expect([...document.querySelectorAll(".st-ws")].map((card) => card.querySelector(".st-ws-head").textContent)).toEqual(["Website leadsCurrent", "Partner referralsShared"]);
  await act(async () => button("Install & activate").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1", { modules: { agency: true, real_estate: true } });
  expect(mockSetWs).toHaveBeenCalled();
  await act(async () => [...document.querySelectorAll(".st-ws button")].filter((node) => node.textContent === "Open")[1].click());
  expect(mockNavigate).toHaveBeenCalledWith("/app/w/w2");
});
