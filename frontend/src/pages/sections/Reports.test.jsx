import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Reports, { bottleneck, periodRange } from "./Reports";
import api from "../../lib/api";

jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1", currency: "INR" }, shell: { analytics: { this_month_totals: { payments_collected: "1460000" } } } }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn() } }));

const report = (leads, qualified) => ({ funnel: { total_leads: leads }, qualification: { qualified }, calling: { calls_attempted: 100, connected: 62, no_answer: 30, busy: 5, failed: 3 },
  sales: { converted: 12, stages: [{ key: "new", count: 110 }, { key: "ai_qualified", count: 38 }, { key: "meeting", count: 17 }, { key: "proposal", count: 9 }, { key: "won", count: 12 }, { key: "lost", count: 20 }] } });
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  const current = periodRange("month");
  api.get.mockImplementation((url, options) => Promise.resolve({ data: url.endsWith("/settings")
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
});

test("the report shows this month's tiles against the month before, the funnel and AI calling", async () => {
  await act(async () => root.render(<Reports />));
  await flush();
  const tiles = [...container.querySelectorAll(".cu-stats > div")].map((tile) => tile.textContent);
  expect(tiles[0]).toBe("LEADS THIS MONTH186▲ 24% vs the period before");
  expect(tiles[1]).toBe("AI CALLS ANSWERED62%62 of 100 calls");
  expect(tiles[2]).toBe("QUALIFIED RATE41%▲ 6 pts");
  expect(tiles[3]).toBe("WON₹14.6L12 deals · collected this month");
  expect([...container.querySelectorAll(".rp-funnel > div")].map((row) => row.textContent)).toEqual(["New186", "Qualified76", "Meeting38", "Proposal21", "Won12"]);
  expect(container.textContent).toContain("Only 41% of New leads reach Qualified");
  expect(container.querySelector(".rp-table").textContent).toContain("No answer30");
});
