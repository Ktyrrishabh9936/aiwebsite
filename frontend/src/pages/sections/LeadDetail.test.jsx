import React, { act } from "react";
import { createRoot } from "react-dom/client";
import LeadDetail, { historyTitle } from "./LeadDetail";
import api from "../../lib/api";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useParams: () => ({ wsId: "w1", leadId: "l1" }), useNavigate: () => mockNavigate, useOutletContext: () => ({ ws: { id: "w1", currency: "INR" } }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../components/LeadQualificationPanel", () => () => <div data-testid="qualification" />);
jest.mock("../../components/LeadLabels", () => () => <div data-testid="labels" />);
jest.mock("../../components/ShareLead", () => () => <div data-testid="share" />);
jest.mock("../../components/OpportunitySelector", () => () => <div data-testid="opportunity" />);
jest.mock("../../components/LeadSmsCompose", () => ({ open }) => (open ? <div data-testid="sms" /> : null));
jest.mock("../../components/LeadWhatsAppCompose", () => ({ open }) => (open ? <div data-testid="whatsapp" /> : null));
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("../../lib/timezone", () => ({ inputToUtc: (value) => `${value}:00Z` }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));

const now = new Date().toISOString();
const LEAD = { id: "l1", status: "proposal", created_at: now, field_values: { full_name: "Priya Sharma", company: "Lumen Labs", phone: "+91 98201 44518", email: "priya@lumenlabs.io", source: "Meta ad" },
  qualification_score: 82, qualification_status: "qualified", sales_assignment: { sales_agent_name: "Sarah Mitchell" },
  lead_notes: [{ id: "n1", body: "Co-founder joins the next call.", author: "Sarah", source: "manual", created_at: now }, { id: "n2", summary: "Answered · qualified (82/100)", call_key: "c1", created_at: now }] };
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const type = (node, value) => act(() => { Object.getOwnPropertyDescriptor(node.constructor.prototype, "value").set.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true })); });

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/leads/l1") ? LEAD : url.endsWith("/settings") ? { states: [{ key: "proposal", label: "Proposal" }, { key: "won", label: "Won" }] }
    : url.endsWith("/insights") ? { next_action: "Lead with the 6-week launch plan.", signals: [] }
    : { l1: { last_response: "Wants the proposal by Wednesday.", last_response_at: now, next_action: { id: "r1", title: "Send the proposal", due_at: now, note: "" } } } }));
  api.patch.mockResolvedValue({ data: { ...LEAD, status: "won" } });
  api.post.mockResolvedValue({ data: { ...LEAD, lead_notes: [...LEAD.lead_notes, { id: "n3", body: "Bring 2 case studies.", author: "You", source: "manual", created_at: now }] } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the lead page shows the next action, qualification, insight, history, details and payments", async () => {
  await act(async () => root.render(<LeadDetail />));
  await flush();
  expect(container.querySelector("h1").textContent).toBe("Priya Sharma");
  expect(container.querySelector(".ld-head p").textContent).toBe("Lumen Labs · Proposal");
  const text = container.textContent;
  expect(text).toContain("Wants the proposal by Wednesday.");
  expect(text).toContain("Send the proposal");
  expect(text).toContain("82 / 100 · qualified");
  expect(text).toContain("Lead with the 6-week launch plan.");
  expect([...container.querySelectorAll(".lx-history li p:first-child")].map((row) => row.textContent.replace(/Today.*/, ""))).toEqual(["Note", "AI call"]);
  expect(text).toContain("Sales agentSarah Mitchell");
  expect(text).toContain("Convert this lead to a customer");
  expect(container.querySelector('a[href="tel:+919820144518"]')).not.toBeNull();
  expect(historyTitle({ source: "ai_manager" })).toBe("AI Manager");

  await act(async () => button("WhatsApp").click());
  expect(container.querySelector('[data-testid="whatsapp"]')).not.toBeNull();
});

test("an outcome, a note and a stage change are saved from the page", async () => {
  await act(async () => root.render(<LeadDetail />));
  await flush();
  await act(async () => button("Record the outcome").click());
  type(container.querySelector(".lx-inline input"), "Sent it");
  await act(async () => container.querySelector(".lx-inline").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/reminders/r1", { status: "done", outcome: "Sent it" });

  type(container.querySelector("textarea"), "Bring 2 case studies.");
  await act(async () => container.querySelector("textarea").form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1/notes", { body: "Bring 2 case studies." });
  expect(container.textContent).toContain("— Bring 2 case studies.");

  const select = container.querySelector("select");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "won"); select.dispatchEvent(new Event("change", { bubbles: true })); });
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/leads/l1", { status: "won" });
});
