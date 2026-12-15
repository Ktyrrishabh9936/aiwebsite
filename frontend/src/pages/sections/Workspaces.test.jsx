import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Workspaces from "./Workspaces";
import api from "../../lib/api";

const mockNavigate = jest.fn();
const WS = { id: "w1", name: "Website leads", currency: "INR", website_url: "https://northlight.studio/", model_id: "m", modules: { agency: true, real_estate: false } };
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate, useSearchParams: () => [new URLSearchParams(), jest.fn()], useOutletContext: () => ({ ws: WS, setWs: jest.fn(), refresh: jest.fn() }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockResolvedValue({ data: [{ ...WS, lead_count: 1240, lead_sources: ["Google Sheet", "website"] }, { id: "w3", name: "Spring launch", website_url: "", lead_count: 1, lead_sources: [] },
    { id: "w2", name: "Partner referrals", access_role: "sales_agent", shared_by: "Asha Rao" }] });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test("cards show leads, sources and who shared a workspace, and Duplicate makes a copy", async () => {
  window.confirm = jest.fn(() => true);
  api.post.mockResolvedValue({ data: { id: "w9", name: "Website leads copy" } });
  await act(async () => root.render(<Workspaces />));
  await flush();
  const cards = [...container.querySelectorAll(".st-ws")];
  expect(cards.map((card) => card.textContent)).toEqual(["Website leadsCurrentnorthlight.studio · Google Sheet + website form1,240 leadsOpenEdit websiteDuplicate", "Spring launchNo lead source connected yet1 leadOpenEdit websiteDuplicate", "Partner referralsSharedShared with you by Asha RaoOpen"]);
  expect(cards[0].hasAttribute("data-current")).toBe(true);
  expect(cards[2].querySelector(".st-tag").getAttribute("data-tone")).toBe("shared");
  expect(container.textContent).not.toContain("coming soon");
  await act(async () => [...cards[0].querySelectorAll("button")].find((node) => node.textContent === "Duplicate").click());
  await flush();
  expect(window.confirm.mock.calls[0][0]).toContain("Leads, calls, payments, team access and voice accounts are not");
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/duplicate");
  expect(mockNavigate).toHaveBeenCalledWith("/app/w/w9");
});

test("Workspace modules shows the Real Estate and Agency cards and installs one, saving both values together", async () => {
  api.patch.mockResolvedValue({ data: { ...WS, modules: { agency: true, real_estate: true } } });
  await act(async () => root.render(<Workspaces />));
  const estate = container.querySelector('[data-testid="business-real_estate"]');
  expect(estate.textContent).toBe("Real EstateNot installedProperty inventory linked to CRM opportunities and completed sales.Install & activate");
  expect(container.querySelector('[data-testid="business-agency"]').textContent).toBe("AgencyActiveProducts and services linked to CRM opportunities and product stock.Deactivate");
  await act(async () => estate.querySelector("button").click());
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1", { modules: { real_estate: true, agency: true } });
});

test("Edit website checks the new link, saves it and re-trains the business brain", async () => {
  api.patch.mockResolvedValue({ data: { ...WS, website_url: "https://northlight.co" } });
  api.post.mockResolvedValue({ data: { ok: true } });
  await act(async () => root.render(<Workspaces />));
  await flush();
  const card = container.querySelectorAll(".st-ws")[1];
  await act(async () => [...card.querySelectorAll("button")].find((node) => node.textContent === "Edit website").click());
  const input = document.querySelector('input[inputmode="url"]');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  await act(async () => { setter.call(input, "northlight.co"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => input.form.requestSubmit ? input.form.requestSubmit() : input.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await flush();
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w3", { website_url: "northlight.co" });
  expect(api.post).toHaveBeenCalledWith("/workspaces/w3/rebrain");
});
