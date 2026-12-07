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
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const type = (field, value) => act(async () => { Object.getOwnPropertyDescriptor(field.constructor.prototype, "value").set.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });
const field = (label) => [...container.querySelectorAll("label.bn-field")].find((node) => node.firstChild.textContent === label).querySelector("input, textarea");

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true; mockSearch = "";
  mockWs = { id: "w1", name: "Website leads", website_url: "https://northlight.studio/", brain_status: "ready", brain: BRAIN };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockResolvedValue({ data: VERSIONS }); api.put.mockResolvedValue({ data: {} }); api.post.mockResolvedValue({ data: { ok: true } });
  window.confirm = jest.fn(() => true);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the brain shows every section with its status, and saves edits without losing hidden data", async () => {
  await act(async () => root.render(<Brain />));
  await flush();
  expect(container.querySelector("h1").textContent).toBe("Business brain");
  expect([...container.querySelectorAll('[aria-label="Brain sections"] a')].map((node) => node.textContent)).toEqual(["Organisation✓", "Brand identity✓", "Audience & ICPs1", "Goals & constraintsAdd", "EvidenceAdd", "Decision memory2"]);
  expect(field("Offers").value).toBe("Website redesign · Brand identity");
  expect(container.querySelector('[aria-label="ICP name"]').value).toBe("Funded startup founders");
  const text = container.textContent;
  expect(text).toContain("PAINSNo time×");
  expect(text).toContain("✓ TRAINEDFrom northlight.studio2 pages read.");
  expect(text).toContain("Proposals before 11 AMNoteRemove");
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
  expect(window.confirm).toHaveBeenCalled();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/rebrain");

  mockSearch = "tab=sales";
  await act(async () => root.render(<Brain />));
  expect(container.querySelector('[data-testid="redirect"]').textContent).toBe("strategy");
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
