import React, { act } from "react";
import { createRoot } from "react-dom/client";
import AdminMetrics from "./AdminMetrics";
import AdminWorkspaces from "./AdminWorkspaces";
import AdminPlanLimits from "./AdminPlanLimits";
import AdminSetupQuotes from "./AdminSetupQuotes";
import AdminInvoices from "./AdminInvoices";
import AdminPartners from "./AdminPartners";
import api from "../lib/api";
import { useAuth } from "../context/AuthContext";

jest.mock("react-router-dom", () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../context/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), put: jest.fn() } }));

const FIGURES = { new_workspaces: 12, time_to_value: 18, time_to_value_sample: 9, activation: 46, daily_active: 3.5, monthly_active: 8, stickiness: 44, acceptance: 72, decided: 50,
  tasks_done: 81, tasks_due: 40, week1: 58, week1_paid: 79, week1_free: 44, week4: null, week4_paid: null, week4_free: null, qualified: 31, qualified_per_active: 3.9,
  by_kind: [{ kind: "call", label: "AI calls", approved: 30, decided: 40 }] };
const METRICS = { as_of: "2026-12-04T12:00:00+00:00", days: 30, workspaces: 20, hidden_team_workspaces: 4, current: FIGURES,
  previous: { ...FIGURES, time_to_value: 24, activation: 37, daily_active: 3.5, qualified: 0, week1: null },
  series: Array.from({ length: 30 }, (_, index) => ({ day: `2026-11-${String(index + 5).padStart(2, "0")}`.replace("2026-11-3", "2026-12-0"), active: index % 5, average: 2 })),
  funnel: [{ label: "Signed up", note: "", count: 20 }, { label: "Picked company type", note: "Quick start 1", count: 18 }, { label: "Connected a lead source", note: "Sheet, form or workflow", count: 9 }],
  cohorts: [{ week: "2026-11-23", signups: 5, weeks: [100, 60, null, null, null] }, { week: "2026-11-30", signups: 0, weeks: [null, null, null, null, null] }],
  countries: [{ code: "IN", workspaces: 14 }, { code: "UNKNOWN", workspaces: 6 }], cohort_unit: "workspaces",
  segments: [{ label: "Growth", workspaces: 6, active: 4, time_to_value: 16, acceptance: 71, tasks_done: 78, week1: 74, week4: null }] };
const WORKSPACES = { totals: { workspaces: 2, customers: 1, paying_accounts: 1, active_30_days: 1 }, workspaces: [
  { id: "w1", name: "Northlight", owner_name: "Riya", owner_email: "riya@northlight.studio", team: false, plan: "growth", plan_name: "Growth", period_end: "2027-01-01T00:00:00+00:00", company: "agency", created_at: "2026-11-24T10:00:00+00:00", leads: 412, leads_this_month: 38, ai_calls: 120, members: 2, last_active: "2026-12-02" },
  { id: "w2", name: "QA", owner_name: "QA", owner_email: "qa@arevei.com", team: true, plan: "free", plan_name: "Free", period_end: null, company: "other", created_at: "2026-11-20T10:00:00+00:00", leads: 3, leads_this_month: 0, ai_calls: 1, members: 1, last_active: null }] };
const LIMITS = { grace_days: 15, plans: [{ plan: "free", name: "Free", team: 1, leads: null, workspaces: 1, default: { team: 1, leads: null, workspaces: 1, ai_credits: 1000 }, accounts: null, ai_credits: 1000, automations: 1 },
  { plan: "growth", name: "Growth", team: 3, leads: 500, workspaces: 1, default: { team: 3, leads: 500, workspaces: 1, ai_credits: 10000 }, accounts: 4, ai_credits: 10000, automations: 1 }],
  addons: [{ id: "leads_100", plan: "growth", plan_name: "Growth", label: "+100 leads", price: 300 }] };
