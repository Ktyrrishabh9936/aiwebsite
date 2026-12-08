import React, { act } from "react";
import { createRoot } from "react-dom/client";
import LeadSourceAdd from "./LeadSourceAdd";
import LeadSourceSheet from "./LeadSourceSheet";
import LeadSourceForms from "./LeadSourceForms";
import api from "../../lib/api";

const WS = { id: "w1", name: "Website leads" };
jest.mock("react-router-dom", () => ({ useNavigate: () => jest.fn(), useOutletContext: () => ({ ws: WS, shell: {} }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, API: "/api", formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() } }));
jest.mock("../../components/CountryCodeSelect", () => () => <div data-testid="country" />);
jest.mock("../../components/landingForms/FormPreview", () => ({ form }) => <div data-testid="preview">{form.name}</div>);

const FORM = { id: "f1", name: "Diwali page", status: "active", form_key: "key1", stats: { submissions: 5, leads: 4, duplicates: 1 }, allowed_origins: [],
  fields: { full_name: { enabled: true, required: true, label: "Name", placeholder: "" }, email: { enabled: true, required: false, label: "Email", placeholder: "" },
    phone: { enabled: true, required: true, label: "Phone", placeholder: "", default_country: "IN" }, requirement: { enabled: false, required: false, label: "Requirement", placeholder: "" } },
  defaults: { source_label: "Landing page", status: "new", assign_to: "", dedupe_days: 7, tags: [], trigger_ai_call: false },
  appearance: { title: "Talk to us", subtitle: "", button_label: "Send", theme: "light", accent_color: "#4f46e5", rounded: true },
  after_submit: { mode: "message", message: "Thanks", redirect_url: "" } };
let data;
let root, container;
const flush = () => act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
const button = (text) => [...container.querySelectorAll("button")].find((node) => node.textContent === text);
const type = (node, value) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true })); });
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.structuredClone = global.structuredClone || ((value) => JSON.parse(JSON.stringify(value)));   // jsdom has none
  data = {
    "/google/workspaces/w1": { connected: true, google_email: "owner@example.com", spreadsheet_id: "s1", spreadsheet_name: "Spring campaign", sheet_name: "Leads", header_row: ["Name", "Phone"], column_map: { full_name: "Name", phone: "Phone" }, write_access: true },
    "/google/workspaces/w1/spreadsheets": [{ id: "s1", name: "Spring campaign" }],
    "/google/workspaces/w1/spreadsheets/s1/tabs": [{ name: "Leads" }],
    "/workspaces/w1/workflows": [{ kind: "ads_to_crm", status: "published" }],
    "/workspaces/w1/lead-forms": { items: [FORM] },
    "/workspaces/w1/crm/settings": { fields: [], states: [{ key: "new", label: "New" }], tag_library: [] },
    "/workspaces/w1/crm/sales-team": { items: [] },
  };
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => (url in data ? Promise.resolve({ data: data[url] }) : Promise.reject(new Error(url))));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("Add a lead source shows each source with its real state and a working link", async () => {
  await act(async () => root.render(<LeadSourceAdd />));
  await flush();
  const cards = [...container.querySelectorAll(".ls-card")];
  expect(cards.map((card) => card.querySelector("h2").textContent)).toEqual(["Meta lead ads", "Landing page form", "Google Sheet", "CSV import", "Add by hand", "API or webhook"]);
  expect(cards[0].querySelector(".st-pill").textContent).toBe("Connected");
  expect(cards[1].textContent).toContain("1 form live");
  expect(cards[1].textContent).toContain("4 leads from 1 form");
  expect(cards.map((card) => card.querySelector("a").getAttribute("href"))).toEqual(["/app/w/w1/settings/sources/meta-sheet", "/app/w/w1/settings/sources/forms",
    "/app/w/w1/settings/sources/meta-sheet", "/app/w/w1/leads", "/app/w/w1/leads", "/app/w/w1/settings/sources/forms"]);
});

