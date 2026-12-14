import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Reports, { bottleneck, customRange, duration, periodRange, pipelineOrder, rangeLabel, sourceRows, trendBars } from "./Reports";
import api from "../../lib/api";

jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1", currency: "INR" } }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn(), message: jest.fn() } }));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn() } }));

const report = (leads, qualified) => ({ funnel: { total_leads: leads, eligible_leads: leads - 15, leads_attempted: leads - 28 }, qualification: { qualified, ai_results: 151, completed: 118, completion_rate: 78.1 }, calling: { calls_attempted: 100, connected: 62, no_answer: 30, busy: 5, failed: 3 },
  sources: [{ source: "meta", leads: 112, qualified: 43, won: 5 }, { source: "landing_form", leads: 44, qualified: 23, won: 4 }, { source: "website_form", leads: 6, qualified: 3, won: 1 }],
  outcomes: { qualified, not_fit: 41, follow_up: 23, junk: 14, no_result: 32 },
  stage_days: leads === 186 ? [{ key: "proposal", days: 3.2, moves: 21 }, { key: "new", days: 0.4, moves: 90 }] : [],
  sales: { converted: 12, won_value_minor: leads === 186 ? 146000000 : 0, first_response_seconds: leads === 186 ? 161 : 190, first_response_sample: 80, stages: [{ key: "new", count: 110 }, { key: "ai_qualified", count: 38 }, { key: "meeting", count: 17 }, { key: "proposal", count: 9 }, { key: "won", count: 12 }, { key: "lost", count: 20 }] } });
const mockRoles = [{ role: "first_call", planned: 148, done: 142, failed: 2, skipped: 4, waiting: 0, calls_placed: 142, calls_answered: 101, emails_sent: 0 },
  { role: "customer_care", planned: 24, done: 22, failed: 0, skipped: 2, waiting: 0, calls_placed: 0, calls_answered: 0, emails_sent: 22 }];
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  const current = periodRange("month");
  api.get.mockImplementation((url, options) => Promise.resolve({ data: url.endsWith("/performance/roles") ? { roles: mockRoles } : url.endsWith("/profiles") ? { profiles: [] } : url.endsWith("/sales-team") ? { items: [{ id: "a1", name: "Ravi Menon", role: "sales_agent", active: true }, { id: "p1", name: "Kavya Iyer", role: "channel_partner", active: true }] } : url.endsWith("/settings")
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
    { label: "Google Sheet", leads: 9, qualified: 0, won: 0 }, { label: "Website", leads: 6, qualified: 3, won: 0 }]);
  const days = [{ date: "2026-12-08", leads: 3, converted: 1 }, { date: "2026-12-01", leads: 2, converted: 0 }, { date: "2026-11-30", leads: 4, converted: 2 }, { date: "2026-09-10", leads: 7, converted: 0 }];
  expect(trendBars(days, "month", now).map((bar) => [bar.label, bar.leads, bar.won])).toEqual([["Jul", 0, 0], ["Aug", 0, 0], ["Sep", 7, 0], ["Oct", 0, 0], ["Nov", 4, 2], ["Dec", 5, 1]]);
  const weeks = trendBars(days, "week", now);   // 8 Dec 2026 is a Tuesday: its week starts Monday 7 Dec, and 30 Nov and 1 Dec share a week
  expect(weeks).toHaveLength(12);
  expect(weeks.slice(-2).map((bar) => [bar.label, bar.leads, bar.won])).toEqual([["30 Nov", 6, 2], ["7 Dec", 3, 1]]);
  expect(trendBars(days, "day", now)).toHaveLength(30);
});

