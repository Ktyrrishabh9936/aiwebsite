import React, { act } from "react";
import { createRoot } from "react-dom/client";
import LeadJourney from "./LeadJourney";
import api from "../lib/api";

jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));

const STORY = { lead_id: "l1", lead_name: "Arjun", stage: "Qualified", now: "2026-12-19T10:00:00+00:00", counts: { done: 4, upcoming: 2, needs_you: 0 }, events: [
  { n: 0, kind: "start", at: "2026-12-19T08:00:00+00:00", state: "done", title: "Lead arrived", text: "Google Sheet", agent: "" },
  { n: 1, kind: "call", at: "2026-12-19T08:05:00+00:00", state: "done", title: "AI call · Talked", text: "Wants a 2BHK", agent: "Rova", recording: "https://rec.example/1.mp3" },
  { n: 2, kind: "qualify", at: "2026-12-19T08:10:00+00:00", state: "done", title: "Qualified", text: "Score 72 · Budget fits", agent: "Rova", tone: "good" },
  { n: 3, kind: "stage", at: "2026-12-19T08:11:00+00:00", state: "done", title: "Moved to Qualified", text: "From New", agent: "" },
  { n: 4, kind: "email", at: "2026-12-20T05:00:00+00:00", state: "upcoming", title: "Email · Nudge", text: "Proposal follow-up", agent: "Pitch", source: "automation", id: "r1", editable: true },
  { n: 5, kind: "call", at: "2026-12-21T05:00:00+00:00", state: "upcoming", title: "AI call · AI plan", text: "Check in", agent: "Ping", source: "action", id: "a9", editable: true, approvable: true }] };

let root, container;
const flush = () => act(async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); });
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; container = document.createElement("div"); container.className = "sm"; document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("a lead's journey shows its path, a chart of every event and the list with agents; a planned step can be changed or approved", async () => {
  api.get.mockResolvedValue({ data: STORY });
  await act(async () => root.render(<LeadJourney wsId="w1" leadId="l1" />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/ai-crew/leads/l1/journey");
  expect([...container.querySelectorAll(".lj-path b")].map((node) => node.textContent)).toEqual(["Arrived", "1 call", "Qualified", "Moved to Qualified", "Next: Email · Nudge"]);
  expect(container.querySelector(".lj-path [data-current] b").textContent).toBe("Moved to Qualified");
  expect([...container.querySelectorAll(".lj-lane-name")].map((node) => node.textContent)).toEqual(["Calls", "Messages", "Stage"]);
  expect(container.querySelectorAll(".lj-dot")).toHaveLength(6);
  expect([...container.querySelectorAll(".lj-day h3")].map((node) => node.textContent)).toContain("Planned");
  expect(container.querySelector('.lj-links a').getAttribute("href")).toBe("https://rec.example/1.mp3");
  expect([...container.querySelectorAll(".lj-agent")].map((node) => node.textContent)).toEqual(["Rova", "Rova", "Pitch", "Ping"]);

  api.post.mockResolvedValue({ data: {} });
  await act(async () => [...container.querySelectorAll(".lj-actions button")].find((node) => node.textContent === "Approve").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/a9/approve", {});

  await act(async () => [...container.querySelectorAll(".lj-path button")].find((node) => node.textContent === "Change").click());
  expect(document.querySelector(".md-box h2").textContent).toBe("Email · Nudge · Arjun");
  await act(async () => [...document.querySelectorAll(".md-box button")].find((node) => node.textContent === "Skip it").click());
  await flush();
  expect(api.post).toHaveBeenLastCalledWith("/workspaces/w1/ai-crew/steps/automation/r1", { skip: true });
});

test("a team member without access sees no journey", async () => {
  api.get.mockRejectedValue({ response: { status: 403 } });
  await act(async () => root.render(<LeadJourney wsId="w1" leadId="l1" />));
  await flush();
  expect(container.querySelector(".lj")).toBeNull();
});
