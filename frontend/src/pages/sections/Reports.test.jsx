import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Reports, { bottleneck, duration, periodRange, sourceRows } from "./Reports";
import api from "../../lib/api";

jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1", currency: "INR" }, shell: { analytics: { this_month_totals: { payments_collected: "1460000" } } } }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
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
  api.get.mockImplementation((url, options) => Promise.resolve({ data: url.endsWith("/sales-team") ? { items: [{ id: "a1", name: "Ravi Menon", role: "sales_agent", active: true }, { id: "p1", name: "Kavya Iyer", role: "channel_partner", active: true }] } : url.endsWith("/settings")
    ? { states: [{ key: "new", label: "New" }, { key: "ai_qualified", label: "Qualified" }, { key: "meeting", label: "Meeting" }, { key: "proposal", label: "Proposal" }, { key: "won", label: "Won" }, { key: "lost", label: "Lost" }] }
    : options.params.start === current.start ? report(186, 76) : report(150, 52) }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("periods and the weakest funnel step are worked out from the numbers", () => {
  expect(periodRange("month", new Date(2026, 11, 4))).toEqual({ start: "2026-12-01", end: "2026-12-04", previousStart: "2026-11-01", previousEnd: "2026-11-30" });
  expect(periodRange("quarter", new Date(2026, 11, 4)).start).toBe("2026-10-01");
  expect(periodRange("year", new Date(2026, 11, 4))).toMatchObject({ start: "2026-01-01", previousStart: "2025-01-01", previousEnd: "2025-12-31" });
  const stages = [{ label: "New", count: 186 }, { label: "Qualified", count: 76 }, { label: "Meeting", count: 38 }];
  expect(bottleneck(stages, { calls_attempted: 10, connected: 9 }).text).toContain("Only 41% of New leads reach Qualified (76 of 186)");
  expect(bottleneck(stages, { calls_attempted: 20, no_answer: 15 }).title).toBe("Calls are not getting through");
  expect(bottleneck([{ label: "New", count: 2 }, { label: "Won", count: 1 }], {})).toBeNull();
  expect(bottleneck([{ key: "proposal", label: "Proposal", count: 9 }], {}, [{ key: "proposal", days: 3.2, moves: 21 }]).text).toContain("Leads wait 3.2 days in Proposal");
  expect(bottleneck(stages, { calls_attempted: 10, connected: 9 }, [{ key: "proposal", days: 3.2, moves: 2 }]).text).toContain("Only 41%");   // too few moves to trust
  expect([duration(161), duration(11520), duration(40), duration(null)]).toEqual(["2m 41s", "3h 12m", "40s", "—"]);
  expect(sourceRows([{ source: "landing_form", leads: 4, qualified: 1 }, { source: "website_form", leads: 2, qualified: 2 }, { source: "google_sheet", leads: 9, qualified: 0 }])).toEqual([
    { label: "Google Sheet", leads: 9, qualified: 0 }, { label: "Website", leads: 6, qualified: 3 }]);
});

test("the report shows this month's tiles against the month before, the funnel and AI calling", async () => {
  await act(async () => root.render(<Reports />));
  await flush();
  const tiles = [...container.querySelectorAll(".cu-stats > div")].map((tile) => tile.textContent);
  const lastMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toLocaleDateString("en-GB", { month: "short" });
  expect(tiles[0]).toBe(`LEADS THIS MONTH186▲ 24% vs ${lastMonth}`);
  expect(tiles[1]).toBe(`AVG FIRST RESPONSE2m 41s▼ 3m 10s in ${lastMonth}`);
  expect(tiles[2]).toBe("QUALIFIED RATE41%▲ 6 pts");
  expect(tiles[3]).toBe("WON₹14.6L12 deals");
  expect([...container.querySelectorAll(".rp-funnel > div")].map((row) => row.textContent)).toEqual(["New186", "Qualified76", "Meeting38", "Proposal21", "Won12"]);
  expect(container.textContent).toContain("Leads wait 3.2 days in Proposal");
  expect([...container.querySelectorAll(".rp-sources tbody tr")].map((row) => row.textContent)).toEqual(["Meta ads11238%", "Website5052%"]);
  expect(container.textContent).toContain("No answer30");
  const tabs = [...container.querySelectorAll('[aria-label="Team member"] [role="tab"]')];
  expect(tabs.map((tab) => tab.textContent)).toEqual(["Whole team", "Ravi"]);
  await act(async () => tabs[1].click());
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/crm/performance", { params: expect.objectContaining({ sales_agent_id: "a1" }) });
});
