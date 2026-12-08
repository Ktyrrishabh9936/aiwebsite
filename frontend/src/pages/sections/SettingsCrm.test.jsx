import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsCrm from "./SettingsCrm";
import api from "../../lib/api";

const WS = { id: "w1", name: "Website leads" };
let mockSection = "stages";
jest.mock("react-router-dom", () => ({ useOutletContext: () => ({ ws: WS }), useParams: () => ({ section: mockSection }), Navigate: () => null, Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), put: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const STATES = [{ key: "new", label: "New", color: "blue", order: 1 }, { key: "ai_qualified", label: "Qualified", color: "amber", order: 2 }, { key: "won", label: "Won", color: "emerald", order: 3 }];
const SETTINGS = { states: STATES, fields: [{ key: "full_name", label: "Name", type: "text", required: true }, { key: "phone", label: "Phone", type: "phone", required: true }, { key: "budget", label: "Budget", type: "number" }, { key: "old", label: "Old", type: "text", active: false }],
  organization: { company_name: "Northlight" }, templates: [{ id: "t1", name: "Receipt", button_label: "Download Receipt", html: "<p>x</p>" }] };
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const button = (text) => [...document.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const type = (input, value) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockSection = "stages";
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/plivo/agents") ? { agents: [{ id: "a1", display_name: "Old flow", flow_id: "f-1", from_number: "+9111", is_default: true, readiness: { ready: true } }] } : SETTINGS }));
  api.put.mockImplementation((url, body) => Promise.resolve({ data: { ...SETTINGS, states: body.states } }));
  api.patch.mockResolvedValue({ data: SETTINGS });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("shows the lead fields section", async () => {
  mockSection = "fields";
  await act(async () => root.render(<SettingsCrm />));
  await flush();
  expect(document.querySelector('[aria-label="CRM settings"] [aria-current="page"]').textContent).toBe("Lead fields");
  expect([...document.querySelectorAll(".st-fields tr")].map((row) => row.textContent)).toEqual(["NameTextRequiredEdit", "PhonePhone + country codeRequiredEdit", "BudgetNumberEdit"]);
});

test("shows stages, renames a stage and reorders it", async () => {
  await act(async () => root.render(<SettingsCrm />));
  await flush();
  expect(document.querySelector('[aria-label="Settings sections"] [aria-current="page"]').textContent).toBe("CRM settings");
  expect([...document.querySelectorAll(".st-stages li > span:nth-child(3)")].map((node) => node.textContent)).toEqual(["New", "Qualified", "Won"]);
  await act(async () => document.querySelector('[aria-label="Edit Qualified"]').click());
  await type(document.querySelector('[aria-label="Stage name"]'), "Hot lead");
  await act(async () => button("Save").click());
  await flush();
  expect(api.put).toHaveBeenCalledWith("/workspaces/w1/crm/settings/states", { states: [STATES[0], { ...STATES[1], label: "Hot lead" }, STATES[2]] });
  expect(container.textContent).toContain("Hot lead");
  await act(async () => document.querySelector('[aria-label="Move Won up"]').click());
  await flush();
  expect(api.put.mock.calls[1][1].states.map((state) => [state.key, state.order])).toEqual([["new", 1], ["won", 2], ["ai_qualified", 3]]);
});

test("saves organisation details; Plivo agents are not on this page", async () => {
  mockSection = "organisation";
  await act(async () => root.render(<SettingsCrm />));
  await flush();
  await act(async () => button("Edit details").click());
  const name = [...document.querySelectorAll("label")].find((label) => label.textContent === "Legal name").querySelector("input");
  expect(name.value).toBe("Northlight");
  await type(name, "Northlight Studio LLP");
  await act(async () => button("Save details").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/crm/settings/organization", { company_name: "Northlight Studio LLP" });
  expect(button("Manage agents")).toBeUndefined();
  expect(container.textContent).not.toContain("Plivo");
});

test("picks a stage colour from six swatches", async () => {
  await act(async () => root.render(<SettingsCrm />));
  await flush();
  await act(async () => document.querySelector('[aria-label="Edit New"]').click());
  const swatches = [...document.querySelectorAll('[aria-label="Stage colour"] [role="radio"]')];
  expect(swatches.map((node) => node.getAttribute("data-color"))).toEqual(["blue", "cyan", "amber", "emerald", "red", "slate"]);
  await act(async () => swatches[1].click());
  await act(async () => button("Save").click());
  await flush();
  expect(api.put.mock.calls[0][1].states[0]).toEqual({ ...STATES[0], color: "cyan" });
});

test("lists templates on the page and deletes one from its dialog", async () => {
  mockSection = "templates";
  api.delete.mockResolvedValue({ data: { ...SETTINGS, templates: [] } });
  window.confirm = jest.fn(() => true);
  await act(async () => root.render(<SettingsCrm />));
  await flush();
  expect(container.querySelector(".st-fields").textContent).toContain("Button: Download Receipt");
  await act(async () => document.querySelector('[aria-label="Edit Receipt"]').click());
  await act(async () => button("Delete template").click());
  await flush();
  expect(api.delete).toHaveBeenCalledWith("/workspaces/w1/crm/settings/templates/t1");
});