test("the report shows the period tiles, the funnel, sources with won, AI roles, call results and the trend, with no Overview switch", async () => {
  await act(async () => root.render(<Reports />));
  await flush(); await flush();
  expect(container.querySelector("h1").textContent).toBe("Reports");
  expect(container.querySelector('[aria-label="Report"]')).toBeNull();   // the Overview · Performance switch is gone
  const tiles = [...container.querySelectorAll(".cu-stats > div")].map((tile) => tile.textContent);
  const range = periodRange("month"), before = rangeLabel(range.previousStart, range.previousEnd);
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance", { params: { start: range.previousStart, end: range.previousEnd } });
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance/roles", { params: { start: range.start, end: range.end } });
  expect(tiles[0]).toBe(`LEADS THIS MONTH186▲ 24% vs ${before}`);
  expect(tiles[1]).toBe(`AVG FIRST RESPONSE2m 41sFaster than 3m 10s in ${before}`);
  expect(tiles[2]).toBe(`QUALIFIED RATE41%▲ 6 pts vs ${before}`);
  expect(tiles[3]).toBe("WON₹14.6L12 deals won");
  expect(container.textContent).toContain("Reached this stage");
  expect([...container.querySelectorAll(".rp-funnel:not(.rp-bars) > div")].map((row) => row.textContent)).toEqual(["New186", "Qualified76", "Meeting38", "Proposal21", "Won12"]);
  expect(container.querySelector(".rp-find").textContent).toContain("Leads wait 3.2 days in Proposal");
  expect([...container.querySelectorAll(".fu-side .rp-sources tbody tr")].map((row) => row.textContent)).toEqual(["Meta ads11238%5", "Website5052%5"]);
  expect([...container.querySelectorAll(".rp-roles tbody tr")].map((row) => row.textContent)).toEqual(["First call1481424101 of 142–", "Customer care24222–22"]);
  const block = container.querySelector('[aria-label="Qualification and calls"]');
  expect([...block.querySelectorAll(".rp-tiles > div")].map((tile) => tile.textContent)).toEqual(["CALLS PLACED10062 answered · 62%", "AVG CALL—0 full conversations", "AI DECISIONS78.1%118 of 151 assessed leads decided", "AI ACCURACY—No results reviewed yet"]);
  const reachCard = container.querySelector('[aria-label="Lead reach"]');
  expect([...reachCard.querySelectorAll(".rp-bars > div")].map((row) => row.textContent)).toEqual(["Leads arrived186", "Could be called171", "Were called158"]);
  const callCard = container.querySelector('[aria-label="Calling funnel and outcomes"]');
  expect([...callCard.querySelectorAll(".rp-bars > div")].map((row) => row.textContent)).toEqual(["Calls placed100", "Answered62", "Full conversations0", "No answer30", "Busy5", "Failed3"]);
  expect([...block.querySelectorAll(".rp-sources tbody tr")].map((row) => row.textContent)).toEqual(["Qualified7641%", "Not a fit4122%", "Asked for a follow-up2312%", "Junk148%", "No result yet3217%"]);
  expect(block.querySelector("a").getAttribute("href")).toBe("/app/w/w1/agents/qualification");
  const tabs = [...container.querySelectorAll('[aria-label="Who"] [role="tab"]')];
  expect(tabs.map((tab) => tab.textContent)).toEqual(["Whole team", "Ravi"]);
  await act(async () => tabs[1].click());
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance", { params: expect.objectContaining({ sales_agent_id: "a1" }) });
  expect(container.querySelector('[aria-label="By agent role"]')).toBeNull();   // AI work is not split by team member
});

