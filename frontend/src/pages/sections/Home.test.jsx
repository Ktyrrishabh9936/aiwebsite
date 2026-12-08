import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Home from "./Home";
import api from "../../lib/api";

const mockRun = jest.fn();
const mockShell = { zone: "UTC", reloadCounts: jest.fn(), analytics: { status_counts: { new: 14, ai_qualified: 9, won: 6, lost: 3 }, today_totals: { leads: 4 } } };
let mockParams = new URLSearchParams();
const mockSetParams = jest.fn();
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: { id: "w1", name: "Website leads" }, shell: mockShell }), useSearchParams: () => [mockParams, mockSetParams], Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Sarah Mitchell" } }) }));
jest.mock("../../components/AiStatus", () => ({ useAiStatus: () => ({ state: "untested", run: mockRun }), aiErrorMessage: (error) => error.message }));
jest.mock("../../components/ChatText", () => ({ ChatText: ({ text }) => <span>{text}</span> }));
jest.mock("../../lib/managerAgent", () => ({ conversationId: () => "conversation", newManagerId: () => "request", loadManagerConversation: jest.fn(async () => ({ messages: [] })) }));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const now = new Date();
const at = (hour) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, 30)).toISOString();
const today = () => ({
  settings: { timezone: "UTC" }, run: { created_at: at(0) },
  actions: [
    { id: "a1", kind: "email", status: "awaiting_approval", lead_name: "Priya Sharma", agent_name: "Ping", scheduled_for: at(16), payload: { subject: "Proposal: Website redesign", body: "Hi Priya, thanks for the call." } },
    { id: "a2", kind: "call", status: "scheduled", lead_name: "Rahul K.", agent_name: "Rova", scheduled_for: at(10), reason: "New lead" },
    { id: "a3", kind: "task", status: "awaiting_admin", lead_name: "Dev R." },
  ],
  meetings: [{ id: "m1", lead_name: "Omar Haddad", topic: "Cedar Health", status: "confirmed", start: at(14) }, { id: "m2", lead_name: "Old", status: "cancelled", start: at(15) }],
});

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.includes(text));

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/ai-ops/today") ? today()
    : { states: [{ key: "new", label: "New" }, { key: "ai_qualified", label: "AI Qualified" }, { key: "won", label: "Won" }, { key: "lost", label: "Lost" }] } }));
  api.post.mockResolvedValue({ data: {} });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the brief, approvals, plan, pipeline and meetings come from the workspace's real data", async () => {
  await act(async () => root.render(<Home />));
  await flush();
  const text = container.textContent;
  expect(text).toMatch(/Good (morning|afternoon|evening), Sarah\. 4 new leads came in today\./);
  expect(text).toContain("9 are qualified");
  expect(text).toContain("I need you for 2 things.");
  expect(text).toContain("NEEDS YOUR APPROVAL · EMAIL");
  expect(text).toContain("To Priya Sharma");
  expect(text).toContain("“Hi Priya, thanks for the call.”");
  expect(text).toContain("1 lead request to answer");
  const glance = container.querySelector('[aria-label="Today at a glance"]');
  expect(glance.textContent).toContain("2 approvals waiting for you");
  expect(glance.textContent).toContain("Rova calls 1 lead");
  expect([...glance.querySelectorAll(".hm-pipe > div")].map((row) => row.textContent)).toEqual(["New14", "AI Qualified9", "Won6"]);
  expect(glance.textContent).toContain("Omar Haddad");
  expect(glance.textContent).toContain("14:30");
  expect(glance.textContent).not.toContain("Old");

  await act(async () => button("Approve and send").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/ai-ops/actions/a1/approve");
});

test("a message goes to the AI Manager and its reply streams into the chat", async () => {
  mockRun.mockImplementation(async (message, history, onText) => { onText("3 leads went cold."); return "3 leads went cold."; });
  await act(async () => root.render(<Home />));
  await flush();
  await act(async () => button("How is this month going?").click());
  await flush();
  expect(mockRun).toHaveBeenCalledWith("How is this month going?", [], expect.any(Function), { agentMode: true, conversationId: "conversation", requestId: "request", onEvent: expect.any(Function) });
  expect(container.querySelector(".hm-user").textContent).toBe("How is this month going?");
  expect(container.textContent).toContain("3 leads went cold.");
  expect(mockShell.reloadCounts).toHaveBeenCalled();
});

test("a request handed over in the address is sent to the AI Manager once and then removed", async () => {
  mockParams = new URLSearchParams("ask=Look at these 2 leads together");
  mockSetParams.mockImplementation((change) => { mockParams = change(mockParams); });
  mockRun.mockResolvedValue();
  await act(async () => root.render(<Home />));
  await flush();
  expect(mockRun).toHaveBeenCalledTimes(1);
  expect(mockRun.mock.calls[0][0]).toBe("Look at these 2 leads together");
  expect(mockSetParams).toHaveBeenCalledWith(expect.any(Function), { replace: true });
  expect(mockParams.get("ask")).toBeNull();
  await act(async () => root.render(<Home />));
  await flush();
  expect(mockRun).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("Look at these 2 leads together");
});
