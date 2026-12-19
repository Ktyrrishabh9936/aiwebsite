import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Automations from "./Automations";
import AutomationEdit, { ordered, whenText } from "./AutomationEdit";
import AutomationChat from "./AutomationChat";
import api from "../../lib/api";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useParams: () => ({ automationId: "a1" }), useNavigate: () => mockNavigate, useOutletContext: () => ({ ws: { id: "w1", name: "Acme" } }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));

const out = (row) => ({ at: "", anchor: "enrol", condition: "always", parent: "", subject: "", label: "", kind_label: { email: "Email", whatsapp: "WhatsApp", call: "AI call", notify: "Notify you" }[row.kind],
  condition_label: "Always", plan: "all", plan_label: "All plans", locked: false, unavailable: false, manual: row.kind === "whatsapp", ...row });
const STEPS = [out({ id: "c1", kind: "call", offset_minutes: 0, message: "Understand what they need", when: "0 min", label: "Qualifying call" }),
  out({ id: "w1", kind: "whatsapp", offset_minutes: 5, message: "Hi {{first_name}}, just tried calling you", when: "+5 min", label: "missed call" }),
  out({ id: "e1", kind: "email", offset_minutes: 1440, at: "19:00", subject: "Hello from {{business}}", message: "A short note", when: "day 1, 7 pm" })];
const RULES = { calling_hours: { start: "10:00", end: "19:00" }, days_off: [6], max_calls_per_lead_per_day: 2, stop_on_reply: true, handover: "", send_notes: "", timezone: "Asia/Kolkata" };
const AUTO = { id: "a1", name: "New lead — no response", enabled: false, trigger: { type: "lead_added" }, trigger_text: "When a lead is added · stops when they answer or call back", template: "new_lead",
  summary: "Balanced · 10 touches over 14 days", steps: STEPS, stats: { leads: 3, replied: 1, reply_rate: 33 } };
const PAGE = { automations: [AUTO], stats: { touches_week: 12, leads: 3, replied: 1, reply_rate: 33, best_touch: { label: "AI call · 0 min", replies: 1 }, active: 0, limit: 1 }, rules: RULES,
  plan: { id: "growth", name: "Growth", limit: 1, active: 0, calls: "all", pro_steps: false },
  plans: [{ id: "free", name: "Free", limit: 1, note: "Email and WhatsApp." }, { id: "growth", name: "Growth", limit: 1, note: "All channels." }, { id: "growth_pro", name: "Growth Pro", limit: null, note: "Branches on call result." }],
  templates: [{ key: "meeting", name: "Meeting reminders", summary: "4 nudges before", trigger_text: "When a meeting is booked" }], stages: [{ key: "proposal", label: "Proposal" }],
  outbox: [{ id: "r1", lead_id: "l1", lead_name: "Priya Sharma", message: "Hi Priya, just tried calling you", wa_link: "https://wa.me/919800000001?text=Hi", at: "2026-12-07T06:00:00Z" }], tokens: { first_name: "First name", business: "Business" }, persistence: {} };
const DETAIL = { ...AUTO, preview: { lead: "Priya Sharma", meeting: "", rows: [{ at: "x", when: "Tue 11:30 AM", kind: "call", kind_label: "AI call", label: "Qualifying call", condition: "always", message: "Understand what they need", subject: "" }] },
  suggestion: null, plan: { id: "growth", pro_steps: false, calls: "all" }, stages: PAGE.stages, tokens: { first_name: "First name", business: "Business", meeting_time: "Meeting time", join_link: "Join link" },
  conditions: [{ key: "always", label: "Always" }, { key: "link_not_opened", label: "Join link not opened" }, { key: "nobody_joined", label: "Nobody joined", unavailable: true },
    { key: "call_answered", label: "Call answered" }, { key: "call_not_answered", label: "No answer / busy" }] };
const SETUP = { flows: { gentle: STEPS.slice(0, 2), balanced: STEPS, persistent: STEPS }, rules: RULES, plan: { id: "growth", name: "Growth", limit: 1, active: 0 }, items: [{ name: "Brochure", use: "on call or email" }],
  booking_link: "https://cal.example/acme", business: "Acme", what_you_do: "" };

