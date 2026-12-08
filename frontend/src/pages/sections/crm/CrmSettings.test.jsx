import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsCrm from "../SettingsCrm";
import CrmQualification from "./CrmQualification";
import CrmCalling, { callingSummary } from "./CrmCalling";
import api from "../../../lib/api";

let mockSection = "calling";
jest.mock("react-router-dom", () => ({
  useOutletContext: () => ({ ws: { id: "workspace" }, refresh: async () => {} }),
  useParams: () => ({ section: mockSection }),
  Link: ({ children, to, ...rest }) => <a href={to} {...rest}>{children}</a>,
  Navigate: ({ to }) => <p data-testid="redirect">{to}</p>,
}), { virtual: true });
jest.mock("../../../lib/api", () => ({ __esModule: true, default: { get: jest.fn(), put: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() }, formatError: (value) => String(value) }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("../../../components/LeadParts", () => ({ TAG_HEX: { blue: "#3b82f6", violet: "#8b5cf6", slate: "#64748b" } }));

const template = {
  voice_provider: "plivo",
  product_name: "Software", product_description: "", target_customer: "", campaign_id: null,
  price_range: { min: null, max: null, currency: null },
  mandatory_qualification_criteria: [], disqualification_criteria: [], qualification_criteria: [], special_rules: [],
  required_information: ["product_fit"], service_locations: [], weights: { product_fit: 100 }, scoring_rules: {},
  qualified_threshold: 50, sales_ready_threshold: 85, desired_next_action: "SALES_CALL", available_next_actions: ["SALES_CALL"],
  retry: { max_attempts: 4, retry_rules: [] },
};
const calling = { call_mode: "manual", initial_delay_seconds: 300, timezone: "Asia/Kolkata", calling_window: { start: "09:30", end: "19:00" }, max_attempts: 4, max_attempts_set: false };
let container, root;
const buttons = () => [...container.querySelectorAll("button")];
const button = (text) => buttons().find((item) => item.textContent === text);
const change = async (element, value) => act(async () => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set;
  setter.call(element, value); element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
});
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockSection = "calling";
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("the page shows every section in its own link and opens the one in the address", async () => {
  mockSection = "stages";
  api.get.mockResolvedValue({ data: { states: [{ key: "new", label: "New", color: "blue" }], fields: [], templates: [], organization: {} } });
  await act(async () => root.render(<SettingsCrm />));
  const links = [...container.querySelectorAll(".cs-nav a")];
  expect(links.map((link) => link.getAttribute("href"))).toEqual(["calling", "qualification", "stages", "fields", "tags", "organisation", "templates"].map((key) => `/app/w/workspace/settings/crm/${key}`));
  expect(container.querySelector('.cs-nav a[aria-current="page"]').textContent).toBe("Pipeline stages");
  expect(container.textContent).toContain("New");
});

test("an unknown section goes to Calling", async () => {
  mockSection = "nothing";
  await act(async () => root.render(<SettingsCrm />));
  expect(container.querySelector('[data-testid="redirect"]').textContent).toBe("/app/w/workspace/settings/crm/calling");
});

test("organisation details are shown on the page and edited in a dialog", async () => {
  mockSection = "organisation";
  api.get.mockResolvedValue({ data: { organization: { company_name: "Ayurooms Pvt Ltd", tax_number: "29ABC" }, fields: [], templates: [] } });
  api.patch.mockResolvedValue({ data: { organization: { company_name: "Ayurooms Private Limited", tax_number: "29ABC" } } });
  await act(async () => root.render(<SettingsCrm />));
  expect(container.querySelector(".cs-details").textContent).toContain("Ayurooms Pvt Ltd");
  await act(async () => button("Edit details").click());
  const name = document.querySelector('[role="dialog"] input');
  await change(name, "Ayurooms Private Limited");
  await act(async () => document.querySelector('[role="dialog"] button[type="submit"]').click());
  expect(api.patch).toHaveBeenCalledWith("/workspaces/workspace/crm/settings/organization", expect.objectContaining({ company_name: "Ayurooms Private Limited" }));
  expect(container.querySelector(".cs-details").textContent).toContain("Ayurooms Private Limited");
});

test("calling saves the mode, delay and one maximum for call attempts", async () => {
  api.get.mockResolvedValue({ data: { calling_settings: calling } });
  api.put.mockImplementation(async (_url, body) => ({ data: { ...body, max_attempts_set: true } }));
  const heard = jest.fn(); window.addEventListener("arevei:calling-changed", heard);
  await act(async () => root.render(<CrmCalling base="/workspaces/workspace/crm" />));
  expect(container.textContent).toContain("Retries follow your qualification profile today (4 attempts)");
  expect(container.textContent).not.toContain("delay (minutes)");
  await act(async () => container.querySelector('input[value="automatic"]').click());
  await change(container.querySelector('[aria-label="Call after the lead arrives"]'), "30");
  await change(container.querySelector('[aria-label="Maximum call attempts"]'), "5");
  await act(async () => button("Save calling settings").click());
  expect(api.put).toHaveBeenCalledWith("/workspaces/workspace/crm/qualification/calling-settings", expect.objectContaining({ call_mode: "automatic", initial_delay_seconds: 30, max_attempts: 5 }));
  expect(heard).toHaveBeenCalled();
  expect(container.textContent).not.toContain("Retries follow your qualification profile");
  window.removeEventListener("arevei:calling-changed", heard);
});

test("the calling summary reads like the Leads button", () => {
  expect(callingSummary({ call_mode: "automatic", initial_delay_seconds: 0 })).toBe("Automatic · Instant");
  expect(callingSummary({ call_mode: "automatic", initial_delay_seconds: 300 })).toBe("Automatic · 5 min");
  expect(callingSummary({ call_mode: "scheduled", calling_window: { start: "09:30" } })).toBe("Scheduled · 09:30");
  expect(callingSummary({ call_mode: "manual" })).toBe("Manual");
});

test("lead tags are renamed and deleted for every lead", async () => {
  mockSection = "tags";
  api.get.mockResolvedValue({ data: { tags: [{ label: "VIP", color: "violet", leads: 2 }], colors: ["blue", "violet", "slate"] } });
  api.patch.mockResolvedValue({ data: { tags: [], leads_changed: 2 } });
  api.delete.mockResolvedValue({ data: { tags: [], leads_changed: 2 } });
  window.confirm = jest.fn(() => true);
  await act(async () => root.render(<SettingsCrm />));
  expect(container.textContent).toContain("2 leads");
  await act(async () => container.querySelector('[aria-label="Edit VIP"]').click());
  await change(document.querySelector('[aria-label="Tag name"]'), "Priority");
  expect(document.querySelector('[role="dialog"]').textContent).toContain("“VIP” becomes “Priority” on 2 leads");
  await act(async () => document.querySelector('[role="dialog"] button[type="submit"]').click());
  expect(api.patch).toHaveBeenCalledWith("/workspaces/workspace/crm/tag-library/VIP", { label: "Priority", color: "violet" });
  await act(async () => container.querySelector('[aria-label="Edit VIP"]').click());
  await act(async () => [...document.querySelectorAll('[role="dialog"] button')].find((item) => item.textContent === "Delete tag").click());
  expect(api.delete).toHaveBeenCalledWith("/workspaces/workspace/crm/tag-library/VIP");
});

const qualificationGet = (data) => async (url) => (url.includes("quick-start") ? { data: { questions: ["What is your budget?"] } } : { data });

test("qualification: retrying a failed default assignment updates the saved profile instead of creating another", async () => {
  let profiles = [];
  api.get.mockImplementation(async (url) => qualificationGet({ template, profiles, default_profile_id: null })(url));
  api.post.mockImplementation(async (url, draft) => {
    if (url.endsWith("/default")) throw new Error("Default update unavailable");
    const saved = { ...draft, id: "saved-profile" }; profiles = [saved]; return { data: saved };
  });
  api.put.mockImplementation(async (url, draft) => ({ data: { ...draft, id: "saved-profile" } }));
  await act(async () => root.render(<CrmQualification ws={{ id: "workspace" }} refresh={async () => {}} />));
  expect([...container.querySelectorAll(".cw-questions input, .cw-questions textarea")].map((input) => input.value)).toEqual(["What is your budget?"]);
  await act(async () => button("Save as workspace default").click());
  expect(container.querySelector('[role="alert"]').textContent).toBe("Default update unavailable");
  await act(async () => button("Save as workspace default").click());
  expect(api.post.mock.calls.filter(([url]) => url.endsWith("/profiles"))).toHaveLength(1);
  expect(api.put).toHaveBeenCalledWith("/workspaces/workspace/crm/qualification/profiles/saved-profile", template);
});

test("qualification: reopens the workspace default profile with its saved Sarvam provider, without calling or delay boxes", async () => {
  const saved = { ...template, id: "default-profile", voice_provider: "sarvam", product_name: "Sarvam qualification" };
  api.get.mockImplementation(qualificationGet({ template, profiles: [saved], default_profile_id: saved.id, default_voice_provider: "sarvam", calling_settings: calling }));
  await act(async () => root.render(<CrmQualification ws={{ id: "workspace" }} refresh={async () => {}} />));
  const selects = [...container.querySelectorAll("select")];
  expect(selects.some((select) => select.value === saved.id)).toBe(true);
  expect(selects.find((select) => [...select.options].some((option) => option.value === "sarvam")).value).toBe("sarvam");
  expect(container.textContent).not.toMatch(/delay \(minutes\)|Maximum call attempts|Save call mode/);
});
