import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { inputToUtc } from "../../lib/timezone";
import "../../styles/salesmars.css";
import "./Leads.css";

const PAGE = 20;
const searchIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B9A99C" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>;

export const leadName = (lead) => lead.field_values?.full_name || lead.full_name || lead.field_values?.email || lead.field_values?.phone || "Unnamed lead";
const company = (lead) => lead.field_values?.company || lead.field_values?.company_name || lead.field_values?.organization || "";
const source = (lead) => lead.field_values?.source || lead.source || "";
/** Colour of a stage pill, from the kind of stage it is. */
export function stageTone(key = "") {
  if (/won|customer/.test(key)) return "won";
  if (/qualif/.test(key)) return "qualified";
  if (/meet|visit|demo/.test(key)) return "meeting";
  if (/propos|negot|quote|contact/.test(key)) return "proposal";
  if (/lost|junk/.test(key)) return "lost";
  return "new";
}
/** Today / Tomorrow / Tue / 4 Dec, with the time when it is a due time. */
export function dayLabel(value, withTime = false, now = new Date()) {
  if (!value) return "";
  const date = new Date(value);
  const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
  const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : Math.abs(days) < 7 ? date.toLocaleDateString("en-GB", { weekday: "short" }) : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return withTime ? `${day} ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : day;
}
/** One line about what is happening with a lead right now, and its tone. */
export function leadStatusLine(lead, snapshot, now = new Date()) {
  const call = lead.qualification_call?.status;
  if (["queued", "initiated", "ringing", "in_progress", "calling"].includes(call)) return ["AI call in progress", "hot"];
  if (call === "scheduled" && lead.qualification_call?.scheduled_for) return [`AI call · ${dayLabel(lead.qualification_call.scheduled_for, true, now)}`, "amber"];
  const next = snapshot?.next_action;
  if (next) {
    const overdue = next.due_at && new Date(next.due_at) < now;
    return [`${next.title}${next.due_at ? ` · ${dayLabel(next.due_at, true, now)}` : ""}`, overdue ? "error" : "info"];
  }
  if (["failed", "no_answer", "busy"].includes(call)) return ["Called · no answer", "muted"];
  if (snapshot?.suggested_action) return [snapshot.suggested_action, "warn"];
  return ["", "muted"];
}

function StagePill({ stage, states }) {
  return <span className="ld-pill" data-tone={stageTone(stage)}>{states.find((state) => state.key === stage)?.label || stage || "New"}</span>;
}

/** Follow-up snapshots (last response, next action) for the leads on screen. */
function useSnapshots(base, leads, revision) {
  const [snapshots, setSnapshots] = useState({});
  const ids = leads.map((lead) => lead.id).filter(Boolean).slice(0, 100).join(",");
  useEffect(() => {
    if (!ids) return undefined;
    let live = true;
    api.get(`${base}/follow-ups/snapshots`, { params: { lead_ids: ids } }).then(({ data }) => { if (live) setSnapshots((current) => ({ ...current, ...data })); }).catch(() => {});
    return () => { live = false; };
  }, [base, ids, revision]);
  return snapshots;
}

function AddLead({ base, fields, onClose, onSaved }) {
  const shown = fields.filter((field) => field.active !== false && field.editable !== false && !["assigned_salesperson"].includes(field.key)).slice(0, 8);
  const [values, setValues] = useState({});
  const [callNow, setCallNow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const field_values = Object.fromEntries(Object.entries(values).filter(([, value]) => String(value).trim()));
      onSaved((await api.post(`${base}/leads`, { field_values, trigger_ai_call: callNow })).data);
    } catch (e) { setError(formatError(e.response?.data?.detail || e.message)); setBusy(false); }
  };
  return <div className="sm ld-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="ld-dialog" role="dialog" aria-modal="true" aria-labelledby="ld-add-title" onSubmit={submit}>
      <h2 id="ld-add-title">Add lead</h2>
      <div className="ld-fields">{shown.map((field) => <label key={field.key} className="sm-field">{field.label}{field.required ? " *" : ""}
        <input className="sm-input" type={field.type === "email" ? "email" : field.type === "phone" ? "tel" : "text"} required={Boolean(field.required)} value={values[field.key] || ""} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })} /></label>)}</div>
      <label className="ld-check"><input type="checkbox" checked={callNow} onChange={(event) => setCallNow(event.target.checked)} />Let the AI call this lead within minutes</label>
      {error && <p role="alert" className="sm-alert">{error}</p>}
      <div className="ld-dialog-actions"><button type="button" className="ld-btn" onClick={onClose}>Cancel</button><button type="submit" className="ld-btn" data-kind="primary" disabled={busy}>{busy ? <><Loader2 size={16} className="sm-spin" />Saving…</> : "Add lead"}</button></div>
    </form>
  </div>;
}

/** Splits one CSV line, keeping commas inside quotes. */
export function parseCsv(text) {
  const rows = text.split(/\r?\n/).filter((line) => line.trim()).map((line) => {
    const cells = []; let cell = ""; let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];
      if (char === '"') { if (quoted && line[i + 1] === '"') { cell += '"'; i += 1; } else quoted = !quoted; }
      else if (char === "," && !quoted) { cells.push(cell.trim()); cell = ""; }
      else cell += char;
    }
    return [...cells, cell.trim()];
  });
  return { headers: rows[0] || [], rows: rows.slice(1) };
}

function ImportCsv({ base, fields, onClose, onDone }) {
  const [file, setFile] = useState(null); // { name, headers, rows }
  const [callNow, setCallNow] = useState(false);
  const [progress, setProgress] = useState(null); // { done, failed, total }
  const match = (header) => fields.find((field) => [field.key, field.label].some((name) => String(name).toLowerCase().replace(/[^a-z]/g, "") === header.toLowerCase().replace(/[^a-z]/g, ""))
    || (/name/i.test(header) && field.key === "full_name") || (/phone|mobile/i.test(header) && field.key === "phone") || (/mail/i.test(header) && field.key === "email"));
  const mapping = file ? file.headers.map(match) : [];
  const read = (event) => {
    const picked = event.target.files?.[0];
    if (!picked) return;
    picked.text().then((text) => setFile({ name: picked.name, ...parseCsv(text) }));
  };
  const run = async () => {
    const total = file.rows.length; let done = 0; let failed = 0;
    setProgress({ done, failed, total });
    for (const row of file.rows) {
      const field_values = Object.fromEntries(mapping.map((field, index) => [field?.key, row[index]]).filter(([key, value]) => key && value));
      try { await api.post(`${base}/leads`, { field_values, trigger_ai_call: callNow }); done += 1; } catch { failed += 1; }
      setProgress({ done, failed, total });
    }
    onDone();
  };
  const finished = progress && progress.done + progress.failed === progress.total;
  return <div className="sm ld-veil" onMouseDown={(event) => { if (event.target === event.currentTarget && (!progress || finished)) onClose(); }}>
    <div className="ld-dialog" role="dialog" aria-modal="true" aria-labelledby="ld-import-title">
      <h2 id="ld-import-title">Import leads from a CSV file</h2>
      {!file && <><p className="ld-muted">The first row must hold the column names, for example Name, Phone, Email. Columns are matched to your lead fields by name.</p>
        <input type="file" accept=".csv,text/csv" onChange={read} aria-label="CSV file" /></>}
      {file && !progress && <>
        <p className="ld-muted"><b>{file.name}</b> · {file.rows.length} lead{file.rows.length === 1 ? "" : "s"}</p>
        <ul className="ld-map">{file.headers.map((header, index) => <li key={`${header}${index}`}><span>{header}</span><span data-skip={!mapping[index] || undefined}>{mapping[index] ? `→ ${mapping[index].label}` : "not imported"}</span></li>)}</ul>
        <label className="ld-check"><input type="checkbox" checked={callNow} onChange={(event) => setCallNow(event.target.checked)} />Let the AI call each imported lead (uses AI calls)</label>
      </>}
      {progress && <p className="ld-muted" role="status">{finished ? `Imported ${progress.done} of ${progress.total}.${progress.failed ? ` ${progress.failed} could not be saved (missing or invalid required fields).` : ""}` : `Importing… ${progress.done + progress.failed} of ${progress.total}`}</p>}
      <div className="ld-dialog-actions">
        {(!progress || finished) && <button type="button" className="ld-btn" onClick={onClose}>{finished ? "Close" : "Cancel"}</button>}
        {file && !progress && <button type="button" className="ld-btn" data-kind="primary" disabled={!file.rows.length || !mapping.some(Boolean)} onClick={run}>Import {file.rows.length} lead{file.rows.length === 1 ? "" : "s"}</button>}
      </div>
    </div>
  </div>;
}

/** Schedule a follow-up for a lead, or record the outcome of the one that is due. */
function FollowUp({ base, lead, snapshot, onClose, onSaved }) {
  const next = snapshot?.next_action;
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [outcome, setOutcome] = useState("");
  const [busy, setBusy] = useState("");
  const act = async (key, request, message) => {
    setBusy(key);
    try { await request(); toast.success(message); window.dispatchEvent(new Event("arevei:follow-up-changed")); onSaved(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); setBusy(""); }
  };
  const suggest = async () => {
    setBusy("suggest");
    try { const { data } = await api.post(`${base}/leads/${lead.id}/follow-up/suggest`); setTitle(data.title || ""); toast.message(data.reason || "Suggested by your AI Manager"); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(""); }
  };
  return <div className="sm ld-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="ld-dialog" role="dialog" aria-modal="true" aria-labelledby="ld-fu-title">
      <h2 id="ld-fu-title">Follow up with {leadName(lead)}</h2>
      {next && <div className="ld-due"><p className="ld-eyebrow" data-tone="warn">DUE · {dayLabel(next.due_at, true).toUpperCase()}</p><p><b>{next.title}</b></p>
        <label className="sm-field">What happened?<input className="sm-input" value={outcome} onChange={(event) => setOutcome(event.target.value)} placeholder="For example: spoke to her, wants the proposal by Friday" /></label>
        <button type="button" className="ld-btn" data-kind="primary" disabled={busy === "done"} onClick={() => act("done", () => api.patch(`${base}/reminders/${next.id}`, { status: "done", outcome: outcome.trim() }), "Outcome recorded")}>Record outcome</button></div>}
      <p className="ld-eyebrow">{next ? "OR PLAN THE NEXT ONE" : "PLAN A FOLLOW-UP"}</p>
      <label className="sm-field">What to do<input className="sm-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Call to confirm the meeting" maxLength={200} /></label>
      <label className="sm-field">When<input className="sm-input" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} /></label>
      <div className="ld-dialog-actions"><button type="button" className="ld-btn" onClick={onClose}>Cancel</button><button type="button" className="ld-btn" disabled={busy === "suggest"} onClick={suggest}>Suggest with AI</button>
        <button type="button" className="ld-btn" data-kind="primary" disabled={!title.trim() || !when || busy === "save"} onClick={() => act("save", () => api.post(`${base}/leads/${lead.id}/reminders`, { title: title.trim(), note: "", due_at: inputToUtc(when) }), "Follow-up saved")}>Save follow-up</button></div>
    </div>
  </div>;
}

/** The selected lead beside the list (LeadSplit board). The full record opens in the lead page. */
function LeadPanel({ base, wsId, leadId, states, snapshot, onClose, onChanged, onFollowUp }) {
  const [lead, setLead] = useState(null);
  const [insight, setInsight] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true; setLead(null); setInsight(null); setError("");
    api.get(`${base}/leads/${leadId}`).then(({ data }) => { if (live) setLead(data.lead || data); }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    api.get(`/workspaces/${wsId}/sales/leads/${leadId}/insights`).then(({ data }) => { if (live) setInsight(data); }).catch(() => {});
    return () => { live = false; };
  }, [base, wsId, leadId]);
  if (error) return <section className="ld-panel"><p role="alert" className="sm-alert ld-pad">{error}</p></section>;
  if (!lead) return <section className="ld-panel ld-center"><Loader2 size={20} className="sm-spin" /></section>;
  const values = lead.field_values || {};
  const phone = String(values.phone || "").replace(/[^\d+]/g, "");
  const full = `/app/w/${wsId}/crm?lead=${lead.id}`;
  const setStage = async (status) => {
    try { const { data } = await api.patch(`${base}/leads/${lead.id}`, { status }); setLead(data.lead || data); onChanged(); toast.success("Stage updated"); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
  };
  const facts = Object.entries(lead.qualification_data || {}).filter(([, value]) => value !== null && value !== "" && typeof value !== "object").slice(0, 4);
  const notes = [...(lead.lead_notes || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 3);
  const next = snapshot?.next_action;
  return <section className="ld-panel" aria-label={`Lead: ${leadName(lead)}`}>
    <header className="ld-panel-head">
      <div className="ld-panel-top"><div><h2>{leadName(lead)}</h2><p>{[company(lead), values.phone, values.email].filter(Boolean).join(" · ")}</p></div>
        <div className="ld-panel-buttons"><Link className="ld-btn" to={full}>Open full view</Link><button type="button" className="ld-close" aria-label="Close lead panel" onClick={onClose}>×</button></div></div>
      <div className="ld-panel-actions">
        <label><span className="ld-hidden">Stage</span><select value={lead.status || "new"} onChange={(event) => setStage(event.target.value)}>{states.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select></label>
        {phone && <a className="ld-btn" href={`tel:${phone}`}>Call</a>}
        {phone && <a className="ld-btn" href={`https://wa.me/${phone.replace("+", "")}`} target="_blank" rel="noreferrer">WhatsApp</a>}
        {phone && <a className="ld-btn" href={`sms:${phone}`}>SMS</a>}
        {values.email && <a className="ld-btn" href={`mailto:${values.email}`}>Email</a>}
      </div>
    </header>
    <div className="ld-panel-body">
      <section className="ld-box" data-tone="warn"><div className="ld-two">
        <div><p className="ld-eyebrow">LAST RESPONSE{snapshot?.last_response_at ? ` · ${dayLabel(snapshot.last_response_at).toUpperCase()}` : ""}</p><p>{snapshot?.last_response || "Nothing recorded yet."}</p></div>
        <div><p className="ld-eyebrow" data-tone="warn">NEXT ACTION{next?.due_at ? ` · ${dayLabel(next.due_at).toUpperCase()}` : ""}</p><p><b>{next?.title || snapshot?.suggested_action || "No follow-up planned"}</b></p></div></div>
        <div className="ld-box-actions"><button type="button" className="ld-btn" data-kind="primary" onClick={() => onFollowUp(lead)}>{next ? "Record outcome" : "Plan follow-up"}</button><Link className="ld-btn" to={full}>Notes and payments</Link></div></section>
      <div className="ld-two ld-two-gap">
        <section className="ld-box"><p className="ld-eyebrow">QUALIFICATION</p>
          {lead.qualification_score != null ? <p className="ld-score"><b>{lead.qualification_score}</b><span> / 100 · {String(lead.qualification_status || "").replace(/_/g, " ") || "scored"}</span></p> : <p className="ld-muted">Not qualified yet.</p>}
          {facts.length > 0 && <ul className="ld-facts">{facts.map(([key, value]) => <li key={key}><span>{key.replace(/_/g, " ")}</span><span>{String(value)}</span></li>)}</ul>}</section>
        <section className="ld-box" data-tone="hot"><p className="ld-eyebrow" data-tone="amber">AI MANAGER INSIGHT</p><p>{insight ? insight.next_action || "Nothing to add right now." : "Reviewing recorded activity…"}</p></section>
      </div>
      <section className="ld-box"><p className="ld-eyebrow">RECENT ACTIVITY</p>
        {notes.length === 0 ? <p className="ld-muted">No activity recorded yet.</p> : <ul className="ld-activity">{notes.map((note, index) => <li key={note.id || index}><b>{dayLabel(note.created_at)}</b> · {String(note.summary || note.body || "").slice(0, 140)}</li>)}</ul>}
        <p className="ld-more"><Link to={full}>See full history, payments and notes →</Link></p></section>
    </div>
  </section>;
}

