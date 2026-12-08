import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import api from "../../lib/api";
import SettingsNav from "../../components/SettingsNav";
import "./LeadSources.css";

/** "12 min ago" for a saved time; empty when there is none. */
export function ago(iso) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!iso || !Number.isFinite(minutes) || minutes < 0) return "";
  if (minutes < 60) return `${Math.max(minutes, 1)} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  const days = Math.round(minutes / 1440);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function Card({ title, pill, tone, text, note, to, action, primary }) {
  return <section className="st-card ls-card">
    <div className="ls-card-head"><h2>{title}</h2><span className="st-pill" data-tone={tone || undefined}>{pill}</span></div>
    <p>{text}</p>
    {note && <p className="ls-note">{note}</p>}
    <Link className="st-btn" data-kind={primary ? "primary" : undefined} to={to}>{action}</Link>
  </section>;
}

/** Settings > Lead sources > Add source: every way a lead can reach the workspace, with its real state. */
export default function LeadSourceAdd() {
  const { ws } = useOutletContext();
  const base = `/app/w/${ws.id}`;
  const [sheet, setSheet] = useState(null);
  const [forms, setForms] = useState(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    let on = true;
    api.get(`/google/workspaces/${ws.id}`).then(({ data }) => { if (on) setSheet(data); }).catch(() => { if (on) setSheet({ connected: false }); });
    api.get(`/workspaces/${ws.id}/lead-forms`).then(({ data }) => { if (on) setForms(data.items || []); }).catch(() => { if (on) setForms([]); });
    api.get(`/workspaces/${ws.id}/workflows`).then(({ data }) => { if (on) setLive((data || []).some((flow) => flow.kind === "ads_to_crm" && flow.status === "published")); }).catch(() => {});
    return () => { on = false; };
  }, [ws.id]);

  const bound = Boolean(sheet?.connected && sheet.spreadsheet_id);
  const liveForms = (forms || []).filter((form) => form.status === "active").length;
  const formLeads = (forms || []).reduce((sum, form) => sum + (form.stats?.leads || 0), 0);
  const lastLead = ago(sheet?.last_sheet_import_at);
  const sheetPage = `${base}/settings/sources/meta-sheet`;
  const formsPage = `${base}/settings/sources/forms`;
  const sheetPill = !sheet ? ["Checking…"] : bound && live ? ["Connected", "ok"] : bound ? ["Paused", "warn"] : sheet.connected ? ["Sheet not chosen", "warn"] : ["Not connected"];

  return <div className="sm st"><div className="ls ls-col" style={{ gap: 20 }}>
    <SettingsNav ws={ws} current="sources" title="Add a lead source" subtitle="Pick where new leads come from. Switching a source off never deletes its leads." />
    <Link className="ls-back" to={`${base}/settings`}>← Lead sources & team</Link>
    <div className="ls-g3">
      <Card title="Meta lead ads" pill={sheetPill[0]} tone={sheetPill[1]} text="Through a Google Sheet. Meta writes each ad lead to the sheet and SalesMars reads the new rows."
        note={bound ? [sheet.spreadsheet_name, lastLead && `last lead ${lastLead}`].filter(Boolean).join(" · ") : "Connect Google, choose the sheet, map its columns"}
        to={sheetPage} action={bound ? "Manage" : "Connect"} primary={Boolean(sheet) && !bound} />
      <Card title="Landing page form" pill={forms === null ? "Checking…" : liveForms ? `${liveForms} form${liveForms === 1 ? "" : "s"} live` : forms.length ? "No form live" : "Not set up"} tone={liveForms ? "ok" : undefined}
        text="Build a form and paste one line of code on your page. UTM tags come with every lead."
        note={forms?.length ? `${formLeads} lead${formLeads === 1 ? "" : "s"} from ${forms.length} form${forms.length === 1 ? "" : "s"}` : "Takes about 5 minutes"}
        to={formsPage} action={forms?.length ? "Manage forms" : "Create form"} primary={forms !== null && !forms.length} />
      <Card title="Google Sheet" pill={sheetPill[0]} tone={sheetPill[1]} text="Any sheet where new leads land. Map its columns once."
        note={bound ? [sheet.spreadsheet_name, sheet.sheet_name].filter(Boolean).join(" › ") : sheet?.connected ? `Google connected as ${sheet.google_email || "your account"}` : "One sheet per workspace"}
        to={sheetPage} action={bound ? "Change sheet" : sheet?.connected ? "Choose sheet" : "Connect"} />
      <Card title="CSV import" pill="Ready" text="Upload a file once. Good for old lists and event leads." note="Import CSV is on the Leads page" to={`${base}/leads`} action="Open Leads" />
      <Card title="Add by hand" pill="Always on" text="Type one lead in with the Add lead button on the Leads page." to={`${base}/leads`} action="Open Leads" />
      <Card title="API or webhook" pill={forms?.length ? "Ready" : "Needs a form"} text="Send leads from your own system, Zapier or Make with one request."
        note="Each form has its own address and key, under Get code" to={formsPage} action="Get the address" />
    </div>
    <section className="st-card"><h2>What happens when a lead arrives</h2>
      <div style={{ marginTop: 6 }}>
        <div className="ls-row"><div><p>Repeat enquiries are matched</p><p>A form updates the existing lead when the same person writes again inside the window you set on that form.</p></div><Link to={formsPage}>Form settings</Link></div>
        <div className="ls-row"><div><p>Source is saved on the lead</p><p>Shows in Leads filters and in Reports, by source.</p></div><Link to={`${base}/reports?view=performance`}>Reports</Link></div>
        <div className="ls-row"><div><p>AI first call</p><p>Follows your calling hours and limits in AI crew, Autonomy.</p></div><Link to={`${base}/agents/autonomy`}>Autonomy</Link></div>
      </div></section>
  </div></div>;
}
