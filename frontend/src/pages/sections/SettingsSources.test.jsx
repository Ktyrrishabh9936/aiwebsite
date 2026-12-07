import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsSources from "./SettingsSources";
import api from "../../lib/api";

const mockNavigate = jest.fn();
const WS = { id: "w1", name: "Website leads", website_url: "https://northlight.studio/" };
const SHELL = { plan: { limits: { team: 3 }, usage: { team: 2 } } };
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate, useOutletContext: () => ({ ws: WS, shell: SHELL }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, formatError: (value) => value, default: { get: jest.fn() } }));
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Sarah Mitchell", email: "sarah@example.com" } }) }));
jest.mock("../../components/SalesTeam", () => () => <div data-testid="team-manager" />);

const DATA = {
  "/google/workspaces/w1": { connected: true, spreadsheet_id: "s1", spreadsheet_name: "Spring campaign", column_map: { full_name: "Name", phone: "Phone", email: "", city: "City" } },
  "/workspaces/w1/lead-forms": { items: [{ id: "f1", status: "active" }, { id: "f2", status: "draft" }] },
  "/workspaces/w1/crm/sales-team": { items: [{ id: "p1", name: "Ravi Menon", role: "sales_agent", active: true }, { id: "p2", name: "Kavya Iyer", role: "channel_partner", active: true }, { id: "p3", name: "Old Hand", role: "sales_agent", active: false }] },
  "/workspaces/w1/members": { items: [{ id: "m1", sales_person_id: "p1", active: true }], invitations: [{ id: "i1", sales_person_id: "p2" }] },
};
let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation((url) => Promise.resolve({ data: DATA[url] }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); window.location.hash = ""; });

test("lists the real lead sources and the team with who sees what", async () => {
  await act(async () => root.render(<SettingsSources />));
  await flush();
  expect(container.querySelector('[aria-label="Settings sections"] [aria-current="page"]').textContent).toBe("Lead sources & team");
  const sources = [...container.querySelectorAll(".st-list li")].map((row) => row.textContent);
  expect(sources[0]).toBe("Meta lead ads · Google SheetVia Google Sheet · Spring campaignConnectedManage");
  expect(sources[1]).toBe("Website form1 live form · northlight.studio · SalesMars formConnectedGet code");
  expect(sources[2]).toContain("3 fields mapped");
  expect(container.querySelector('a[href="/app/w/w1/workflows/landing-forms"]')).not.toBeNull();
  expect(container.textContent).toContain("2 of 3 seats used");
  expect([...container.querySelectorAll(".st-people tbody tr")].map((row) => row.textContent)).toEqual([
    "Sarah MitchellOwnerAll leadsOwner", "Ravi MenonSales agentLeads assigned to themActive", "Kavya IyerChannel partnerLeads they introducedInvite sent", "Old HandSales agentLeads assigned to themInactive"]);
  expect(container.querySelector('[data-testid="team-manager"]')).toBeNull();
  await act(async () => [...container.querySelectorAll("button")].find((node) => node.textContent === "Create invite link").click());
  expect(container.querySelector('[data-testid="team-manager"]')).not.toBeNull();
});

test("an old settings#voice link opens the Voice & channels tab", async () => {
  window.location.hash = "#voice";
  await act(async () => root.render(<SettingsSources />));
  expect(mockNavigate).toHaveBeenCalledWith("/app/w/w1/settings/voice#voice", { replace: true });
});
