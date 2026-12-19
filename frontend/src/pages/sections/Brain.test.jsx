import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Brain from "./Brain";
import BrainHistory, { compare } from "./BrainHistory";
import api from "../../lib/api";

let mockWs, mockSearch;
const mockRefresh = jest.fn();
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: mockWs, refresh: mockRefresh }), useSearchParams: () => [new URLSearchParams(mockSearch)],
  Navigate: ({ to }) => <p data-testid="redirect">{to}</p>, Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), put: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("../../components/BrainConversation", () => ({ __esModule: true, default: () => <p>Brain coach conversation</p> }));

const BRAIN = { _source_url: "https://northlight.studio/", _pages_crawled: ["a", "b"], custom_section: { keep: "me" },
  business_profile: { company_name: "Northlight Studio", industry: "Design agency", offers: ["Website redesign", "Brand identity"] },
  organization: { bank_details: "HDFC 1234", document_accent_color: "#0E1B2C" },
  brand_identity: { voice: "Calm", tone_words: ["Confident", "Warm"] },
  audience: { icps: [{ name: "Funded startup founders", pains: ["No time"], objections: ["Price"] }], buying_triggers: ["New funding round"] },
  decision_memory: { notes: ["Proposals before 11 AM"], approved: ["Morning calls"] } };
const V = (number, brain, extra = {}) => ({ id: `v${number}`, number, source: "edit", source_label: "Your edit", author: "Sarah", note: "", created_at: `2026-12-0${number}T05:00:00+00:00`, brain, ...extra });
const VERSIONS = { total: 3, versions: [
  V(3, { audience: { icps: [{ name: "Founders", objections: ["Price", "Need to wait for the board"] }] }, goals_constraints: { priorities: ["Fill Q1; push bundles"] } }),
  V(2, { audience: { icps: [{ name: "Founders", objections: ["Price"] }] }, goals_constraints: { priorities: ["Fill Q1"] } }, { source: "website", source_label: "Re-trained from website", author: "", note: "14 pages read" }),
  V(1, { audience: { icps: [{ name: "Founders", objections: ["Price"] }] } }, { source: "start", source_label: "Starting point", author: "" })] };