test("Add a lead source says so when nothing is connected", async () => {
  data["/google/workspaces/w1"] = { connected: false };
  data["/workspaces/w1/lead-forms"] = { items: [] };
  data["/workspaces/w1/workflows"] = [];
  await act(async () => root.render(<LeadSourceAdd />));
  await flush();
  const cards = [...container.querySelectorAll(".ls-card")];
  expect(cards[0].querySelector(".st-pill").textContent).toBe("Not connected");
  expect(cards[1].querySelector(".st-pill").textContent).toBe("Not set up");
  expect(cards[1].querySelector("a").textContent).toBe("Create form");
});

test("the sheet page shows the four steps and pauses the source", async () => {
  api.post.mockResolvedValue({ data: { kind: "ads_to_crm", status: "draft" } });
  await act(async () => root.render(<LeadSourceSheet />));
  await flush();
  expect([...container.querySelectorAll(".ls-step-head")].map((node) => node.textContent)).toEqual(["1Connect GoogleDone", "2Choose sheetDone", "3Map columnsDone", "4Turn onDone"]);
  expect(container.textContent).toContain("Connected as owner@example.com");
  expect(container.querySelector(".sn-actions .st-pill").textContent).toBe("On");
  await act(async () => button("Pause").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/workflows/ads-to-crm/unpublish");
  expect(container.querySelector(".sn-actions .st-pill").textContent).toBe("Off");
  expect(button("Turn on")).toBeTruthy();
});

test("the sheet page saves the column mapping", async () => {
  api.patch.mockResolvedValue({ data: {} });
  await act(async () => root.render(<LeadSourceSheet />));
  await flush();
  await act(async () => button("Save mapping").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/google/workspaces/w1/column_map", { column_map: { full_name: "Name", phone: "Phone" } });
});

test("the sheet page asks to connect Google when it is not connected", async () => {
  data["/google/workspaces/w1"] = { connected: false };
  data["/workspaces/w1/workflows"] = [];
  await act(async () => root.render(<LeadSourceSheet />));
  await flush();
  expect(button("Connect Google account")).toBeTruthy();
  expect(container.querySelector(".sn-actions .st-pill")).toBeNull();
  expect(container.querySelector('[role="switch"]').disabled).toBe(true);
});

test("the forms page lists forms, saves an edit and shows the install code", async () => {
  api.patch.mockImplementation((url, body) => Promise.resolve({ data: { ...FORM, ...body } }));
  await act(async () => root.render(<LeadSourceForms />));
  await flush();
  expect(container.querySelector(".ls-form").textContent).toContain("Diwali page");
  expect(container.querySelector(".ls-form").textContent).toContain("Live · 4 leads");
  expect(container.textContent).toContain("5 submissions");
  expect(container.querySelector('[aria-label="Get code"]').textContent).toContain("/public/forms/key1/view");
  expect(button("Save form").disabled).toBe(true);
  await type(container.querySelector('[aria-label="Form name"]'), "Diwali launch");
  expect(container.textContent).toContain("You have unsaved changes");
  await act(async () => button("Save form").click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/lead-forms/f1", expect.objectContaining({ name: "Diwali launch", fields: FORM.fields }));
  expect(container.querySelector(".ls-form").textContent).toContain("Diwali launch");
});

test("the forms page pauses a form and sends a test lead", async () => {
  api.patch.mockImplementation((url, body) => Promise.resolve({ data: { ...FORM, ...body } }));
  api.post.mockResolvedValue({ data: { lead_id: "l1" } });
  await act(async () => root.render(<LeadSourceForms />));
  await flush();
  await act(async () => container.querySelector('[aria-label="Form active"]').click());
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1/lead-forms/f1", { status: "paused" });
  await act(async () => button("Send test lead").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/lead-forms/f1/test", {});
});

test("the forms page offers to create the first form when there is none", async () => {
  data["/workspaces/w1/lead-forms"] = { items: [] };
  api.post.mockResolvedValue({ data: FORM });
  await act(async () => root.render(<LeadSourceForms />));
  await flush();
  expect(container.textContent).toContain("Create your first form");
  await act(async () => container.querySelector(".ls-first form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/lead-forms", { name: "Landing page form 1", default_country: "IN" });
  expect(container.querySelector(".ls-form").textContent).toContain("Diwali page");
});
