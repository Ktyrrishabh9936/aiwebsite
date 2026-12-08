import { formatDateTime } from "../lib/timezone";
import { useState } from "react";
import api, { formatError } from "../lib/api";
import { META_FIELDS as fields } from "../lib/metaFields";
import "./LeadTabs.css";

export default function MetaAttribution({ lead, wsId, onUpdate }) {
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState("");
  const hasAttribution = fields.some(([key]) => lead[key] != null && lead[key] !== "");
  const retry = async () => {
    setRetrying(true); setError("");
    try {
      const result = await api.post(`/google/workspaces/${wsId}/leads/${lead.id}/retry`);
      onUpdate(result.data);
    } catch (err) { setError(formatError(err)); }
    finally { setRetrying(false); }
  };
  return (
    <details className="lt-fold">
      <summary>Meta Attribution{lead.google_sheet_sync_status ? ` · Sheet sync: ${lead.google_sheet_sync_status}` : ""}</summary>
      {!hasAttribution && <p className="lt-sub">No Meta data has been imported for this lead. <a className="sm-link" href={`/app/w/${wsId}/settings/sources/meta-sheet`}>Configure Google Sheet mapping</a> to import the Meta Lead ID, campaign, ad set, ad, and form information. Custom form answers use your normal CRM fields.</p>}
      <dl className="lt-dl">
        {fields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{lead[key] == null || lead[key] === "" ? "—" : typeof lead[key] === "boolean" ? (lead[key] ? "Yes" : "No") : String(lead[key])}</dd></div>)}
        <div><dt>Last successful Sheet sync</dt><dd>{lead.last_google_sheet_sync_at ? formatDateTime(lead.last_google_sheet_sync_at) : "—"}</dd></div>
      </dl>
      {lead.google_sheet_sync_error && <p className="sm-alert" role="alert">{lead.google_sheet_sync_error}</p>}
      {["failed", "pending"].includes(lead.google_sheet_sync_status) && <button type="button" onClick={retry} disabled={retrying} className="lt-link-btn">{retrying ? "Retrying…" : "Retry Sheet sync"}</button>}
      {error && <p role="alert" className="sm-alert">{error}</p>}
    </details>
  );
}