const LEARNING = { can_edit: true, pending: null, settings: { frequency: "off", custom_days: 10, apply: "approve", next_at: null, last_at: null, last_summary: "" } };
const PENDING = { id: "p1", created_at: "2026-12-01T05:00:00+00:00", summary: "added 1 objection", basis: "22 calls and 4 lost deals", groups: [{ label: "Audience › Funded startup founders › Objections", added: ["Need board sign-off"] }] };
let learningData;
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const type = (field, value) => act(async () => { Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });
const field = (label) => [...container.querySelectorAll("label.bn-field")].find((node) => node.firstChild.textContent === label).querySelector("input, textarea");

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true; mockSearch = "";
  mockWs = { id: "w1", name: "Website leads", website_url: "https://northlight.studio/", brain_status: "ready", brain: BRAIN };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  learningData = LEARNING;
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/brain/learning") ? learningData : VERSIONS })); api.put.mockResolvedValue({ data: {} }); api.post.mockResolvedValue({ data: { ok: true } });
  window.confirm = jest.fn(() => true);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the brain shows every section with its status, and saves edits without losing hidden data", async () => {
  await act(async () => root.render(<Brain />));
  await flush();
  expect(container.querySelector("h1").textContent).toBe("Business brain");
  expect([...container.querySelectorAll('[aria-label="Brain sections"] a')].map((node) => node.textContent)).toEqual(["Organisation✓", "Brand identity✓", "Audience & ICPs1", "Goals & constraintsAdd", "Rules and lessons2"]);
  expect(field("Offers").value).toBe("Website redesign · Brand identity");
  expect(container.querySelector('[aria-label="ICP name"]').value).toBe("Funded startup founders");
  const text = container.textContent;
  expect(text).toContain("PAINSNo time×");
  expect(text).toContain("BUYING TRIGGERSNew funding round×");   // the old workspace-wide list now sits in the first ICP
  expect(text).toContain("● TRAINEDFrom northlight.studio2 pages read. Your edits here are kept when you re-train.");
  expect(container.querySelector(".bn-head p").textContent).toBe("What the AI knows about your business. Learning from your pipeline is off until you set a schedule.");
  expect(text).toContain("reads call summaries and results");
  expect(text).not.toContain("Publishing cadence");
  expect(text).not.toContain("Ping");
  // Company details have one home: read-only here, edited in Settings › CRM setup.
  expect(container.querySelector('[data-testid="brain-domain-organization"]').textContent).toContain("Bank detailsHDFC 1234");
  expect(container.querySelector('[data-testid="brain-domain-organization"] input, [data-testid="brain-domain-organization"] textarea')).toBeNull();
  expect(container.querySelector('[data-testid="brain-domain-organization"] a').getAttribute("href")).toBe("/app/w/w1/settings/crm/organisation");
  expect(text).toContain("Proposals before 11 AMRememberRemove");
  expect(text).not.toContain("Evidence");
  expect(text).not.toContain("Founders");
  expect(text).not.toContain("Brand colours");
  expect(text).toContain("The calling agent reads Organisation");
  expect(text).toContain("Version history (v3)");
  expect(container.querySelector('a[href="/app/w/w1/brain/history"]')).toBeTruthy();
  expect(container.querySelector('a[href="/app/w/w1/brain/strategy"]').textContent).toBe("Build sales strategy");
  expect(button("Save changes")).toBeUndefined();

  await type(field("Offers"), "Website redesign; Monthly care");
  await type(field("Restrictions"), "No discounts above 10%");
  await type(container.querySelector('[aria-label="Add to tone words"]'), "Specific");
  await act(async () => container.querySelector('[aria-label="Add to tone words"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await act(async () => container.querySelector('[aria-label="Remove Morning calls"]').click());
  await act(async () => button("Save changes").click());
  await flush();
  const saved = api.put.mock.calls[0][1].brain;
  expect(api.put.mock.calls[0][0]).toBe("/workspaces/w1/brain");
  expect(saved.business_profile.offers).toEqual(["Website redesign", "Monthly care"]);
  expect(saved.goals_constraints).toEqual({ restrictions: ["No discounts above 10%"] });
  expect(saved.brand_identity.tone_words).toEqual(["Confident", "Warm", "Specific"]);
  expect(saved.decision_memory).toEqual({ notes: ["Proposals before 11 AM"] });
  expect(saved.audience).toEqual({ icps: [{ name: "Funded startup founders", pains: ["No time"], objections: ["Price"], buying_triggers: ["New funding round"] }] });
  expect(saved.organization.bank_details).toBe("HDFC 1234");
  expect(saved.custom_section).toEqual({ keep: "me" });
  expect(saved._pages_crawled).toEqual(["a", "b"]);
  expect(mockRefresh).toHaveBeenCalled();
});

