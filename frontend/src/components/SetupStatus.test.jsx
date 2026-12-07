import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SetupStatus from "./SetupStatus";
import api from "../lib/api";
import { groupRows } from "../pages/sections/DailyPlan";
import { pipelineStages } from "../pages/sections/Home";
import { ProposalCard } from "./ManagerProposal";

jest.mock("react-router-dom", () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>, useParams: () => ({ wsId: "w1" }), useSearchParams: () => [new URLSearchParams()],
  useOutletContext: () => ({ ws: { id: "w1" }, shell: {} }) }), { virtual: true });
jest.mock("../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Sarah" } }) }));
jest.mock("../components/AiStatus", () => ({ useAiStatus: () => ({ state: "untested", run: jest.fn() }), aiErrorMessage: (error) => error.message }));
jest.mock("../components/ChatText", () => ({ ChatText: ({ text }) => <span>{text}</span> }));
jest.mock("../components/DailyAiSettings", () => ({ __esModule: true, default: () => null }));
jest.mock("../lib/managerAgent", () => ({ conversationId: () => "c", newManagerId: () => "r", loadManagerConversation: jest.fn(async () => ({ messages: [] })) }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const ITEMS = [
  { key: "voice", level: "blocking", title: "No voice agent is connected, so the AI cannot call your leads.", how: "Start the free trial or connect your own Sarvam agent.", action: "Set up voice agent", href: "/app/w/w1/agents/voice", dismissible: false },
  { key: "lead_source", level: "setup", title: "No lead source is connected, so leads have to be added by hand.", how: "Connect Meta lead ads, a Google Sheet or a website form.", action: "Connect a source", href: "/app/w/w1/settings", dismissible: true },
  { key: "manager_line", level: "optional", title: "Your phone is not linked to the AI Manager line.", how: "Add your number.", action: "Add number", href: "/app/w/w1/settings/voice", dismissible: true },
];
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  sessionStorage.clear();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the strip shows the worst open item with its fix, and the rest behind a count", async () => {
  api.get.mockResolvedValue({ data: { items: ITEMS } });
  await act(async () => root.render(<SetupStatus wsId="w1" path="/app/w/w1" />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/setup-status");
  const strip = container.querySelector('[data-testid="setup-status"]');
  expect(strip.getAttribute("data-level")).toBe("blocking");
  expect(strip.textContent).toContain("AI calls are offNo voice agent is connected");
  expect(strip.querySelector("a").getAttribute("href")).toBe("/app/w/w1/agents/voice");
  await act(async () => button("2 more").click());
  const rows = [...container.querySelectorAll(".su-list li")];
  expect(rows.map((row) => row.getAttribute("data-level"))).toEqual(["blocking", "setup", "optional"]);
  // What stops AI calls cannot be hidden; the others can, until the tab closes.
  expect(rows[0].textContent).toContain("Stays until fixed");
  await act(async () => rows[1].querySelector("button").click());
  expect(container.querySelectorAll(".su-list li")).toHaveLength(2);
  expect(JSON.parse(sessionStorage.getItem("salesmars_setup_hidden_w1"))).toEqual(["lead_source"]);
});

test("nothing is shown when everything is set up or every open item was hidden", async () => {
  api.get.mockResolvedValue({ data: { items: [] } });
  await act(async () => root.render(<SetupStatus wsId="w1" path="/app/w/w1" />));
  await flush();
  expect(container.querySelector('[data-testid="setup-status"]')).toBeNull();
  sessionStorage.setItem("salesmars_setup_hidden_w2", JSON.stringify(["manager_line"]));
  api.get.mockResolvedValue({ data: { items: [ITEMS[2]] } });
  await act(async () => root.render(<SetupStatus wsId="w2" path="/app/w/w2" />));
  await flush();
  expect(container.querySelector('[data-testid="setup-status"]')).toBeNull();
});

test("three or more same actions at one time become one plan row; fewer stay separate", () => {
  const at = "2026-12-07T10:00:00+00:00";
  const email = (id, extra = {}) => ({ id, kind: "email", status: "awaiting_approval", agent_name: "Ping", scheduled_for: at, lead_name: `Lead ${id}`, ...extra });
  const rows = [email(1), email(2), { id: 9, kind: "call", status: "awaiting_approval", agent_name: "Rova", scheduled_for: at }, email(3), email(4, { agent_name: "Orbit" }), { id: 8, kind: "task", status: "suggested" }];
  const out = groupRows(rows);
  expect(out.map((entry) => (entry.items ? `group:${entry.items.length}` : entry.id))).toEqual(["group:3", 9, 4, 8]);
  expect([out[0].kind, out[0].agent]).toEqual(["email", "Ping"]);
  expect(groupRows(rows.slice(0, 2))).toHaveLength(2);
});

test("the pipeline card keeps the five design stages when the workspace has them", () => {
  const keys = (list) => pipelineStages(list.map((key) => ({ key }))).map((state) => state.key);
  expect(keys(["new", "contacted", "ai_qualified", "site_visit", "meeting", "proposal", "negotiation", "won", "lost"])).toEqual(["new", "ai_qualified", "meeting", "proposal", "won"]);
  expect(keys(["lead_in", "talking", "closing", "lost"])).toEqual(["lead_in", "talking", "closing"]);
});

test("on the home chat a list of leads reads as chips with a yes or not now answer", async () => {
  const reply = jest.fn();
  const groups = [{ title: "Schedule calls to 2 cold leads", count: 2, items: [{ name: "Rahul K.", detail: "Proposal" }, { name: "Ananya M.", detail: "Meeting" }] }];
  await act(async () => root.render(<ProposalCard chips groups={groups} onReply={reply} />));
  expect([...container.querySelectorAll(".mp-chips li")].map((chip) => chip.textContent)).toEqual(["Rahul K. · Proposal", "Ananya M. · Meeting"]);
  expect([...container.querySelectorAll("button")].map((node) => node.textContent)).toEqual(["Yes, schedule calls to 2 cold leads", "Not now"]);
  await act(async () => button("Not now").click());
  expect(reply).toHaveBeenCalledWith("Cancel. Don’t change anything.");
  // AI mode keeps the full confirmation card.
  await act(async () => root.render(<ProposalCard groups={groups} onReply={reply} />));
  expect([...container.querySelectorAll("button")].map((node) => node.textContent)).toEqual(["Confirm all 2 changes", "Review one by one", "Cancel"]);
});
