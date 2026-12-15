import { Link } from "react-router-dom";
import "../styles/salesmars.css";
import "./SettingsNav.css";
import { SUPPORT_EMAIL } from "./SupportCard";

// The six settings sections of the design, each on its own route under /settings.
export const SETTINGS_SECTIONS = [
  ["sources", "Lead sources & team", "settings"], ["voice", "Voice & channels", "settings/voice"], ["crm", "CRM settings", "settings/crm"],
  ["usage", "Plan & usage", "settings/usage"], ["billing", "Billing", "settings/billing"], ["workspace", "Workspace", "settings/workspace"], ["app", "App & alerts", "settings/app"],
];
// Older links such as settings#voice or settings#sms open the tab that now holds that section.
export const OLD_HASHES = { voice: "settings/voice", "daily-ai": "settings/voice", connectors: "settings/voice", sms: "settings/voice", app: "settings/app", developer: "settings/usage", billing: "settings/billing" };

// Help on every Settings tab writes to the same support address as the Contact us cards.
export { SUPPORT_EMAIL };

/** True for the workspace owner (and Arevei admins), who may change connections and setup. */
export const canManage = (ws, user) => !ws.access_role || ws.access_role === "owner" || user?.role === "admin";

/** Page title and section tabs shared by the Settings screens. */
export default function SettingsNav({ ws, current, title = "Settings", subtitle, actions }) {
  return <>
    <header className="sn-head"><div><h1>{title}</h1><p>{subtitle || `${ws.name} workspace`}</p></div><div className="sn-actions"><a className="st-btn" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Help with SalesMars settings")}`}>Help</a>{actions}</div></header>
    <nav aria-label="Settings sections" className="sn-nav">{SETTINGS_SECTIONS.map(([key, label, to]) => <Link key={key} to={`/app/w/${ws.id}/${to}`} aria-current={current === key ? "page" : undefined}>{label}</Link>)}</nav>
  </>;
}