test("the JSON editor, the brain coach, re-training and the old sales tab still work", async () => {
  await act(async () => root.render(<Brain />));
  await flush();
  await act(async () => button("Advanced editor (JSON)").click());
  await type(container.querySelector('[data-testid="brain-json-editor"]'), '{"business_profile":{"company_name":"New name"}}');
  await act(async () => button("Save JSON").click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/brain", { brain: { business_profile: { company_name: "New name" }, _source_url: BRAIN._source_url, _pages_crawled: BRAIN._pages_crawled } });
  expect(container.querySelector('[role="dialog"]')).toBeNull();

  await act(async () => button("Teach by conversation").click());
  expect(container.textContent).toContain("Brain coach conversation");
  expect(container.querySelector(".bn-grid")).toBeNull();
  await act(async () => button("Back to the brain").click());

  await act(async () => button("Re-train from website").click());
  await flush();
  expect(window.confirm).not.toHaveBeenCalled();   // edits are merged back in, so there is nothing to warn about
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/rebrain");

  mockSearch = "tab=sales";
  await act(async () => root.render(<Brain />));
  expect(container.querySelector('[data-testid="redirect"]').textContent).toBe("strategy");
});

test("learning from the pipeline starts off, asks before automatic updates, and waits for the owner's approval", async () => {
  mockWs = { ...mockWs, brain: { ...BRAIN, _trained_at: "2026-12-02T05:00:00+00:00", decision_memory: { learned: [{ text: "Fixed scope closes faster", source: "Learned from 6 calls", at: "2026-11-01T05:00:00+00:00" }] } } };
  await act(async () => root.render(<Brain />));
  await flush();
  const card = container.querySelector('[aria-label="Learn from your pipeline"]');
  expect([...card.querySelectorAll('[aria-label="How often"] label')].map((node) => node.textContent)).toEqual(["Weekly", "Every 15 days", "Monthly", "Custom"]);
  expect(card.querySelectorAll('[aria-label="How often"] input:checked').length).toBe(0);
  expect(card.querySelector('[name="bn-apply"]:checked').parentNode.textContent).toBe("Show me the changes to approve first");
  expect(card.textContent).toContain("No schedule yet.");
  expect(container.textContent).toContain("Last trained 2 Dec · 2 pages read.");
  expect(container.textContent).toContain("Fixed scope closes fasterLearned from 6 calls · 1 NovRemove");

  api.put.mockResolvedValue({ data: { ...LEARNING, settings: { ...LEARNING.settings, frequency: "15d", next_at: "2026-12-15T05:00:00+00:00", last_at: "2026-12-01T05:00:00+00:00", last_summary: "added 2 objections, 1 buying trigger" } } });
  await act(async () => card.querySelectorAll('[name="bn-frequency"]')[1].click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/brain/learning", { frequency: "15d", custom_days: 10, apply: "approve" });
  expect(card.textContent).toContain("Next update: 15 December · Last: 1 Dec — added 2 objections, 1 buying trigger");

  window.confirm = jest.fn(() => false);
  await act(async () => card.querySelectorAll('[name="bn-apply"]')[1].click());
  expect(window.confirm).toHaveBeenCalled();
  expect(api.put).toHaveBeenCalledTimes(1);   // declined: automatic updates stay off

  api.post.mockResolvedValue({ data: { ...LEARNING, pending: PENDING, outcome: "pending" } });
  await act(async () => button("Update now").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/brain/learning/run");
  const proposal = container.querySelector('[data-testid="brain-proposal"]');
  expect(proposal.textContent).toContain("Learned from 22 calls and 4 lost deals");
  expect(proposal.textContent).toContain("Need board sign-off");
  expect(mockRefresh).not.toHaveBeenCalled();
  api.post.mockResolvedValue({ data: { ...LEARNING, pending: null, outcome: "approved", number: 4 } });
  await act(async () => button("Approve changes").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/brain/learning/proposals/p1/approve");
  expect(mockRefresh).toHaveBeenCalled();
  expect(container.querySelector('[data-testid="brain-proposal"]')).toBeNull();
});

test("saving is paused while the website is being read", async () => {
  mockWs = { ...mockWs, brain_status: "building" };
  await act(async () => root.render(<Brain />));
  await flush();
  expect(container.querySelector('[role="status"]').textContent).toContain("Saving is paused");
  await type(field("Industry"), "Studio");
  expect(button("Save changes").disabled).toBe(true);
  expect(button("Re-train from website").disabled).toBe(true);
});

test("compare lists what was added and removed between two brains", () => {
  expect(compare(VERSIONS.versions[1].brain, VERSIONS.versions[0].brain)).toEqual([
    { label: "Audience · Founders · objections", same: ["Price"], added: ["Need to wait for the board"], removed: [] },
    { label: "Goals · priorities", same: [], added: ["Fill Q1; push bundles"], removed: ["Fill Q1"] }]);
});

test("version history lists versions, compares them and restores an earlier one", async () => {
  await act(async () => root.render(<BrainHistory />));
  await flush();
  expect(api.get).toHaveBeenCalledWith("/workspaces/w1/brain/versions");
  expect([...container.querySelectorAll(".bn-version")].map((node) => node.textContent)).toEqual([
    "v3Current3 Dec+1 objections · priorities changedYour edit · Sarah", "v22 Dec+1 prioritiesRe-trained from website · 14 pages read", "v11 DecBrain before version historyStarting point"]);
  const diff = container.querySelector(".bn-diff");
  expect(diff.querySelector("h2").textContent).toBe("v3 compared with v2");
  expect([...diff.querySelectorAll(".bn-row")].map((node) => `${node.dataset.kind || "same"}:${node.lastChild.textContent}`)).toEqual([
    "same:Price", "add:Added: Need to wait for the board", "remove:Removed: Fill Q1", "add:Added: Fill Q1; push bundles"]);
  expect(button("Restore v3")).toBeUndefined();

  const select = diff.querySelector("select");
  await act(async () => { select.value = "v1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(diff.querySelector("h2").textContent).toBe("v3 compared with v1");
  await act(async () => button("Restore v1").click());
  await flush();
  expect(window.confirm).toHaveBeenCalled();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/brain/versions/v1/restore");
  expect(mockRefresh).toHaveBeenCalled();
  expect(api.get).toHaveBeenCalledTimes(2);
});

test("keep the best version shows results, the best badge and the suggestion, and automatic switching needs a clear yes", async () => {
  const result = (qualified, won) => ({ leads: 40, calls: 40, qualified_rate: qualified, won_rate: won, days: 8 });
  const scored = { ...VERSIONS, versions: [{ ...VERSIONS.versions[0], results: result(41, 33), source: "pipeline", source_label: "Pipeline update", author: "", note: "learned from 22 calls and 4 lost deals" },
    { ...VERSIONS.versions[1], results: result(38, 30) }, { ...VERSIONS.versions[2], results: result(44, 36) }],
    keep_best: { trial_days: 15, judge: "won", mode: "suggest", wait_until: null, min_calls: 30, best_id: "v1", can_edit: true,
      suggestion: { best_id: "v1", best_number: 1, current_number: 3, days: 8, wait_days: 7, trial_over: false, best: { qualified_rate: 44, won_rate: 36 }, current: { qualified_rate: 41, won_rate: 33 } } } };
  api.get.mockResolvedValue({ data: scored });
  await act(async () => root.render(<BrainHistory />));
  await flush();
  const cards = [...container.querySelectorAll(".bn-version")].map((node) => node.textContent);
  expect(cards[0]).toContain("Pipeline updateQualified 41%Proposal → won 33%");
  expect(cards[2]).toContain("★ Best results");
  expect(container.querySelector(".bn-diff-head p").textContent).toBe("Pipeline update · 3 Dec · learned from 22 calls and 4 lost deals");
  expect(container.querySelector(".bn-diff-group").textContent).toBe("Audience › Founders › objections");
  expect([...container.querySelectorAll(".bn-diff select option")].map((node) => node.textContent)).toEqual(["v2 · 2 Dec", "v1 · best results"]);
  expect(container.querySelector('[data-testid="best-suggestion"]').textContent).toContain("v1 qualified 44% of leads and won 36% of proposals. v3 is at 41% and 33% after 8 days. Restore v1 and keep v3’s new objections?");
  expect(container.textContent).toContain("Each version needs at least 30 calls before it’s compared.");
  expect(container.querySelector('[name="bn-keep-mode"]:checked').parentNode.textContent).toBe("Suggest a switch, I decide");

  window.confirm = jest.fn(() => false);
  await act(async () => container.querySelectorAll('[name="bn-keep-mode"]')[1].click());
  expect(api.put).not.toHaveBeenCalled();
  await act(async () => button("Wait 7 more days").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/brain/versions/keep-best/wait", { days: 7 });
  window.confirm = jest.fn(() => true);
  await act(async () => button("Restore v1 + keep objections").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/brain/versions/v1/restore", { keep_objections: true });
  await act(async () => button("Restore v1 · best results").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/brain/versions/v1/restore");
});

test("version history explains an empty history and a missing backend", async () => {
  api.get.mockResolvedValue({ data: { versions: [], total: 0 } });
  await act(async () => root.render(<BrainHistory />));
  await flush();
  expect(container.textContent).toContain("No versions yet.");
  api.get.mockRejectedValue({ response: { status: 404 } });
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () => root.render(<BrainHistory />));
  await flush();
  expect(container.querySelector('[role="alert"]').textContent).toContain("needs the updated backend");
});
