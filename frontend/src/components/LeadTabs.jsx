import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import { cachedGet } from "../lib/cache";
import useLiveRefresh from "../hooks/useLiveRefresh";
import CrmReminders from "./CrmReminders";
import LeadAttribution from "./LeadAttribution";
import LeadContactSetting from "./LeadContactSetting";
import LeadNotes, { callLine } from "./LeadNotes";
import LeadPayments from "./LeadPayments";
import LeadPlanCard from "./LeadPlanCard";
import MetaAttribution from "./MetaAttribution";
import QualificationReview from "./QualificationReview";
import QualificationSummary from "./QualificationSummary";
import { OpportunityField, Ownership, QualificationCard, TagChips } from "./LeadParts";
import "../styles/salesmars.css";
import "../pages/sections/Leads.css";
import "../pages/sections/LeadDetail.css";
import "./LeadTabs.css";

/** The lead's tabs, in the order the lead panel has always had them. */
export const LEAD_TABS = ["AI Insights", "Details", "Qualification", "Follow-up", "Payments", "Receipts", "Invoice", "Notes"];
const TAB_KEY = "salesmars:lead-tab";
/** The tab last chosen in this browser session, so it stays open while moving between leads. */
export function rememberedTab() {
  try { const saved = window.sessionStorage.getItem(TAB_KEY); return LEAD_TABS.includes(saved) ? saved : "Details"; } catch { return "Details"; }
}
const rememberTab = (tab) => { try { window.sessionStorage.setItem(TAB_KEY, tab); } catch { /* private mode: the tab is simply not remembered */ } };

const unwrap = (data) => data?.lead || data;
const fail = (error) => toast.error(formatError(error.response?.data?.detail || error.message));
const stamp = (value) => (value ? new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const words = (value) => String(value ?? "").replace(/_/g, " ");
const SOURCE_LABELS = { ai_manager: "AI Manager insight", qualification_engine: "AI call · qualification", manual: "Note", manual_whatsapp: "WhatsApp", sms: "SMS", email: "Email", crm_reminder: "Follow-up", junk: "Marked as junk" };
const INPUT_TYPES = { email: "email", phone: "tel", number: "number", currency: "number", date: "date", datetime: "datetime-local", url: "url" };
export const isCustomer = (lead) => lead.customer_status === "customer" || Boolean(lead.conversion_type) || (!lead.customer_status && lead.status === "won");

/** What a history row is called, from the note that recorded it. */
export function historyTitle(note) {
  if (note.kind === "ai_call") return note.label || "AI call";
  if (note.kind === "qualification_engine" || note.call_key) return "AI call · qualification";
  return SOURCE_LABELS[note.source] || (note.author ? `Note · ${note.author}` : "Note");
}

/** Notes, stage changes and completed follow-ups as one newest-first list. Each row: title, text, time, dot tone. */
export function historyRows(lead, reminders = [], states = []) {
  const label = (key) => states.find((state) => state.key === key)?.label || String(key || "").replace(/_/g, " ");
  const notes = (lead.lead_notes || []).map((note, index) => ({ key: `n${note.id || index}`, title: historyTitle(note), text: (note.kind === "ai_call" ? callLine(note) : String(note.summary || note.body || "")).slice(0, 260), at: note.created_at,
    tone: note.kind === "ai_call" || note.call_key || note.kind === "qualification_engine" ? "call" : note.source === "ai_manager" ? "insight" : note.source === "email" ? "email" : undefined }));
  const stages = (lead.stage_history || []).map((row, index) => ({ key: `s${index}`, title: "Stage changed", text: `${label(row.from)} → ${label(row.to)}${row.by ? ` · ${row.by}` : row.source === "bulk" ? " · bulk change" : ""}`, at: row.at, tone: "stage" }));
  const done = reminders.filter((item) => item.status === "done").map((item) => ({ key: `r${item.id}`, title: "Follow-up completed", text: item.outcome ? `“${item.outcome}”` : item.title, at: item.completed_at || item.updated_at, tone: "done" }));
  return [...notes, ...stages, ...done].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 20);
}