function Pipeline({ base, stages, counts, onOpen, revision }) {
  const [columns, setColumns] = useState({}); // stage -> { items, limit }
  const load = useCallback((stage, limit) => api.get(`${base}/leads`, { params: { status: stage, page: 1, limit } })
    .then(({ data }) => setColumns((current) => ({ ...current, [stage]: { items: data.items || [], limit, total: data.total || 0 } }))).catch(() => {}), [base]);
  const keys = stages.map((stage) => stage.key).join(",");
  useEffect(() => { keys.split(",").filter(Boolean).forEach((stage) => load(stage, 3)); }, [keys, load, revision]);
  const snapshots = useSnapshots(base, Object.values(columns).flatMap((column) => column.items), revision);
  return <div className="ld-board">{stages.map((stage) => {
    const column = columns[stage.key];
    const total = column?.total ?? counts[stage.key] ?? 0;
    return <section key={stage.key} aria-label={stage.label} className="ld-col">
      <p className="ld-col-head" data-tone={stageTone(stage.key)}>{stage.label.toUpperCase()}<span>{total}</span></p>
      {(column?.items || []).map((lead) => { const [line, tone] = leadStatusLine(lead, snapshots[lead.id]); return <button type="button" key={lead.id} className="ld-card" onClick={() => onOpen(lead.id)}>
        <span>{leadName(lead)}</span><span>{company(lead) || source(lead)}</span>{line && <span data-tone={tone}>{line}</span>}</button>; })}
      {column && column.items.length === 0 && <p className="ld-muted ld-empty">No leads here.</p>}
      {column && total > column.items.length && <button type="button" className="ld-show" onClick={() => load(stage.key, column.limit + 10)}>Show {total - column.items.length} more</button>}
    </section>;
  })}</div>;
}