const QUOTES = { open: 1, statuses: ["new", "contacted", "quoted", "won", "closed"], setup_prices: { IN: "₹78K / ₹45K / ₹25K" }, requests: [
  { id: "r1", kind: "setup_quote", title: "Done-for-you setup quote requested", plan: "growth", note: "Two campaigns", region: "IN", status: "new", admin_note: "", created_at: "2026-12-03T09:00:00+00:00", name: "Riya", email: "riya@northlight.studio", workspace: "Northlight" },
  { id: "r2", kind: "upgrade", title: "Plan upgrade requested", plan: "growth_pro", note: "", region: "US", status: "closed", admin_note: "Done", created_at: "2026-11-01T09:00:00+00:00", name: "Dev", email: "dev@homes.example", workspace: "" }] };
const INVOICES = { payments_enabled: true, total: { INR: 17700 }, this_month: { INR: 5900 }, tax_total: { INR: 2700 }, failed_this_month: 1, payers: 1, subscriptions: { growth: 1, growth_pro: 0 },
  payments: [{ payment_id: "pay_1", date: "2026-12-01T05:00:00+00:00", description: "Growth · 1 Dec – 1 Jan", total: 5900, tax: 900, currency: "INR", status: "paid", status_text: "Paid", method_label: "Visa •••• 1450", name: "Riya", email: "riya@northlight.studio" },
    { payment_id: "pay_2", date: "2026-12-02T05:00:00+00:00", description: "Growth · 2 Dec – 2 Jan", total: 5900, tax: 900, currency: "INR", status: "failed", status_text: "Failed", method_label: "UPI", name: "Dev", email: "dev@homes.example" }] };
const PARTNERS = { totals: { partners: 1, codes: 1, users: 2, paid_users: 1 }, partners: [{ partner: "Kavya Iyer", users: 2, paid_users: 1, discount: { INR: 1000 },
  codes: [{ code: "KAVYA20", label: "20% off for 3 months", status: "active", used: 1, users: 2, paid_users: 1 }] }] };