/** AI Manager's reading of the lead: what to do next, every signal behind it, and the customer's lifetime value. */
function Insights({ wsId, leadId, url }) {
  const [insight, setInsight] = useState(null);
  const [error, setError] = useState("");
  const path = url || `/workspaces/${wsId}/sales/leads/${leadId}/insights`;
  const liveRef = useRef(true);
  const load = useCallback(() => cachedGet(path, undefined, (data) => { if (liveRef.current) { setInsight(data || {}); setError(""); } })
    .catch(() => { if (liveRef.current) setError("Lead insights are unavailable. Your CRM actions remain available."); }), [path]);
  useEffect(() => {
    liveRef.current = true; setInsight(null); setError("");
    load();
    return () => { liveRef.current = false; };
  }, [load]);
  // Insights change after a call, a follow-up or an AI Manager save: refresh then, and otherwise every 5 minutes at most.
  useLiveRefresh(load, { idleMs: 300000, staleMs: 300000, events: ["arevei:follow-up-changed", "arevei:manager-changed", "arevei:lead-metrics-changed"] });
  const customer = insight?.customer;
  return <section className="ld-box" data-tone="hot" aria-label="AI Manager lead insights"><div className="lx-card-head"><h2>AI Manager insights</h2></div>
    {error ? <p role="status" className="ld-muted">{error}</p> : !insight ? <p className="ld-muted">Reviewing recorded activity…</p> : <>
      <p><b>{insight.next_action || "Nothing to add yet. Insights appear after the first call or reply."}</b></p>
      {(insight.signals || []).map((signal) => <p key={signal.code || signal.reason} className="ld-muted">{signal.reason}</p>)}
      {insight.basis && <p className="lt-sub">{insight.basis}</p>}
      {customer && <div className="lt-stack lt-rule"><h4>Customer lifecycle</h4>
        <p>{customer.name} · Collected LTV: {customer.currency} {Number(customer.ltv || 0).toLocaleString()}</p>
        <p className="lt-sub">{(customer.deals || []).length} linked deals · {customer.open_opportunities} open opportunities · Outstanding {customer.currency} {customer.outstanding}</p>
        {insight.request && <p>Current request: {insight.request}</p>}
        <p><Link className="sm-link" to={`/app/w/${wsId}/customers`}>View customer lifecycle</Link></p></div>}
    </>}
  </section>;
}

/** One lead field drawn from the workspace's field definition. It saves when the person leaves it. */
function Field({ field, value, disabled, onChange, onBlur }) {
  const set = (event) => onChange(event.target.value);
  const long = field.type === "long_text" || field.type === "json";
  const shared = { "aria-label": field.label, disabled };
  const control = long ? <textarea className="sm-input lt-area" rows={3} value={value ?? ""} onChange={set} {...shared} />
    : field.type === "boolean" ? <select className="sm-input" value={value === true || value === "true" ? "true" : "false"} onChange={(event) => onChange(event.target.value === "true")} {...shared}><option value="false">No</option><option value="true">Yes</option></select>
    : field.type === "select" ? <select className="sm-input" value={value ?? ""} onChange={set} {...shared}><option value="">Select</option>{(field.options || []).map((option) => <option key={option}>{option}</option>)}</select>
    : <input className="sm-input" type={INPUT_TYPES[field.type] || "text"} value={value ?? ""} onChange={set} {...shared} />;
  return <label className={`sm-field${long ? " lt-wide" : ""}`} onBlur={onBlur}>{field.label}{field.required ? " *" : ""}{control}</label>;
}
const ReadOnly = ({ label, value }) => <div className="lt-ro"><span>{label}</span><span>{value || "Not provided"}</span></div>;

/** Every workspace field for the lead. Editable ones save by themselves on leaving the field. */
function Fields({ base, lead, fields, disabled, onLead }) {
  const [values, setValues] = useState(() => ({ ...(lead.field_values || {}) }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const shown = fields.filter((field) => field.active !== false);
  const locked = (field) => field.editable === false || field.type === "multi_select" || Array.isArray(values[field.key])
    || (field.key === "assigned_salesperson" && lead.sales_assignment && "sales_agent_id" in lead.sales_assignment);
  const editable = shown.filter((field) => !locked(field));
  const save = async () => {
    const saved = lead.field_values || {};
    if (!editable.some((field) => (values[field.key] ?? "") !== (saved[field.key] ?? ""))) return;
    setSaving(true); setError("");
    try {
      const { data } = await api.patch(`${base}/leads/${lead.id}`, { field_values: Object.fromEntries(editable.map((field) => [field.key, values[field.key] ?? (field.type === "boolean" ? false : "")])) });
      onLead(unwrap(data)); window.dispatchEvent(new Event("arevei:lead-metrics-changed"));
    } catch (e) { setError(formatError(e.response?.data?.detail || e.message)); }
    finally { setSaving(false); }
  };
  const readOnlyValue = (field) => field.key === "assigned_salesperson" && lead.sales_assignment && "sales_agent_id" in lead.sales_assignment
    ? (lead.sales_assignment.sales_agent_id ? lead.sales_assignment.sales_agent_name || "Assigned" : "Unassigned")
    : Array.isArray(values[field.key]) ? values[field.key].join(", ") : values[field.key] === true ? "Yes" : values[field.key] === false ? "No" : values[field.key];
  return <>
    <div className="lt-grid">
      {shown.map((field) => locked(field) ? <ReadOnly key={field.key} label={field.label} value={readOnlyValue(field)} />
        : <Field key={field.key} field={field} value={values[field.key]} disabled={disabled} onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))} onBlur={save} />)}
      <ReadOnly label="Captured on" value={stamp(lead.created_at)} />
    </div>
    {shown.length > 0 && <p role="status" className="lt-sub">{saving ? "Saving changes..." : "Core details save automatically when you leave a field."}</p>}
    {error && <div role="alert" className="sm-alert">{error} <button type="button" className="lt-link-btn" onClick={save}>Retry saving</button></div>}
  </>;
}