test("the trend covers six months whatever the period, regroups by week and day, and profiles and review accuracy show when present", async () => {
  const now = new Date(), day = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const full = { ...report(186, 76), calling: { calls_attempted: 100, connected: 62, completed_conversations: 40, average_duration_seconds: 95 }, reviews: { reviewed: 10, correct: 8, incorrect: 2, not_reviewed: 86, accuracy: 80 }, qualification: { qualified: 76, disqualified: 20 } };
  full.sales = { ...full.sales, trend: [{ date: day(now), leads: 5, converted: 2 }] };
  api.get.mockImplementation((url, options) => Promise.resolve({ data: url.endsWith("/performance/roles") ? { roles: [] } : url.endsWith("/profiles") ? { profiles: [{ id: "p1", product_name: "Villas" }, { id: "p2", product_name: "Plots" }] }
    : url.endsWith("/sales-team") ? { items: [] } : url.endsWith("/crm/settings") ? { states: [] } : options.params.profile_id === "p2" ? { funnel: { total_leads: 40 }, qualification: { qualified: 9, disqualified: 4 }, calling: { calls_attempted: 31 } } : full }));
  await act(async () => root.render(<Reports />));
  await flush(); await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance", { params: { start: day(new Date(now.getFullYear(), now.getMonth() - 5, 1)), end: day(now) } });
  const block = container.querySelector('[aria-label="Qualification and calls"]');
  expect([...block.querySelectorAll(".rp-tiles > div")].map((tile) => tile.textContent)).toEqual(["CALLS PLACED10062 answered · 62%", "AVG CALL1m 35s40 full conversations", "AI DECISIONS—No AI results in this period", "AI ACCURACY80%8 correct of 10 you reviewed"]);
  const quality = container.querySelector('[aria-label="AI qualification quality"]');
  expect(quality.querySelector(".rp-quality-score").textContent).toBe("ACCURACY80%correct ÷ (correct + incorrect)");
  expect([...quality.querySelectorAll(".rp-quality-rows > div")].map((row) => row.textContent)).toEqual(["Correct8", "Incorrect2", "Not reviewed86"]);
  expect([...container.querySelectorAll(".rp-profiles tbody tr")].map((row) => row.textContent)).toEqual(["Villas1861007620", "Plots403194"]);
  expect(container.querySelector('[aria-label="By agent role"]').textContent).toContain("The AI planned no work and placed no calls in this period.");
  const chart = () => [...container.querySelectorAll(".rp-chart > div")];
  expect(chart()).toHaveLength(6);
  expect(chart()[5].textContent).toBe("5 · 2");
  const group = [...container.querySelectorAll('[aria-label="Chart grouping"] [role="tab"]')];
  await act(async () => group[1].click());
  expect(chart()).toHaveLength(12);
  await act(async () => group[2].click());
  expect(chart()).toHaveLength(30);
  expect(container.querySelector('[aria-label="Trend"] h2').textContent).toBe("Daily trend");
});

test("a custom period is compared with the days just before it, and the stage filter reaches every lead count", async () => {
  expect(customRange("2026-11-10", "2026-11-19")).toEqual({ start: "2026-11-10", end: "2026-11-19", previousStart: "2026-10-31", previousEnd: "2026-11-09" });
  expect(customRange("2026-12-01", "2026-12-01")).toMatchObject({ previousStart: "2026-11-30", previousEnd: "2026-11-30" });
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/performance/roles") ? { roles: [] } : url.endsWith("/profiles") ? { profiles: [] } : url.endsWith("/sales-team") ? { items: [] }
    : url.endsWith("/crm/settings") ? { states: [{ key: "new", label: "New" }, { key: "ai_qualified", label: "Qualified" }] } : { ...report(20, 5), reviews: { reviewed: 4, correct: 3, incorrect: 1, not_reviewed: 9, accuracy: 75 } } }));
  await act(async () => root.render(<Reports />));
  await flush(); await flush();
  // Fewer than ten reviewed results: accuracy is not shown as a number.
  expect(container.querySelector('[aria-label="AI qualification quality"] .rp-quality-score').textContent).toBe("ACCURACY—Not enough reviewed yet");
  const select = container.querySelector(".rp-pickers select");
  await act(async () => { select.value = "ai_qualified"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance", { params: expect.objectContaining({ status: "ai_qualified" }) });
  expect(container.textContent).toContain("Showing leads now in Qualified.");
  const custom = [...container.querySelectorAll('[aria-label="Period"] [role="tab"]')].find((tab) => tab.textContent === "Custom");
  await act(async () => custom.click());
  const [from, to] = container.querySelectorAll(".rp-pickers input");
  const set = (input, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); };
  await act(async () => set(from, "2026-11-10"));
  await act(async () => set(to, "2026-11-19"));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance", { params: { start: "2026-11-10", end: "2026-11-19", status: "ai_qualified" } });
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance", { params: { start: "2026-10-31", end: "2026-11-09", status: "ai_qualified" } });
  expect(container.querySelector(".cu-stats > div").textContent).toMatch(/^LEADS IN 10–19 NOV/);
});

test("the funnel puts Won last, even when Qualified was saved after it", () => {
  const keys = pipelineOrder([{ key: "new" }, { key: "contacted" }, { key: "won" }, { key: "ai_qualified" }]).map((state) => state.key);
  expect(keys).toEqual(["new", "contacted", "ai_qualified", "won"]);
});