const DATA = { "/admin/metrics": METRICS, "/admin/workspaces": WORKSPACES, "/admin/plan-limits": LIMITS, "/admin/setup-quotes": QUOTES, "/admin/invoices": INVOICES, "/admin/partners": PARTNERS };

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const setValue = (node, value) => act(() => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value").set.call(node, value); node.dispatchEvent(new Event(node.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
const show = async (page) => { await act(async () => root.render(page)); await flush(); };
const current = () => container.querySelector('[aria-label="Admin"] [aria-current="page"]').textContent;
const rows = () => [...container.querySelectorAll("tbody tr")].map((row) => row.textContent);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  useAuth.mockReturnValue({ user: { role: "admin" } });
  api.get.mockImplementation((url) => Promise.resolve({ data: DATA[url] }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("every admin page is linked from the admin sidebar", async () => {
  await show(<AdminPartners />);
  expect([...container.querySelectorAll('[aria-label="Admin"] a')].map((link) => link.getAttribute("href"))).toEqual(["/app/admin/metrics", "/app/admin/coupons", "/app/admin/pricing",
    "/app/admin/partners", "/app/admin/plan-limits", "/app/admin/setup-quotes", "/app/admin/invoices", "/app/admin/workspaces"]);
});

test("product metrics shows live figures, changes against the period before, and reloads for another period", async () => {
  await show(<AdminMetrics />);
  expect(current()).toBe("Product metrics");
  expect(container.querySelector("h1").textContent).toBe("Product metricsLive data");
  expect(api.get).toHaveBeenCalledWith("/admin/metrics", { params: { days: 30, plan: "", company: "", country: "", cohort: "workspaces", exclude_test: true } });
  const cards = [...container.querySelectorAll(".ax-kpi")].map((card) => card.textContent);
  expect(cards).toHaveLength(8);
  expect(cards[0]).toContain("TIME TO FIRST VALUE18 minmedian↓ 6 min vs the 30 days before");
  expect(container.querySelector(".ax-kpi .ax-delta").dataset.tone).toBe("up");                 // faster is better
  expect(cards[1]).toContain("46%of new workspaces↑ 9 pts vs the 30 days before");
  expect(cards[2]).toContain("→ 0% vs the 30 days before");
  expect(cards[5]).toContain("58%of new workspaces active in week 1No earlier figure to compare with");
  expect(cards[6]).toContain("WEEK 4 RETENTION—");
  expect(cards[7]).toContain("NORTH STAR · QUALIFIED LEADS BY AI31last 30 daysNo earlier figure to compare with");
  expect([...container.querySelectorAll(".ax-step")].map((step) => step.textContent)).toEqual(["Signed up20 100%", "Picked company typeQuick start 118 90% −2", "Connected a lead sourceSheet, form or workflow9 45% −9"]);
  expect(container.textContent).toContain("Biggest drop: connected a lead source (−9).");
  expect([...container.querySelectorAll(".ax-cohort tbody tr")].map((row) => row.textContent)).toEqual(["23 Nov5100%60%", "30 Nov0"]);
  expect(container.textContent).toContain("AI calls75% of 40");
  expect(rows().pop()).toBe("Growth4 of 616 min71%78%74%—");
  expect(container.querySelector("svg[role=img]").getAttribute("aria-label")).toContain("Daily active teams over 30 days");
  await act(async () => [...container.querySelectorAll('[aria-label="Period"] button')].find((node) => node.textContent === "Since launch").click());
  await flush();
  expect(api.get).toHaveBeenLastCalledWith("/admin/metrics", { params: { days: 0, plan: "", company: "", country: "", cohort: "workspaces", exclude_test: true } });
  await setValue(container.querySelector('select[aria-label="Plan"]'), "growth");
  await flush();
  expect(api.get).toHaveBeenLastCalledWith("/admin/metrics", { params: { days: 0, plan: "growth", company: "", country: "", cohort: "workspaces", exclude_test: true } });
  expect([...container.querySelectorAll('select[aria-label="Country"] option')].map((node) => node.textContent)).toEqual(["Country: All", "Country: India (14)", "Country: Not known (6)"]);
  await setValue(container.querySelector('select[aria-label="Country"]'), "IN");
  await flush();
  expect(api.get).toHaveBeenLastCalledWith("/admin/metrics", { params: { days: 0, plan: "growth", company: "", country: "IN", cohort: "workspaces", exclude_test: true } });
  await act(async () => [...container.querySelectorAll('[aria-label="Cohort unit"] button')][1].click());
  await flush();
  expect(api.get).toHaveBeenLastCalledWith("/admin/metrics", { params: { days: 0, plan: "growth", company: "", country: "IN", cohort: "users", exclude_test: true } });
});

test("the admin area stays closed to people who are not Arevei admins", async () => {
  useAuth.mockReturnValue({ user: { role: "user" } });
  await show(<AdminMetrics />);
  expect(container.querySelector('[role="alert"]').textContent).toBe("This area is for the SalesMars team only.");
  expect(api.get).not.toHaveBeenCalled();
});

test("workspaces lists customers first and can show Arevei team workspaces and search", async () => {
  await show(<AdminWorkspaces />);
  expect(current()).toBe("Workspaces");
  expect([...container.querySelectorAll(".ac-stats > div")].map((box) => box.textContent)).toEqual(["Workspaces2", "Customer workspaces1", "Paying accounts1", "Active in the last 30 days1"]);
  expect(rows()).toEqual(["NorthlightAgencyRiyariya@northlight.studioGrowthuntil 1 Jan 2027412" + "38 this month1202" + "24 Nov 20262 Dec 2026Open"]);
  expect(container.querySelector("tbody a").getAttribute("href")).toBe("/app/w/w1");
  await act(async () => [...container.querySelectorAll("button")].find((node) => node.textContent.startsWith("Hide our team")).click());
  expect(rows()).toHaveLength(2);
  expect(rows()[1]).toContain("QAOther · Our team");
  expect(rows()[1]).toContain("None recorded");
  await setValue(container.querySelector('input[type="search"]'), "riya@");
  expect(rows()).toHaveLength(1);
});

test("plan limits are shown per plan and a change is saved", async () => {
  api.put.mockResolvedValue({ data: { ...LIMITS, plans: [LIMITS.plans[0], { ...LIMITS.plans[1], leads: 650 }] } });
  await show(<AdminPlanLimits />);
  expect(current()).toBe("Plan limits");
  expect(rows()).toEqual(["Free1No limit11,0001—Edit", "Growth350011" + "0,00014Edit", "+100 leadsGrowth₹300"]);
  await act(async () => container.querySelector('[aria-label="Edit Growth"]').click());
  const inputs = container.querySelectorAll('[role="dialog"] input');
  await setValue(inputs[1], "650");
  await setValue(inputs[2], "");
  await act(async () => container.querySelector('[role="dialog"]').requestSubmit());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/admin/plan-limits", { plan: "growth", team: 3, leads: 650, workspaces: null, ai_credits: 10000 });
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(rows()[1]).toBe("Growth365011" + "0,00014Edit");
});

test("setup quotes shows open requests and saves a new status", async () => {
  api.put.mockResolvedValue({ data: { ...QUOTES.requests[0], status: "quoted", workspace: "" } });
  await show(<AdminSetupQuotes />);
  expect(current()).toBe("Setup quotes");
  expect(container.textContent).toContain("IN ₹78K / ₹45K / ₹25K");
  expect(rows()).toHaveLength(1);
  expect(rows()[0]).toContain("Riyariya@northlight.studioSetup quoteGrowth · IN · NorthlightTwo campaigns3 Dec 2026");
  await setValue(container.querySelector("tbody select"), "quoted");
  await flush();
  expect(api.put).toHaveBeenCalledWith("/admin/setup-quotes/r1", { status: "quoted", admin_note: "" });
  expect(container.querySelector("tbody select").value).toBe("quoted");
  expect(rows()[0]).toContain("Northlight");
  await act(async () => [...container.querySelectorAll('[aria-label="Show"] button')][1].click());
  expect(rows()).toHaveLength(2);
});

test("invoices show every payment with tax, method and status", async () => {
  await show(<AdminInvoices />);
  expect(current()).toBe("Invoices & GST");
  expect([...container.querySelectorAll(".ac-stats > div")].map((box) => box.textContent)).toEqual(["Received this month₹5,900", "Received in total₹17,700", "Tax collected₹2,700", "Failed this month1"]);
  expect(rows()).toEqual(["1 Dec 2026Riyariya@northlight.studioGrowth · 1 Dec – 1 Janpay_1Visa •••• 1450₹5,900tax ₹900Paid",
    "2 Dec 2026Devdev@homes.exampleGrowth · 2 Dec – 2 Janpay_2UPI₹5,900tax ₹900Failed"]);
  expect(container.textContent).toContain("1 account has paid · auto-renewing now: 1 Growth · 0 Growth Pro");
  expect(container.textContent).toContain("merchant of record");
});

test("partners group coupon codes by partner with who used and who paid", async () => {
  await show(<AdminPartners />);
  expect(current()).toBe("Partners");
  expect([...container.querySelectorAll(".ac-stats > div")].map((box) => box.textContent)).toEqual(["Partners1", "Partner codes1", "Accounts that used a code2", "Of them, paid1"]);
  expect(rows()).toEqual(["Kavya IyerKAVYA20 20% off for 3 months · 1 paid Active21₹1,000"]);
  expect(container.querySelector(".al-actions a").getAttribute("href")).toBe("/app/admin/coupons");
});
