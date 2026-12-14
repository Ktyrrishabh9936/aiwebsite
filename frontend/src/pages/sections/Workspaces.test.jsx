import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Workspaces from "./Workspaces";
import api from "../../lib/api";

const mockNavigate = jest.fn();
const WS = { id: "w1", name: "Website leads", currency: "INR", website_url: "https://northlight.studio/", model_id: "m", modules: { agency: true, real_estate: false } };
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate, useOutletContext: () => ({ ws: WS, setWs: jest.fn(), refresh: jest.fn() }),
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
  expect(cards.map((card) => card.textContent)).toEqual(["Website leadsCurrentnorthlight.studio · Google Sheet + website form1,240 leadsOpenDuplicate", "Spring launchNo lead source connected yet1 leadOpenDuplicate", "Partner referralsSharedShared with you by Asha RaoOpen"]);
  expect(cards[0].hasAttribute("data-current")).toBe(true);
  expect(cards[2].querySelector(".st-tag").getAttribute("data-tone")).toBe("shared");
  expect(container.textContent).not.toContain("coming soon");
  await act(async () => [...cards[0].querySelectorAll("button")].find((node) => node.textContent === "Duplicate").click());
  await flush();
  expect(window.confirm.mock.calls[0][0]).toContain("Leads, calls, payments, team access and voice accounts are not");
  expect(api.post).toHaveBeenCalledWith("/workspaces/w1/duplicate");
  expect(mockNavigate).toHaveBeenCalledWith("/app/w/w9");
});

test("Business type shows Real Estate and Agency as switches and saves both values together", async () => {
  api.patch.mockResolvedValue({ data: { ...WS, modules: { agency: true, real_estate: true } } });
  await act(async () => root.render(<Workspaces />));
  const estate = container.querySelector('[data-testid="business-real_estate"] [role="switch"]');
  const agency = container.querySelector('[data-testid="business-agency"] [role="switch"]');
  expect(estate.getAttribute("aria-checked")).toBe("false");
  expect(agency.getAttribute("aria-checked")).toBe("true");
  expect(container.querySelector('[data-testid="business-agency"]').textContent).toContain("Open Projects");
  await act(async () => estate.click());
  expect(api.patch).toHaveBeenCalledWith("/workspaces/w1", { modules: { real_estate: true, agency: true } });
});