/**
 * The lead's eight tabs, shared by the Leads side panel and the lead's full view.
 * `onLead` receives the changed lead (or the changed part of it); `onChanged` tells the page its lists are out of date.
 */
/** Optional: why a Lost lead was lost. The business brain reads it when it learns from lost deals. */
function LostReason({ saved, disabled, onSave }) {
  const [text, setText] = useState(saved);
  return <form className="lt-lost" onSubmit={(event) => { event.preventDefault(); onSave(text.trim()); }}>
    <label className="sm-field">Why was it lost? (optional)<input className="sm-input" maxLength={300} value={text} disabled={disabled} placeholder="For example: price too high, chose a competitor" onChange={(event) => setText(event.target.value)} /></label>
    <button type="submit" className="ld-btn" disabled={disabled || text.trim() === saved}>Save reason</button>
  </form>;
}

/**
 * `member`: a shared team member's view. Only the member endpoints under `base` are called; owner-only parts
 * (lead plan, profile choice, tags editing, ownership, do-not-call switch, test lead, review, note removal) are not shown.
 */
export default function LeadTabs({ wsId, base, lead, settings = {}, currency = "INR", revision = 0, onLead, onSettings = () => {}, onChanged = () => {}, onCopyLink, member = false }) {
  const [tab, setTab] = useState(rememberedTab);
  const [busy, setBusy] = useState("");
  const [reminders, setReminders] = useState([]);
  const [tick, setTick] = useState(0); // a follow-up changed somewhere on the page
  const buttons = useRef({});
  const states = settings.states || [];
  const trashed = Boolean(lead.deleted_at);
  const customer = isCustomer(lead);
  const url = `${base}/leads/${lead.id}`;

  useEffect(() => {
    let live = true;
    api.get(`${base}/reminders`, { params: { lead_id: lead.id, status: "done", limit: 20 } }).then(({ data }) => { if (live) setReminders(Array.isArray(data?.items) ? data.items : []); }).catch(() => {});
    return () => { live = false; };
  }, [base, lead.id, revision, tick]);
  useEffect(() => {
    const bump = () => setTick((value) => value + 1);
    window.addEventListener("arevei:follow-up-changed", bump);
    return () => window.removeEventListener("arevei:follow-up-changed", bump);
  }, []);

  const bar = useRef(null);
  const panel = useRef(null);
  /** In the side panel the tab bar sticks to the top while the panel scrolls: a newly chosen tab starts right under it, not scrolled past. */
  const reveal = () => {
    const scroller = panel.current?.closest(".ld-panel-body");
    if (!scroller || !bar.current) return;
    const hidden = panel.current.getBoundingClientRect().top - scroller.getBoundingClientRect().top - bar.current.offsetHeight;
    if (hidden < 0) scroller.scrollTop += hidden;
  };
  const choose = (next, focus) => { setTab(next); rememberTab(next); if (focus) buttons.current[next]?.focus({ preventScroll: true }); reveal(); };
  const onKey = (event) => {
    const index = LEAD_TABS.indexOf(tab);
    const next = event.key === "ArrowRight" ? LEAD_TABS[(index + 1) % LEAD_TABS.length] : event.key === "ArrowLeft" ? LEAD_TABS[(index + LEAD_TABS.length - 1) % LEAD_TABS.length]
      : event.key === "Home" ? LEAD_TABS[0] : event.key === "End" ? LEAD_TABS[LEAD_TABS.length - 1] : null;
    if (next) { event.preventDefault(); choose(next, true); }
  };
  const act = async (key, request, message) => {
    setBusy(key);
    try { const result = await request(); if (message) toast.success(message); return result; }
    catch (e) { fail(e); return null; }
    finally { setBusy(""); }
  };
  const setStage = async (status) => { const result = await act("stage", () => api.patch(url, { status }), "Stage updated"); if (result) { onLead(unwrap(result.data)); onChanged(); } };
  const saveLostReason = async (reason) => { const result = await act("lost", () => api.patch(url, { lost_reason: reason }), "Reason saved"); if (result) onLead(unwrap(result.data)); };
  const setTest = async (checked) => {
    const result = await act("test", () => api.patch(`${url}/test-lead`, { is_test_lead: checked }), checked ? "Test lead saved. Excluded from performance metrics." : "Lead included in performance metrics.");
    if (result) { onLead(unwrap(result.data)); window.dispatchEvent(new Event("arevei:lead-metrics-changed")); }
  };
  const cancelCall = async () => {
    const result = await act("cancel", () => api.post(`${url}/calls/qualification/cancel`, {}), "Scheduled call cancelled");
    if (result?.data?.lead) onLead(result.data.lead);
    if (result) onChanged();
  };
  const addNote = async (body) => {
    const result = await act("note", () => api.post(`${url}/notes`, { body }), "Note added");
    if (!result) return null;
    onLead(unwrap(result.data)); return unwrap(result.data);
  };
  const removeNote = async (noteId) => {
    if (!window.confirm("Remove this note?")) return;
    const result = await act("note", () => api.delete(`${url}/notes/${noteId}`), "Note removed");
    if (result) onLead(unwrap(result.data));
  };
  const copyLink = onCopyLink || (() => navigator.clipboard?.writeText(`${window.location.origin}/app/w/${wsId}/leads/${lead.id}`).then(() => toast.success("Lead link copied")).catch(() => toast.error("Could not copy the link")));
  const result = lead.qualification_call?.engine_result;
  const history = tab === "Details" ? historyRows(lead, reminders, states) : [];
  const payments = (part) => <section className="lx-card"><LeadPayments base={base} lead={lead} currency={currency} disabled={trashed} onUpdated={(updated) => { onLead(updated); onChanged(); }} part={part} /></section>;

  return <div className="lt">
    <div className="lt-tabs" role="tablist" aria-label="Lead sections" onKeyDown={onKey} ref={bar}>
      {LEAD_TABS.map((name, index) => <button key={name} type="button" role="tab" id={`lt-tab-${index}`} aria-selected={tab === name} aria-controls="lt-panel" tabIndex={tab === name ? 0 : -1}
        ref={(node) => { buttons.current[name] = node; }} onClick={() => choose(name)}>{name}</button>)}
    </div>
    <div className="lt-panel" role="tabpanel" id="lt-panel" aria-labelledby={`lt-tab-${LEAD_TABS.indexOf(tab)}`} tabIndex={0} ref={panel}>
      {tab === "AI Insights" && (trashed ? <p className="ld-muted">Restore this lead to see AI insights.</p> : <>
        {!member && <LeadPlanCard wsId={wsId} leadId={lead.id} />}
        <Insights wsId={wsId} leadId={lead.id} url={member ? `${url}/insights` : undefined} />
      </>)}

      {tab === "Details" && <>
        {!member && (lead.customer_id || customer || lead.status === "won") && <section className="ld-box"><p><Link className="sm-link" to={`/app/w/${wsId}/customers`}>View customer lifecycle &amp; LTV</Link></p>
          {lead.customer_id && <p className="ld-muted">Linked {lead.opportunity_kind || "repeat"} opportunity · {lead.repeat_request}</p>}</section>}
        {!customer && <section className="lx-card" aria-label="Convert to customer"><div className="lx-card-head"><h2>Convert to customer</h2></div>
          <LeadPayments base={base} lead={lead} currency={currency} disabled={trashed} onUpdated={(updated) => { onLead(updated); onChanged(); }} part="convert" /></section>}
        <section className="lx-card" aria-label="Lead details"><div className="lx-card-head"><h2>Details</h2></div>
          <div className="lt-grid">
            <label className="sm-field">Stage<select className="sm-input" aria-label="Stage" value={lead.status || "new"} disabled={trashed || busy === "stage"} onChange={(event) => setStage(event.target.value)}>{states.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select></label>
            {member ? <ReadOnly label="Property or product" value={lead.property_name} /> : <OpportunityField wsId={wsId} lead={lead} disabled={trashed} onUpdated={onLead} />}
          </div>
          {lead.status === "lost" && <LostReason key={`${lead.id}-${lead.lost_reason || ""}`} saved={lead.lost_reason || ""} disabled={trashed || busy === "lost"} onSave={saveLostReason} />}
          <Fields key={lead.id} base={base} lead={lead} fields={settings.fields || []} disabled={trashed} onLead={onLead} />
          <div><p className="lt-sub">Tags</p>{member && !(lead.tags || []).length ? <p className="ld-muted">No tags. The owner adds tags.</p> : <TagChips wsId={wsId} lead={lead} library={settings.tag_library} disabled={trashed || member} onLibraryUpdated={(library) => onSettings({ ...settings, tag_library: library })} onUpdated={(updated) => onLead({ tags: unwrap(updated).tags })} />}</div>
        </section>
        <LeadAttribution lead={lead} />
        {member ? <section className="lx-card" aria-label="Assignment"><div className="lt-grid">
          <ReadOnly label="Assigned salesperson" value={lead.assigned_salesperson || "Unassigned"} />
          {lead.sales_assignment?.channel_partner_name && <ReadOnly label="Channel partner" value={lead.sales_assignment.channel_partner_name} />}
          <ReadOnly label="Source" value={lead.source} /></div>
          {lead.do_not_call && <p className="lt-err"><b>Do not call: the owner blocked calls to this lead.</b></p>}
          <p className="lt-sub">Phone, source, assignment and tags are managed by the workspace owner.</p></section>
          : <>
        <MetaAttribution lead={lead} wsId={wsId} onUpdate={onLead} />
        <Ownership wsId={wsId} lead={lead} disabled={trashed} onUpdated={onLead} onCopyLink={copyLink} />
        <LeadContactSetting wsId={wsId} lead={lead} disabled={trashed} onUpdated={onLead} />
        <section className="lx-card" aria-label="Test lead"><label className="lt-check"><input type="checkbox" checked={Boolean(lead.is_test_lead)} disabled={busy === "test"} onChange={(event) => setTest(event.target.checked)} />
          <span><b>Test lead</b><span>{busy === "test" ? "Saving..." : lead.is_test_lead ? "Saved as a test lead. Excluded from performance reports, sales metrics and pipeline value." : "Select to exclude this lead from performance reports, sales metrics and pipeline value. Saves automatically."} Uncheck to include it again.</span></span></label></section></>}
        <section className="lx-card" aria-label="History"><div className="lx-card-head"><h2>History</h2></div>
          {history.length === 0 ? <p className="ld-muted">Calls, messages, notes and stage changes appear here.</p> : <ol className="lx-history">{history.map((item) => <li key={item.key} data-tone={item.tone}><span />
            <div><p>{item.title}<span>{stamp(item.at)}</span></p><p>{item.text}</p></div></li>)}</ol>}</section>
      </>}

      {tab === "Qualification" && <>
        {lead.auto_qualification_enabled === false && <p className="ld-box ld-muted">Automatic AI call was skipped when this lead was added. You can still use Call with AI when needed.</p>}
        <QualificationCard wsId={wsId} lead={lead} disabled={trashed} onUpdated={onLead} member={member} memberBase={member ? base : undefined} />
        <section className="lx-card" aria-label="Call reading"><dl className="lt-dl">
          <div><dt>Lead status</dt><dd>{words(result?.lead_status || lead.lead_status || "NEW")}</dd></div>
          <div><dt>Temperature</dt><dd>{words(result?.lead_temperature || "Not assigned")}</dd></div>
          <div><dt>Extraction confidence</dt><dd>{result && result.confidence_score != null ? `${result.confidence_score}%` : "Not assessed"}</dd></div>
          {lead.qualification_call?.scheduled_for && <div><dt>Scheduled</dt><dd>{stamp(lead.qualification_call.scheduled_for)}</dd></div>}</dl>
          {lead.do_not_call && <p className="lt-err"><b>Do not call: future calls are blocked.</b></p>}</section>
        <QualificationSummary communication={lead.communication_summary || {}} qualification={lead.qualification_call || {}} saving={busy === "cancel"} onCancel={trashed || member ? undefined : cancelCall} />
        {!member && <QualificationReview lead={lead} wsId={wsId} />}
      </>}

      {tab === "Follow-up" && (trashed ? <p className="ld-muted">Restore this lead to plan follow-ups.</p> : <CrmReminders key={lead.id} wsId={wsId} leadId={lead.id} apiBase={base} notifications={!member} />)}
      {tab === "Payments" && payments("payments")}
      {tab === "Receipts" && payments("receipts")}
      {tab === "Invoice" && payments("invoice")}
      {tab === "Notes" && <LeadNotes notes={lead.lead_notes} saving={busy === "note"} onAdd={trashed ? async () => { toast.error("Restore this lead to add notes."); return null; } : addNote} onDelete={trashed || member ? undefined : removeNote} />}
    </div>
  </div>;
}
