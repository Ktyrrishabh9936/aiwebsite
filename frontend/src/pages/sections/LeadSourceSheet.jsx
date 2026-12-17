import { useEffect, useState, useCallback } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { API, formatError } from "../../lib/api";
import { SHEET_MAPPING_FIELDS } from "../../lib/metaFields";
import { pickSpreadsheet } from "../../lib/googlePicker";
import "./LeadSources.css";
import { Tiles, Card } from "../../components/Skeleton";

/** "12 min ago" for a saved time; empty when there is none. */
export function ago(iso) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!iso || !Number.isFinite(minutes) || minutes < 0) return "";
  if (minutes < 60) return `${Math.max(minutes, 1)} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  const days = Math.round(minutes / 1440);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function Step({ number, title, done, children }) {
  return <section className="st-card">
    <div className="ls-step-head"><span className="ls-num" data-done={done ? "" : undefined} aria-hidden="true">{number}</span><h2>{title}</h2>
      <span className="st-pill" data-tone={done ? "ok" : undefined}>{done ? "Done" : "To do"}</span></div>
    {children}
  </section>;
}

/** Google Sheet set-up, shown inside the Settings dialog: connect Google, choose the sheet, map columns, turn on. */
export default function LeadSourceSheet() {
  const { ws } = useOutletContext();
  const wsId = ws.id;
  const base = `/app/w/${wsId}`;
  const [loading, setLoading] = useState(true);
  const [connStatus, setConnStatus] = useState({ connected: false });
  const [settings, setSettings] = useState({ fields: [] });
  const [pickedSheet, setPickedSheet] = useState(null);
  const [sheetTabs, setSheetTabs] = useState([]);
  const [fetchingSheets, setFetchingSheets] = useState(false);
  const [fetchingTabs, setFetchingTabs] = useState(false);
  const [tabError, setTabError] = useState("");
  const [binding, setBinding] = useState(false);
  const [aiMatching, setAiMatching] = useState(false);
  const [mappingNotice, setMappingNotice] = useState("");
  const [savingMap, setSavingMap] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [workflow, setWorkflow] = useState({ status: "draft" });
  const [selectedSpreadsheetId, setSelectedSpreadsheetId] = useState("");
  const [sheetTabName, setSheetTabName] = useState("");
  const [columnMap, setColumnMap] = useState({});

  const mappingFields = connStatus.mapping_fields || SHEET_MAPPING_FIELDS;
  const mappingKeys = new Set(mappingFields.map((field) => field.key));
  const crmFields = [...(settings.fields || []).filter((field) => field.active !== false && !mappingKeys.has(field.key)), ...mappingFields];
  const bound = Boolean(connStatus.connected && connStatus.spreadsheet_id);
  const canMap = Boolean(bound && connStatus.header_row?.length);
  const live = workflow.status === "published";
  const mapped = Boolean(connStatus.column_map?.phone);

  const loadWorkflow = useCallback(() => {
    api.get(`/workspaces/${wsId}/workflows`)
      .then((r) => { const ads = r.data.find((w) => w.kind === "ads_to_crm"); if (ads) setWorkflow(ads); })
      .catch(() => {});
  }, [wsId]);

  const loadTabs = useCallback(async (spreadsheetId, preferredTab = "") => {
    if (!spreadsheetId) { setSheetTabs([]); setSheetTabName(""); setTabError(""); return; }
    try {
      setFetchingTabs(true);
      setTabError("");
      const r = await api.get(`/google/workspaces/${wsId}/spreadsheets/${spreadsheetId}/tabs`);
      const tabs = r.data || [];
      setSheetTabs(tabs);
      const names = tabs.map((tab) => tab.name);
      setSheetTabName((preferredTab && names.includes(preferredTab)) ? preferredTab : (names[0] || ""));
      if (!tabs.length) setTabError("No tabs were found in this spreadsheet.");
    } catch (e) {
      const message = formatError(e.response?.data?.detail);
      setTabError(message);
      toast.error(message);
      setSheetTabs([]);
    } finally {
      setFetchingTabs(false);
    }
  }, [wsId]);

  const loadStatus = useCallback(async () => {
    try {
      setLoading(true);
      const [statusRes, settingsRes] = await Promise.all([api.get(`/google/workspaces/${wsId}`), api.get(`/workspaces/${wsId}/crm/settings`)]);
      setConnStatus(statusRes.data);
      setSettings(settingsRes.data);
      setColumnMap(statusRes.data.column_map || {});
      if (statusRes.data.connected) {
        if (statusRes.data.spreadsheet_id) {
          setPickedSheet({ id: statusRes.data.spreadsheet_id, name: statusRes.data.spreadsheet_name || "Spreadsheet" });
          setSelectedSpreadsheetId(statusRes.data.spreadsheet_id);
          await loadTabs(statusRes.data.spreadsheet_id, statusRes.data.sheet_name);
        }
      }
    } catch (e) {
      toast.error(formatError(e.response?.data?.detail));
    } finally {
      setFetchingSheets(false);
      setLoading(false);
    }
  }, [wsId, loadTabs]);

  useEffect(() => { loadStatus(); loadWorkflow(); }, [loadStatus, loadWorkflow]);

  const handleGoogleConnect = () => {
    const width = 550;
    const height = 650;
    const left = window.screen.width / 2 - width / 2;
    const top = window.screen.height / 2 - height / 2;
    window.open(`${API}/google/connect?workspace_id=${wsId}`, "Google Connect", `width=${width},height=${height},left=${left},top=${top}`);
    const listener = (event) => {
      if (event.data?.type === "GOOGLE_CONNECTED") {
        toast.success("Google Account connected");
        loadStatus();
        window.removeEventListener("message", listener);
      }
    };
    window.addEventListener("message", listener);
  };

  const handleDisconnect = async () => {
    if (!window.confirm("Disconnect Google Sheets and pause this lead source?")) return;
    try {
      await api.delete(`/google/workspaces/${wsId}`);
      toast.success("Disconnected from Google");
      setConnStatus({ connected: false });
      setPickedSheet(null);
      setSheetTabs([]);
      setSelectedSpreadsheetId("");
      setSheetTabName("");
      setWorkflow({ status: "draft" });
    } catch (e) {
      toast.error(formatError(e.response?.data?.detail));
    }
  };

  const handlePickSheet = async () => {
    try {
      setFetchingSheets(true);
      const r = await api.get(`/google/workspaces/${wsId}/picker`);
      const doc = await pickSpreadsheet({ accessToken: r.data.access_token, apiKey: r.data.api_key, appId: r.data.app_id });
      if (!doc) return;
      setPickedSheet(doc);
      setSelectedSpreadsheetId(doc.id);
      await loadTabs(doc.id);
    } catch (e) {
      toast.error(e.response ? formatError(e.response.data?.detail) : (e.message || "Google Picker could not open"));
    } finally {
      setFetchingSheets(false);
    }
  };

  const applySuggestion = (data, done, partial) => {
    setColumnMap(data.column_map || {});
    setMappingNotice(data.warning || `AI matched ${data.matched} of ${data.total} lead fields. Review the suggestions, then save.`);
    toast.success(data.warning ? partial : done);
  };

  const handleBindSheet = async () => {
    if (!selectedSpreadsheetId || !sheetTabName) { toast.error("Please select a spreadsheet and tab"); return; }
    const sheetObj = pickedSheet?.id === selectedSpreadsheetId ? pickedSheet : null;
    try {
      setBinding(true);
      setMappingNotice("");
      const r = await api.post(`/google/workspaces/${wsId}/bind`, { spreadsheet_id: selectedSpreadsheetId, spreadsheet_name: sheetObj?.name || "Spreadsheet", sheet_name: sheetTabName });
      toast.success("Sheet chosen. Map its columns now.");
      setConnStatus((prev) => ({ ...prev, spreadsheet_id: selectedSpreadsheetId, spreadsheet_name: sheetObj?.name, sheet_name: sheetTabName, header_row: r.data.headers }));
      setAiMatching(true);
      const suggested = await api.post(`/google/workspaces/${wsId}/suggest-column-map`);
      applySuggestion(suggested.data, "Sheet chosen and AI mapping completed", "Sheet chosen with high-confidence matches");
    } catch (e) {
      toast.error(formatError(e.response?.data?.detail));
    } finally {
      setAiMatching(false);
      setBinding(false);
    }
  };

  const handleAiMatch = async () => {
    try {
      setAiMatching(true);
      setMappingNotice("");
      const suggested = await api.post(`/google/workspaces/${wsId}/suggest-column-map`);
      applySuggestion(suggested.data, "AI mapping completed", "High-confidence matches applied");
    } catch (e) {
      toast.error(formatError(e.response?.data?.detail));
    } finally {
      setAiMatching(false);
    }
  };

  const handleSaveMapping = async () => {
    try {
      setSavingMap(true);
      await api.patch(`/google/workspaces/${wsId}/column_map`, { column_map: columnMap });
      toast.success("Column mapping saved");
      setConnStatus((prev) => ({ ...prev, column_map: columnMap }));
    } catch (e) {
      toast.error(formatError(e.response?.data?.detail));
    } finally {
      setSavingMap(false);
    }
  };

  const handleTogglePublish = async () => {
    try {
      setPublishing(true);
      if (live) {
        const r = await api.post(`/workspaces/${wsId}/workflows/ads-to-crm/unpublish`);
        setWorkflow(r.data);
        toast.info("Lead source paused");
      } else {
        const r = await api.post(`/workspaces/${wsId}/workflows/ads-to-crm/publish`);
        setWorkflow(r.data);
        await loadStatus();
        toast.success("Live sync active. Existing Sheet rows were skipped.");
      }
    } catch (e) {
      toast.error(formatError(e.response?.data?.detail));
    } finally {
      setPublishing(false);
    }
  };

  const handleSyncNow = async () => {
    try {
      setSyncing(true);
      const r = await api.post(`/google/workspaces/${wsId}/sync`);
      await loadStatus();
      window.dispatchEvent(new Event("arevei:sheet-synced"));
      if (r.data.status === "busy") toast.info("A Sheet sync is already running");
      else toast.success(r.data.created ? `${r.data.created} new lead${r.data.created === 1 ? "" : "s"} added` : "Sheet is up to date");
    } catch (e) {
      toast.error(formatError(e.response?.data?.detail));
    } finally {
      setSyncing(false);
    }
  };

  const actions = bound && <><span className="st-pill" data-tone={live ? "ok" : undefined}>{live ? "On" : "Off"}</span>
    <button type="button" className="st-btn ls-btn" data-kind={live ? undefined : "primary"} onClick={handleTogglePublish} disabled={publishing}>{publishing ? "Working…" : live ? "Pause" : "Turn on"}</button></>;

  return <div className="sm st ls-embed"><div className="ls ls-col" style={{ gap: 20 }}>
    {actions && <div className="ls-bar">{actions}</div>}
    {loading ? <div className="sk-stack" role="status" aria-label="Loading the connection"><Tiles count={3} height={96} /><Card height={140} lines={2} /><Card height={140} lines={2} /></div> : <>
      <div className="ls-g3">
        <div className="ls-tile"><p>LAST CHECK</p><p>{ago(connStatus.last_sheet_check_at) || "Not yet"}</p>
          <p>{!live ? "Starts when you turn this on" : connStatus.webhook_status === "active" ? "Instant updates and automatic recovery" : "Automatic recovery active"}</p></div>
        <div className="ls-tile"><p>LAST LEAD</p><p>{ago(connStatus.last_sheet_import_at) || "None yet"}</p>
          <p>{connStatus.last_sheet_import_at ? new Date(connStatus.last_sheet_import_at).toLocaleString() : "Waiting for the first new row"}</p></div>
        <div className="ls-tile"><p>IMPORTING SINCE</p><p>{connStatus.live_import_started_at ? new Date(connStatus.live_import_started_at).toLocaleDateString() : "Not started"}</p>
          <p>{connStatus.import_start_row ? `From row ${connStatus.import_start_row}; earlier rows are skipped` : "Only rows added after you turn this on"}</p></div>
      </div>
      <div className="ls-split">
        <div className="ls-col">
          <Step number={1} title="Connect Google" done={connStatus.connected}>
            {!connStatus.connected
              ? <div className="ls-line"><p>Sign in with the Google account that owns the sheet. SalesMars only reads the sheet you choose.</p>
                <button type="button" className="st-btn" data-kind="primary" onClick={handleGoogleConnect}>Connect Google account</button></div>
              : <><div className="ls-line"><p>Connected as {connStatus.google_email || "your Google account"}. {connStatus.write_access ? "SalesMars can read the sheet you choose and write the lead status back to it." : "SalesMars can read the sheet."}</p>
                <button type="button" className="st-btn" onClick={handleGoogleConnect}>Reconnect</button>
                <button type="button" className="ls-mini" data-tone="danger" onClick={handleDisconnect}>Disconnect</button></div>
                {!connStatus.picker_ready && <p className="ls-warn">Reconnect Google once: SalesMars now asks only for the one sheet you choose.</p>}</>}
          </Step>
          <Step number={2} title="Choose sheet" done={bound}>
            {!connStatus.connected ? <p className="ls-text">Connect Google first, then pick your sheet from Google Drive.</p> : <>
              <p className="ls-text">SalesMars can open only the sheet you pick here, nothing else in your Google Drive.</p>
              <div className="ls-g2">
                <div className="ls-field">Spreadsheet file
                  <button type="button" className="st-btn" data-kind={pickedSheet ? undefined : "primary"} onClick={handlePickSheet} disabled={fetchingSheets || !connStatus.picker_ready}>
                    {fetchingSheets ? "Opening Google Drive…" : pickedSheet ? `${pickedSheet.name} · Change` : "Pick from Google Drive"}</button></div>
                <label className="ls-field">Tab
                  <select className="sm-input" value={sheetTabName} onChange={(e) => setSheetTabName(e.target.value)} disabled={!selectedSpreadsheetId || fetchingTabs}>
                    <option value="">{fetchingTabs ? "Loading tabs…" : "Choose tab"}</option>
                    {sheetTabs.map((tab) => <option key={tab.name} value={tab.name}>{tab.name}</option>)}
                  </select></label>
              </div>
              {tabError && selectedSpreadsheetId && <div className="ls-notice" data-tone="warn" role="alert"><span>{tabError}</span>
                <button type="button" className="ls-mini" onClick={() => loadTabs(selectedSpreadsheetId, sheetTabName || connStatus.sheet_name)} disabled={fetchingTabs}>{fetchingTabs ? "Retrying…" : "Retry tabs"}</button></div>}
              <div className="ls-actions">
                <button type="button" className="st-btn" data-kind={bound ? undefined : "primary"} onClick={handleBindSheet} disabled={binding || aiMatching || !selectedSpreadsheetId || !sheetTabName}>
                  {aiMatching ? "AI is matching columns…" : binding ? "Saving…" : "Use this sheet and match columns"}</button>
                {bound && <a href={`https://docs.google.com/spreadsheets/d/${connStatus.spreadsheet_id}`} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>Open sheet</a>}
                <span>{bound ? `In use: ${[connStatus.spreadsheet_name, connStatus.sheet_name].filter(Boolean).join(" › ")}` : "No sheet chosen yet"}</span>
              </div></>}
          </Step>
          <Step number={3} title="Map columns" done={mapped}>
            <p className="ls-text">Match each lead field to a column header in your sheet. For custom form questions, add a field in <Link to={`${base}/settings/crm/fields`}>CRM settings › Lead fields</Link> first, then come back to map its column.</p>
            {mappingNotice && <p className="ls-notice" role="status">{mappingNotice}</p>}
            {!canMap && <p className="ls-text" style={{ marginTop: 8 }}>Connect Google and choose a sheet to pick headers for these fields.</p>}
            <div className="st-scroll" style={{ marginTop: 10 }}><table className="ls-map"><thead><tr><th scope="col">Lead field</th><th scope="col">Google Sheet header</th></tr></thead>
              <tbody>{crmFields.map((field) => <tr key={field.key}>
                <td>{field.label} {field.required && <span className="ls-req" aria-label="required">*</span>}</td>
                <td><select className="sm-input" aria-label={`Sheet column for ${field.label}`} disabled={!canMap} value={columnMap[field.key] || ""} onChange={(e) => setColumnMap((prev) => ({ ...prev, [field.key]: e.target.value }))}>
                  <option value="">Ignore</option>
                  {(connStatus.header_row || []).map((h) => <option key={h} value={h}>{h}</option>)}
                </select></td></tr>)}</tbody></table></div>
            <div className="ls-actions">
              <button type="button" className="st-btn" onClick={handleAiMatch} disabled={!canMap || aiMatching}>{aiMatching ? "Matching…" : "Suggest with AI"}</button>
              <button type="button" className="st-btn" data-kind="primary" onClick={handleSaveMapping} disabled={!canMap || savingMap || !columnMap.phone}>{savingMap ? "Saving…" : "Save mapping"}</button>
              <span>{canMap && !columnMap.phone ? "Map the phone column to save." : "AI suggestions are drafts. Review them before saving."}</span>
            </div>
          </Step>
          <Step number={4} title="Turn on" done={live}>
            <div className="ls-line"><p>{live ? (connStatus.last_sheet_check_at ? `Last checked ${new Date(connStatus.last_sheet_check_at).toLocaleString()}.` : "Waiting for the first new row.") : "Rows already in the sheet are skipped."} Only rows added after you turn this on are imported.</p>
              {live && <button type="button" className="st-btn" onClick={handleSyncNow} disabled={syncing}>{syncing ? "Checking…" : "Check now"}</button>}
              <button type="button" className="ls-switch" role="switch" aria-checked={live} aria-label="Import new rows" disabled={!bound || publishing} onClick={handleTogglePublish}><span><span /></span></button></div>
            {!bound && <p className="ls-text" style={{ marginTop: 8 }}>Choose a sheet first.</p>}
            {live && connStatus.webhook_error && <p className="ls-warn">{connStatus.webhook_error}</p>}
            {live && connStatus.last_sheet_error && <p className="ls-error" role="alert">{connStatus.last_sheet_error}</p>}
          </Step>
        </div>
        <div className="ls-col">
          <section className="st-card"><h2>How a lead travels</h2>
            <ol className="ls-steps">
              <li>Someone fills your Meta lead ad.</li>
              <li>Meta adds a row to the Google Sheet{connStatus.spreadsheet_name ? ` (${[connStatus.spreadsheet_name, connStatus.sheet_name].filter(Boolean).join(" › ")})` : ""}.</li>
              <li>SalesMars reads the row and creates the lead, with the campaign details you mapped.</li>
              <li>If AI calling is on, the first call is placed inside your calling hours.</li>
              {connStatus.write_access && <li>The lead status is written back to the sheet when you map the status column.</li>}
            </ol></section>
        </div>
      </div></>}
  </div></div>;
}