let root, container;
const flush = () => act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); });
const button = (text, scope = container) => [...scope.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const click = async (node) => { await act(async () => { node.click(); }); await flush(); };
const show = async (element) => { await act(async () => { root.render(element); }); await flush(); };
const type = async (node, value) => { await act(async () => { const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value").set; set.call(node, value); node.dispatchEvent(new Event(node.tagName === "SELECT" ? "change" : "input", { bubbles: true })); }); };

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/automations") ? PAGE : url.endsWith("/materials") ? SETUP : DETAIL }));
  api.post.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/toggle") ? { ...DETAIL, enabled: true } : url.endsWith("/setup/answer") ? { understood: true, handover: "When they ask for a discount" } : DETAIL }));
  api.put.mockImplementation((url, body) => Promise.resolve({ data: url.endsWith("/rules") ? { ...RULES, ...body } : { ...DETAIL, ...body, steps: body.steps.map((row) => out({ ...row, when: "x" })) } }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

test("the list shows each automation, the rules, the plan limit and the WhatsApp messages waiting for the owner", async () => {
  await show(<Automations />);
  expect(container.querySelector(".am-crumb")).toBeNull(); // the top bar shows "AI crew › Automations"
  expect(container.querySelector('[data-testid="am-active"]').textContent).toBe("0 of 1");
  const card = container.querySelector('[data-testid="automation-a1"]');
  expect([...card.querySelectorAll(".am-chip")].map((node) => node.textContent)).toEqual(["AI call · 0 min", "WhatsApp · +5 min", "Email · day 1, 7 pm"]);
  expect(card.textContent).toContain("3 leads in it · 33% answered a call");
  expect(container.textContent).toContain("10 am – 7 pm");
  expect(container.textContent).toContain("Growth · your plan");
  const open = [...container.querySelectorAll("a")].find((node) => node.textContent === "Open WhatsApp");
  expect(open.getAttribute("href")).toBe("https://wa.me/919800000001?text=Hi");
  await click(button("Mark as sent"));
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/automations/outbox/r1/sent");
});

test("switching on asks first, because real calls and emails start", async () => {
  await show(<Automations />);
  await click(container.querySelector('[role="switch"]'));
  expect(api.post).not.toHaveBeenCalled();
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain("gets its AI calls and emails for real");
  expect(dialog.textContent).toContain("WhatsApp steps are not sent by the app");
  await click(button("Switch on", dialog));
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/automations/a1/toggle", { enabled: true });
});

test("step timing reads the same as on the server, and branches follow their call", () => {
  expect(whenText({ offset_minutes: 0 }, "lead_added")).toBe("0 min");
  expect(whenText({ offset_minutes: 180 }, "lead_added")).toBe("+3 h");
  expect(whenText({ offset_minutes: 1440, at: "19:00" }, "lead_added")).toBe("day 1, 7 pm");
  expect(whenText({ offset_minutes: -60, anchor: "meeting" }, "meeting")).toBe("1 h before");
  expect(whenText({ offset_minutes: 0, anchor: "enrol" }, "meeting")).toBe("At booking");
  expect(whenText({ parent: "c1", condition: "call_not_answered" }, "lead_added")).toBe("↳ if no answer");
  expect(ordered([{ id: "a" }, { id: "b" }, { id: "x", parent: "a" }]).map((row) => row.id)).toEqual(["a", "x", "b"]);
});

test("the grid marks WhatsApp as sent by the owner, adds a locked branch and saves before turning on", async () => {
  await show(<AutomationEdit />);
  expect(container.querySelector(".am-crumb").textContent).toBe("AI crew › Automations › New lead — no response");
  expect(container.querySelector('[data-testid="step-2"]').textContent).toContain("You send it: opens WhatsApp");
  expect(container.querySelector('[data-testid="step-2"] .am-token').textContent).toBe("First name");
  expect(container.querySelector('[data-testid="step-1"]').textContent).toContain("Your voice agent");

  await click(button("+ Add branch"));
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog.querySelector('[aria-label="Send if"]').value).toBe("call_not_answered");
  await type(dialog.querySelector('[aria-label="Message"]'), "Sorry we missed you");
  await click(button("Done", dialog));
  const branch = container.querySelector('[data-testid="step-1a"]');
  expect(branch.textContent).toContain("↳ if no answer");
  expect(branch.textContent).toContain("🔒 Growth Pro");

  await click(button("Save and turn on"));
  const [url, body] = api.put.mock.calls[0];
  expect(url).toBe("/workspaces/w1/automations/a1");
  expect(body.steps.map((row) => row.kind)).toEqual(["call", "whatsapp", "whatsapp", "email"]);
  expect(body.steps[1]).toMatchObject({ parent: "c1", condition: "call_not_answered", message: "Sorry we missed you" });
  expect(api.post).not.toHaveBeenCalled();
  await click(button("Switch on", container.querySelector('[role="dialog"]')));
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/automations/a1/toggle", { enabled: true });
});

test("AI chat mode changes the steps on screen without saving", async () => {
  api.post.mockImplementation(() => Promise.resolve({ data: { reply: "I removed the WhatsApp step.", changes: ["Step 2 removed: WhatsApp"], steps: [STEPS[0], STEPS[2]] } }));
  await show(<AutomationEdit />);
  await click(button("AI chat"));
  await type(container.querySelector('[aria-label="Tell the AI what to change"]'), "drop the whatsapp");
  await click(button("Send"));
  expect(api.post.mock.calls[0][0]).toBe("/workspaces/w1/automations/a1/assist");
  expect(api.post.mock.calls[0][1].message).toBe("drop the whatsapp");
  expect(container.querySelector(".am-receipt").textContent).toBe("✓ Step 2 removed: WhatsApp");
  expect(container.querySelectorAll(".am-list")[0].querySelectorAll("li")).toHaveLength(2);
  expect(api.put).not.toHaveBeenCalled();
});

test("the chat setup asks four questions, then saves the rules and a switched-off draft", async () => {
  await show(<AutomationChat />);
  expect(container.textContent).toContain("4 quick questions");
  expect(container.textContent).not.toContain("2 · How persistent");
  await click(button("9 am – 9 pm"));
  await click(button("Gentle · 5 touches"));
  expect(container.querySelector("aside .am-list").querySelectorAll("li")).toHaveLength(2);
  expect(container.textContent).toContain("Booking link");
  await click(button("Use all of these"));
  expect(api.put).not.toHaveBeenCalled();
  await type(container.querySelector('[aria-label="Your answer"]'), "when they ask for a discount");
  await click(button("Send"));
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/automations/setup/answer", { question: "handover", text: "when they ask for a discount" });
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/automations/rules", { calling_hours: { start: "09:00", end: "21:00" }, days_off: [6], handover: "When they ask for a discount", send_notes: "Brochure, Booking link" });
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/automations", { template: "new_lead", persistence: "gentle" });
  expect(container.textContent).toContain("Growth includes 1 automation.");
  await click(button("Turn on new-lead flow"));
  expect(api.post).not.toHaveBeenCalledWith("/workspaces/w1/automations/a1/toggle", { enabled: true });
  await click(button("Switch on", container.querySelector('[role="dialog"]')));
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/automations/a1/toggle", { enabled: true });
  expect(mockNavigate).toHaveBeenCalledWith("/app/w/w1/agents/automations");
});

test("the list asks whether the lead joined before a no-show step runs, and applies a timing tip only on Apply", async () => {
  const page = { ...PAGE, outbox: [{ id: "q1", lead_id: "l1", lead_name: "Priya Sharma", message: "Did Priya Sharma join the meeting?", wa_link: "", ask: "no_show", at: "2026-12-07T06:00:00Z" }],
    suggestion: { key: "evening_call", automation_id: "a1", step_id: "s3", text: "Leads answer evening calls more often here: 67% after 5 pm against 17% earlier.", action: "Move the day 1 call to 6:30 pm.", why: "4 of 6 answered after 5 pm." } };
  api.get.mockImplementation(() => Promise.resolve({ data: page }));
  await show(<Automations />);
  expect(container.textContent).not.toContain("WhatsApp messages for you to send");
  expect(container.textContent).toContain("Pulse: Leads answer evening calls more often here");
  expect(container.textContent).not.toContain("4 of 6 answered");
  await click(button("See why"));
  expect(container.textContent).toContain("4 of 6 answered after 5 pm.");
  expect(api.post).not.toHaveBeenCalled();
  await click(button("Apply"));
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/automations/a1/suggestion", { key: "evening_call", step_id: "s3" });
  await click(button("Nobody joined"));
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/automations/outbox/q1/joined", { joined: false });
});