export default function Leads() {
  const { ws, shell } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const base = `/workspaces/${ws.id}/crm`;
  const [settings, setSettings] = useState({ states: [], fields: [] });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState(params.get("q") || "");
  const [search, setSearch] = useState(query);
  const [filters, setFilters] = useState({ campaign: "", created_from: "", created_before: "", trashed: false });
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null); // "add" | "import" | { followUp: lead }
  const [revision, setRevision] = useState(0);
  const stage = params.get("stage") || "all";
  const view = params.get("view") === "pipeline" ? "pipeline" : "list";
  const selected = params.get("lead") || "";
  const patch = useCallback((changes) => { const next = new URLSearchParams(params); Object.entries(changes).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key))); setParams(next); }, [params, setParams]);

  useEffect(() => { api.get(`${base}/settings`).then(({ data: next }) => setSettings(next)).catch(() => {}); }, [base]);
  useEffect(() => { const timer = setTimeout(() => { setSearch(query.trim()); setPage(1); }, 350); return () => clearTimeout(timer); }, [query]);
  useEffect(() => { setPage(1); }, [stage, filters]);
  const request = useRef(0);
  useEffect(() => {
    if (view === "pipeline" && !selected) return;
    const id = ++request.current;
    const wanted = { page, limit: PAGE };
    if (stage !== "all") wanted.status = stage;
    if (search) wanted.search = search;
    if (filters.campaign) wanted.campaign = filters.campaign;
    if (filters.created_from) wanted.created_from = new Date(filters.created_from).toISOString();
    if (filters.created_before) wanted.created_before = new Date(`${filters.created_before}T23:59:59`).toISOString();
    if (filters.trashed) wanted.trashed = true;
    api.get(`${base}/leads`, { params: wanted }).then(({ data: next }) => { if (id === request.current) { setData(next); setError(""); } })
      .catch((e) => { if (id === request.current) setError(formatError(e.response?.data?.detail || e.message)); });
  }, [base, view, selected, stage, search, filters, page, revision]);
  useEffect(() => {
    const changed = () => setRevision((value) => value + 1);
    window.addEventListener("arevei:manager-changed", changed); window.addEventListener("arevei:follow-up-changed", changed);
    return () => { window.removeEventListener("arevei:manager-changed", changed); window.removeEventListener("arevei:follow-up-changed", changed); };
  }, []);

  const leads = useMemo(() => data?.items || [], [data]);
  const snapshots = useSnapshots(base, filters.trashed ? [] : leads, revision);
  const states = settings.states || [];
  const open = states.filter((state) => state.key !== "lost");
  const counts = shell?.analytics?.status_counts || {};
  const total = shell?.analytics?.totals?.leads ?? data?.total ?? 0;
  const refresh = () => { setRevision((value) => value + 1); shell?.reloadCounts?.(); };
  const activeFilters = [filters.campaign, filters.created_from, filters.created_before, filters.trashed].filter(Boolean).length;
  const pages = Math.max(1, Math.ceil((data?.total || 0) / PAGE));
  const tabs = [["all", "All", total], ...open.map((state) => [state.key, state.label, counts[state.key] || 0]), ...(states.some((state) => state.key === "lost") ? [["lost", "Lost", counts.lost || 0]] : [])];

  const stageTabs = (compact) => <div role="tablist" aria-label="Stage" className={compact ? "ld-chips" : "ld-tabs"}>{tabs.filter(([key]) => !compact || key !== "lost").map(([key, label, count]) =>
    <button key={key} role="tab" type="button" aria-selected={stage === key} onClick={() => patch({ stage: key === "all" ? "" : key })}>{label} {count}</button>)}</div>;
  const searchBox = (placeholder) => <label className="ld-search"><span className="ld-hidden">{placeholder}</span><span className="ld-search-icon">{searchIcon}</span>
    <input type="search" placeholder={placeholder} value={query} onChange={(event) => setQuery(event.target.value)} /></label>;

  return <div className="sm ld" data-split={selected ? true : undefined}>
    <header className="ld-head"><div><h1>Leads</h1><p>Every enquiry in this campaign, from new to won.</p></div>
      <div className="ld-head-actions"><button type="button" className="ld-btn" data-size="lg" onClick={() => setDialog("import")}>Import CSV</button><button type="button" className="ld-btn" data-kind="primary" data-size="lg" onClick={() => setDialog("add")}>+ Add lead</button></div></header>

    {!selected && <>
      <nav aria-label="Leads and customers" className="ld-switch"><Link to={`/app/w/${ws.id}/leads`} aria-current="page">Leads</Link><Link to={`/app/w/${ws.id}/customers`}>Customers</Link></nav>
      <div className="ld-bar">{stageTabs(false)}
        <div className="ld-tools">{searchBox("Search name, phone or campaign")}
          <button type="button" className="ld-btn" data-size="lg" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters{activeFilters ? ` · ${activeFilters}` : ""}</button>
          <div role="group" aria-label="View" className="ld-view"><button type="button" aria-pressed={view === "list"} onClick={() => patch({ view: "" })}>List</button><button type="button" aria-pressed={view === "pipeline"} onClick={() => patch({ view: "pipeline" })}>Pipeline</button></div></div></div>
      {showFilters && <section className="ld-filters" aria-label="Filters">
        <label className="sm-field">Lead source or campaign<input className="sm-input" value={filters.campaign} onChange={(event) => setFilters({ ...filters, campaign: event.target.value })} placeholder="Meta ad, Website…" /></label>
        <label className="sm-field">Created from<input className="sm-input" type="date" value={filters.created_from} onChange={(event) => setFilters({ ...filters, created_from: event.target.value })} /></label>
        <label className="sm-field">Created until<input className="sm-input" type="date" value={filters.created_before} onChange={(event) => setFilters({ ...filters, created_before: event.target.value })} /></label>
        <label className="ld-check"><input type="checkbox" checked={filters.trashed} onChange={(event) => setFilters({ ...filters, trashed: event.target.checked })} />Show Trash</label>
        {activeFilters > 0 && <button type="button" className="sm-link" onClick={() => setFilters({ campaign: "", created_from: "", created_before: "", trashed: false })}>Clear filters</button>}
      </section>}
    </>}

    {error && <p role="alert" className="sm-alert">{error}</p>}
    {view === "pipeline" && !selected ? <Pipeline base={base} stages={open} counts={counts} revision={revision} onOpen={(id) => patch({ lead: id })} /> : selected ? (
      <div className="ld-split">
        <section className="ld-side" aria-label="Leads"><div className="ld-side-top">{searchBox("Search leads")}{stageTabs(true)}</div>
          <ol>{leads.map((lead) => { const [line, tone] = leadStatusLine(lead, snapshots[lead.id]); return <li key={lead.id}><button type="button" aria-current={lead.id === selected || undefined} onClick={() => patch({ lead: lead.id })}>
            <span className="ld-side-row"><span><b>{leadName(lead)}</b>{company(lead) && <span> · {company(lead)}</span>}</span><StagePill stage={lead.status} states={states} /></span>
            {snapshots[lead.id]?.last_response && <span className="ld-side-text">{snapshots[lead.id].last_response}</span>}{line && <span className="ld-side-line" data-tone={tone}>{line}</span>}</button></li>; })}</ol></section>
        <LeadPanel key={selected} base={base} wsId={ws.id} leadId={selected} states={states} snapshot={snapshots[selected]} onClose={() => patch({ lead: "" })} onChanged={refresh} onFollowUp={(lead) => setDialog({ followUp: lead })} />
      </div>
    ) : <>
      <section aria-label="Leads" className="ld-list"><div className="ld-scroll"><table>
        <thead><tr><th scope="col">Lead</th><th scope="col">Stage</th><th scope="col">Last response</th><th scope="col">Next action</th><th scope="col"><span className="ld-hidden">Actions</span></th></tr></thead>
        <tbody>
          {leads.map((lead) => { const snapshot = snapshots[lead.id]; const next = snapshot?.next_action; const [line, tone] = leadStatusLine(lead, snapshot);
            return <tr key={lead.id}>
              <td><button type="button" className="ld-name" onClick={() => patch({ lead: lead.id })}>{leadName(lead)}</button><div>{[company(lead), source(lead)].filter(Boolean).join(" · ")}</div></td>
              <td><StagePill stage={lead.status} states={states} /></td>
              <td className="ld-last">{snapshot?.last_response ? <><p>{snapshot.last_response}</p><p>{[snapshot.last_response_source, dayLabel(snapshot.last_response_at)].filter(Boolean).join(" · ")}</p></> : <p className="ld-muted">—</p>}</td>
              <td>{next ? <><p><b>{next.title}</b></p><p><span data-tone={tone}>{dayLabel(next.due_at, true)}</span></p></> : line ? <p><span data-tone={tone}>{line}</span></p> : <p className="ld-muted">—</p>}</td>
              <td>{!filters.trashed && <button type="button" className="ld-mini" onClick={() => setDialog({ followUp: lead })}>Follow up</button>}</td>
            </tr>; })}
          {data && leads.length === 0 && <tr><td colSpan={5} className="ld-none">{search || activeFilters || stage !== "all" ? "No leads match. Try another stage or clear the search." : "No leads yet. Add your first lead or connect a lead source in Settings."}</td></tr>}
          {!data && !error && <tr><td colSpan={5} className="ld-none"><Loader2 size={16} className="sm-spin" /> Loading leads…</td></tr>}
        </tbody></table></div></section>
      <div className="ld-cards">{stageTabs(true)}{searchBox("Search leads")}
        {leads.map((lead) => { const [line, tone] = leadStatusLine(lead, snapshots[lead.id]); return <button type="button" key={lead.id} className="ld-phone-card" onClick={() => patch({ lead: lead.id })}>
          <span><span>{leadName(lead)}</span><span>{company(lead) || source(lead)}</span>{line && <span data-tone={tone}>{line}</span>}</span><StagePill stage={lead.status} states={states} /></button>; })}</div>
      {pages > 1 && <nav className="ld-pager" aria-label="Pages"><button type="button" className="ld-mini" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button type="button" className="ld-mini" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></nav>}
      <p className="ld-foot">Filters include created date, lead source and Trash. Lost leads have their own tab. Open a lead to change its stage, plan a follow-up or see its full history.</p>
    </>}

    {dialog === "add" && <AddLead base={base} fields={settings.fields || []} onClose={() => setDialog(null)} onSaved={(lead) => { setDialog(null); refresh(); toast.success(`${leadName(lead.lead || lead)} added`); }} />}
    {dialog === "import" && <ImportCsv base={base} fields={settings.fields || []} onClose={() => setDialog(null)} onDone={refresh} />}
    {dialog?.followUp && <FollowUp base={base} lead={dialog.followUp} snapshot={snapshots[dialog.followUp.id]} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); refresh(); }} />}
  </div>;
}
