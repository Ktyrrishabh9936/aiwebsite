import { Link } from "react-router-dom";
import "../styles/salesmars.css";
import "./SettingsNav.css";

// The seven settings sections of the design. Sections that are not rebuilt yet open the screen that holds them today.
export const SETTINGS_SECTIONS = [
  ["sources", "Lead sources & team", "workflows"], ["voice", "Voice & channels", "settings#voice"], ["crm", "CRM setup", "crm?tab=settings"],
  ["usage", "Plan & usage", "settings/usage"], ["workspace", "Workspace", "settings/workspace"], ["app", "App & alerts", "settings#app"], ["developer", "Developer", "settings#developer"],
];

/** Page title and section tabs shared by the Settings screens. */
export default function SettingsNav({ ws, current, title = "Settings", subtitle, actions }) {
  return <>
    <header className="sn-head"><div><h1>{title}</h1><p>{subtitle || `${ws.name} workspace`}</p></div>{actions && <div className="sn-actions">{actions}</div>}</header>
    <nav aria-label="Settings sections" className="sn-nav">{SETTINGS_SECTIONS.map(([key, label, to]) => <Link key={key} to={`/app/w/${ws.id}/${to}`} aria-current={current === key ? "page" : undefined}>{label}</Link>)}</nav>
  </>;
}
