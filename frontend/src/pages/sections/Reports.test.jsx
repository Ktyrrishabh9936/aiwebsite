import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Reports, { bottleneck, duration, periodRange, rangeLabel, sourceRows } from "./Reports";
import { activityBars, periodTotals, planSummary } from "./ReportsOverview";
import api from "../../lib/api";

jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1", currency: "INR" } }),
  useSearchParams: () => [new URLSearchParams(mockSearch), jest.fn()],
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn(), message: jest.fn() } }));
let mockSearch = "view=performance";
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn() } }));

const report = (leads, qualified) => ({ funnel: { total_leads: leads }, qualification: { qualified }, calling: { calls_attempted: 100, connected: 62, no_answer: 30, busy: 5, failed: 3 },
  sources: [{ source: "meta", leads: 112, qualified: 43 }, { source: "landing_form", leads: 44, qualified: 23 }, { source: "website_form", leads: 6, qualified: 3 }],
  stage_days: leads === 186 ? [{ key: "proposal", days: 3.2, moves: 21 }, { key: "new", days: 0.4, moves: 90 }] : [],
  sales: { converted: 12, won_value_minor: leads === 186 ? 146000000 : 0, first_response_seconds: leads === 186 ? 161 : 190, first_response_sample: 80, stages: [{ key: "new", count: 110 }, { key: "ai_qualified", count: 38 }, { key: "meeting", count: 17 }, { key: "proposal", count: 9 }, { key: "won", count: 12 }, { key: "lost", count: 20 }] } });
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  const current = periodRange("month");
  api.get.mockImplementation((url, options) => Promise.resolve({ data: url.endsWith("/profiles") ? { profiles: [] } : url.endsWith("/sales-team") ? { items: [{ id: "a1", name: "Ravi Menon", role: "sales_agent", active: true }, { id: "p1", name: "Kavya Iyer", role: "channel_partner", active: true }] } : url.endsWith("/settings")
    ? { states: [{ key: "new", label: "New" }, { key: "ai_qualified", label: "Qualified" }, { key: "meeting", label: "Meeting" }, { key: "proposal", label: "Proposal" }, { key: "won", label: "Won" }, { key: "lost", label: "Lost" }] }
    : options.params.start === current.start ? report(186, 76) : report(150, 52) }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("a period is compared with the same number of days before it, and the slowest stage comes only from recorded moves", () => {
  expect(periodRange("month", new Date(2026, 11, 4))).toEqual({ start: "2026-12-01", end: "2026-12-04", previousStart: "2026-11-01", previousEnd: "2026-11-04" });
  expect(periodRange("month", new Date(2026, 2, 31))).toMatchObject({ previousStart: "2026-02-01", previousEnd: "2026-02-28" });   // never runs into this period
  expect(periodRange("quarter", new Date(2026, 11, 4))).toMatchObject({ start: "2026-10-01", previousStart: "2026-07-01", previousEnd: "2026-09-03" });
  expect(periodRange("year", new Date(2026, 11, 4))).toMatchObject({ start: "2026-01-01", previousStart: "2025-01-01", previousEnd: "2025-12-04" });
  const now = new Date(2026, 11, 8);
  expect([rangeLabel("2026-11-01", "2026-11-08", now), rangeLabel("2026-07-01", "2026-09-03", now), rangeLabel("2025-01-01", "2025-12-04", now), rangeLabel("2026-11-01", "2026-11-01", now)])
    .toEqual(["1–8 Nov", "1 Jul – 3 Sep", "1 Jan – 4 Dec 2025", "1 Nov"]);
  const stages = [{ key: "new", label: "New", count: 186 }, { key: "proposal", label: "Proposal", count: 9 }];
  expect(bottleneck(stages, [])).toBeNull();   // funnel counts alone say nothing about where leads stop
  const found = bottleneck(stages, [{ key: "proposal", days: 3.2, moves: 21 }]);
  expect(found.text).toBe("Leads wait 3.2 days in Proposal before they move on, the longest of any stage (from 21 recorded stage moves).");
  expect(bottleneck(stages, [{ key: "proposal", days: 3.2, moves: 2 }])).toBeNull();   // too few moves to trust
  expect([duration(161), duration(11520), duration(40), duration(null)]).toEqual(["2m 41s", "3h 12m", "40s", "—"]);
  expect(sourceRows([{ source: "landing_form", leads: 4, qualified: 1 }, { source: "website_form", leads: 2, qualified: 2 }, { source: "google_sheet", leads: 9, qualified: 0 }])).toEqual([
    { label: "Google Sheet", leads: 9, qualified: 0 }, { label: "Website", leads: 6, qualified: 3 }]);
});

test("the report shows this month's tiles against the month before, the funnel and AI calling", async () => {
  await act(async () => root.render(<Reports />));
  await flush();
  const tiles = [...container.querySelectorAll(".cu-stats > div")].map((tile) => tile.textContent);
  const range = periodRange("month"), before = rangeLabel(range.previousStart, range.previousEnd);
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance", { params: { start: range.previousStart, end: range.previousEnd } });
  expect(tiles[0]).toBe(`LEADS THIS MONTH186▲ 24% vs ${before}`);
  expect(tiles[1]).toBe(`AVG FIRST RESPONSE2m 41s▼ 3m 10s in ${before}`);
  expect(tiles[2]).toBe(`QUALIFIED RATE41%▲ 6 pts vs ${before}`);
  expect(tiles[3]).toBe("WON₹14.6L12 deals");
  expect(container.textContent).toContain("Reached this stage");
  expect([...container.querySelectorAll(".rp-funnel > div")].map((row) => row.textContent)).toEqual(["New186", "Qualified76", "Meeting38", "Proposal21", "Won12"]);
  expect(container.querySelector(".rp-find").textContent).toContain("Leads wait 3.2 days in Proposal");
  expect(container.textContent).not.toContain("quickest way");
  expect([...container.querySelectorAll(".rp-sources tbody tr")].map((row) => row.textContent)).toEqual(["Meta ads11238%", "Website5052%"]);
  expect(container.textContent).toContain("No answer30");
  const tabs = [...container.querySelectorAll('[aria-label="Team member"] [role="tab"]')];
  expect(tabs.map((tab) => tab.textContent)).toEqual(["Whole team", "Ravi"]);
  await act(async () => tabs[1].click());
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance", { params: expect.objectContaining({ sales_agent_id: "a1" }) });
});

test("Performance shows the qualification and calls figures that used to live on the old CRM performance page", async () => {
  const full = { ...report(186, 76), funnel: { total_leads: 186, eligible_leads: 170, leads_attempted: 120 },
    calling: { calls_attempted: 100, connected: 62, connection_rate: 62, completed_conversations: 40, average_duration_seconds: 95 },
    qualification: { qualified: 76, disqualified: 20, follow_up_required: 9, completion_rate: 80 }, reviews: { reviewed: 10, correct: 8, incorrect: 2, not_reviewed: 86, accuracy: 80 } };
  full.sales = { ...full.sales, junk: 12, junk_rate: 6.5, not_qualified: 30, not_qualified_rate: 16.1 };
  api.get.mockImplementation((url, options) => Promise.resolve({ data: url.endsWith("/profiles") ? { profiles: [{ id: "p1", product_name: "Villas" }, { id: "p2", product_name: "Plots" }] }
    : url.endsWith("/sales-team") ? { items: [] } : url.endsWith("/crm/settings") ? { states: [] } : options.params.profile_id === "p2" ? { funnel: { total_leads: 40 }, qualification: { qualified: 9, disqualified: 4 }, calling: { calls_attempted: 31 } } : full }));
  await act(async () => root.render(<Reports />));
  await flush(); await flush();
  const block = container.querySelector('[aria-label="Qualification and calls"]').textContent;
  ["Leads that can be called170", "Connection rate62%", "Average call length1m 35s", "Junk leads12 · 6.5%", "Not qualified30 · 16.1%", "AI accuracy80%"].forEach((text) => expect(block).toContain(text));
  expect([...container.querySelectorAll(".rp-profiles tbody tr")].map((row) => row.textContent)).toEqual(["Villas1861007620", "Plots403194"]);
  expect(container.querySelector('[aria-label="Report"] [aria-selected="true"]').textContent).toBe("Performance");
});

describe("Overview", () => {
  const analytics = { today: "2026-12-08", totals: { leads: 420, customers: 12, active_leads: 38, payments_collected: "980000", due_amount: "480000", receipts: 31 },
    this_month_totals: { leads: 186, customers: 3, payments_collected: "320000", receipts: 5 }, today_totals: { leads: 12 },
    day_buckets: [{ date: "2026-12-08", leads: 12, payments_collected: 0, receipts: 0 }, { date: "2026-12-06", leads: 7, payments_collected: 120000, receipts: 1 }],
    month_buckets: [{ month: "2026-12", leads: 186, customers: 3, payments_collected: 320000, receipts: 5 }, { month: "2026-11", leads: 150, customers: 2, payments_collected: 200000, receipts: 4 }, { month: "2026-09", leads: 60, customers: 4, payments_collected: 50000, receipts: 1 }],
    recent_receipts: [{ id: "r1", lead_id: "l1", lead_name: "Priya Sharma", receipt_number: "R-0142", amount: "120000", payment_date: "2026-12-06", payment_method: "bank_transfer" }],
    scheduled_calls: [{ lead_id: "l2", lead_name: "Anita Desai", scheduled_for: "2026-12-08T11:00:00+00:00" }], scheduled_calls_total: 14 };
  beforeEach(() => {
    mockSearch = "";
    api.post = jest.fn(() => Promise.resolve({ data: {} }));
    api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/analytics/overview") ? analytics : url.endsWith("/setup-status") ? { items: [{ key: "voice", title: "No voice agent is connected, so the AI cannot call your leads." }] }
      : url.endsWith("/brain/versions") ? { versions: [{ number: 6, created_at: "2026-12-06T08:00:00+00:00" }] } : url.endsWith("/automations") ? { automations: [{ id: "a", name: "New lead", enabled: true }, { id: "b", name: "Meeting reminders", enabled: false }] }
      : { calling: { calls_attempted: 64, connected: 45 } } }));
  });
  afterEach(() => { mockSearch = "view=performance"; });

  test("the helpers fill empty days, add up a period and find the plan month", () => {
    const days = activityBars(analytics.day_buckets, "day", "2026-12-08");
    expect(days).toHaveLength(14);
    expect(days.slice(-3).map((bar) => [bar.label, bar.leads, bar.receipts])).toEqual([["6", 7, 1], ["7", 0, 0], ["8", 12, 0]]);
    expect(activityBars(analytics.month_buckets, "month", "2026-12-08").map((bar) => bar.leads)).toEqual([0, 0, 60, 0, 150, 186]);
    expect(periodTotals(analytics, "quarter")).toEqual({ leads: 336, customers: 5, collected: 520000, receipts: 9 });
    expect(periodTotals(analytics, "month").customers).toBe(3);
    expect(periodTotals(analytics, "all")).toMatchObject({ collected: 980000, customers: 12 });
    // No month dates stored in the plan: only the day it was made is known, never "month 2 of 3".
    expect(planSummary({ generated_at: "2026-11-10T00:00:00Z", months: [{}, { theme: "Referrals" }, {}] }, new Date(2026, 11, 8))).toEqual({ total: 3, made: "10 Nov 2026", number: 0, month: null });
    const dated = { generated_at: "2026-11-10T00:00:00Z", months: [{ starts_on: "2026-11-01T00:00:00+00:00" }, { starts_on: "2026-12-01T00:00:00+00:00", theme: "Referrals" }, { starts_on: "2027-01-01T00:00:00+00:00" }] };
    expect(planSummary(dated, new Date(2026, 11, 8))).toMatchObject({ number: 2, total: 3, month: { theme: "Referrals" } });
    expect(planSummary(dated, new Date(2027, 5, 8))).toMatchObject({ number: 0, month: null });   // the plan's months are over
    expect(planSummary({ months: [] })).toBeNull();
  });

  test("Reports opens on Overview with real totals, the chart, scheduled calls, payments and workspace health", async () => {
    await act(async () => root.render(<Reports />));
    await flush(); await flush();
    expect(container.querySelector("h1").textContent).toBe("Overview");
    const tiles = [...container.querySelectorAll(".cu-stats > div")].map((tile) => tile.textContent);
    expect(tiles).toEqual(["LEADS · THIS MONTH18612 today · 38 active", "CUSTOMERS · ALL TIME123 from leads created this month", "COLLECTED₹3.2L5 payments", "OUTSTANDING · ALL TIME₹4.8LStill to be collected · See who"]);
    expect(container.querySelector(".rp-foot").textContent).toBe("And 13 more in Follow-ups.");   // the server's total, not the ten rows it sends
    expect(container.querySelector(".rp-due a").getAttribute("href")).toBe("/app/w/w1/customers");
    expect(container.querySelectorAll(".rp-chart > div")).toHaveLength(14);
    await act(async () => [...container.querySelectorAll('[aria-label="Chart grouping"] [role="tab"]')][1].click());
    expect(container.querySelectorAll(".rp-chart > div")).toHaveLength(6);
    expect(container.querySelector(".rp-pay tbody a").getAttribute("href")).toBe("/app/w/w1/leads/l1");
    expect(container.querySelector(".rp-pay tbody tr").textContent).toContain("R-0142bank transfer₹1,20,000");
    const health = [...container.querySelectorAll(".rp-health li")].map((line) => line.textContent);
    expect(health[0]).toContain("Business brain · not trained");
    expect(health[1]).toContain("Sales plan · not made yet");
    expect(health[2]).toContain("Voice agent · not connected");
    expect(health[3]).toContain("Automations1 switched on · 1 switched off");
    await act(async () => container.querySelector('[aria-label="Cancel the call to Anita Desai"]').click());
    await flush();
    expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l2/calls/qualification/cancel", {});
    await act(async () => [...container.querySelectorAll('[aria-label="Period"] [role="tab"]')][2].click());
    expect(container.querySelector(".cu-stats > div").textContent).toContain("TOTAL LEADS420");
    expect([...container.querySelectorAll(".cu-stats > div")][1].textContent).toBe("CUSTOMERS12Leads that became customers");
  });
});
