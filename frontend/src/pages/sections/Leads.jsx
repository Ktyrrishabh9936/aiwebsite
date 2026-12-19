import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { ChevronDown, Loader2, PhoneCall } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { inputToUtc } from "../../lib/timezone";
import { formatMoneyMinor } from "../../lib/currency";
import { useSalesPeople } from "../../components/SalesTeam";
import LeadTabs from "../../components/LeadTabs";
import { LeadLabels } from "../../components/LeadParts";
import LeadSmsCompose from "../../components/LeadSmsCompose";
import LeadWhatsAppCompose from "../../components/LeadWhatsAppCompose";
import { callingSummary } from "./crm/CrmCalling";
import { Bone, Lines } from "../../components/Skeleton";
import "../../styles/salesmars.css";
import "./Leads.css";

const PAGE_SIZES = [25, 50, 100];
const SIZE_KEY = "salesmars.leads.pageSize";
const savedSize = () => { try { const value = Number(window.localStorage.getItem(SIZE_KEY)); return PAGE_SIZES.includes(value) ? value : 25; } catch { return 25; } };
/** Page numbers to show: always the first and last, the current one and its neighbours, "…" for the gaps. */
export function pageList(page, pages) {
  const wanted = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return wanted.flatMap((n, index) => (index > 0 && n - wanted[index - 1] > 1 ? ["…", n] : [n]));
}
/** A click inside a button, link or form control does its own job and does not open the lead. */
const ownControl = (event) => event.target.closest?.("button, a, input, select, textarea, label") && event.target.closest("button, a, input, select, textarea, label") !== event.currentTarget;
const NO_FILTERS = { source: "", campaign: "", acquisition_channel: "", sales_agent_id: "", channel_partner_id: "", introduced_by_id: "", tags: "", created_from: "", created_before: "", lost: false, junk: false, test_leads: false, trashed: false };
const fail = (e) => toast.error(formatError(e.response?.data?.detail || e.message));
/** Query parameters for the lead list from the filter panel. */
export function filterParams(filters) {
  const wanted = {};
  ["source", "campaign", "acquisition_channel", "sales_agent_id", "channel_partner_id", "introduced_by_id", "tags"].forEach((key) => { if (String(filters[key] || "").trim()) wanted[key] = String(filters[key]).trim(); });
  if (filters.created_from) wanted.created_from = new Date(filters.created_from).toISOString();
  if (filters.created_before) wanted.created_before = new Date(`${filters.created_before}T23:59:59`).toISOString();
  if (filters.lost) wanted.status = "lost";
  if (filters.junk) wanted.junk = "only";
  if (filters.test_leads) wanted.test_leads = "only";
  if (filters.trashed) wanted.trashed = true;
  return wanted;
}
/** The AI crew's open work for today, by lead: who acts next when it is not a person. */
function useAiActions(wsId, revision) {
  const [actions, setActions] = useState({});
  useEffect(() => {
    let live = true;
    cachedGet(`/workspaces/${wsId}/ai-ops/today`, undefined, (data) => { if (!live) return; const map = {};
      (Array.isArray(data?.actions) ? data.actions : []).filter((item) => item.lead_id && ["awaiting_approval", "scheduled", "approved", "running"].includes(item.status)).forEach((item) => { if (!map[item.lead_id] || item.status === "awaiting_approval") map[item.lead_id] = item; });
      setActions(map); }).catch(() => {});
    return () => { live = false; };
  }, [wsId, revision]);
  return actions;
}
/** " · You" when a person acts next, " · AI · <agent>" when the AI crew does. */
export function nextOwner(lead, snapshot, action) {
  const call = lead.qualification_call?.status;
  if (snapshot?.next_action) return ["You", "you"];
  if (action || ["queued", "initiated", "ringing", "in_progress", "calling", "scheduled"].includes(call)) return [`AI${action?.agent_name ? ` · ${action.agent_name}` : ""}`, "ai"];
  return ["", ""];
}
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
  const meeting = snapshot?.meeting;
  if (meeting?.status === "confirmed" && meeting.start) return [`Meeting · ${dayLabel(meeting.start, true, now)}`, "info"];
  if (meeting && ["proposed", "needs_time"].includes(meeting.status)) return ["Meeting asked · waiting for your yes", "warn"];
  if (snapshot?.next_call?.at) return [`AI call · ${dayLabel(snapshot.next_call.at, true, now)}`, "amber"];
  const next = snapshot?.next_action;
  if (next) {
    const overdue = next.due_at && new Date(next.due_at) < now;
    return [`${next.title}${next.due_at ? ` · ${dayLabel(next.due_at, true, now)}` : ""}`, overdue ? "error" : "info"];
  }
  if (["failed", "no_answer", "busy"].includes(call)) return ["Called · no answer", "muted"];
  if (snapshot?.suggested_action) return [snapshot.suggested_action, "warn"];
  return ["", "muted"];
}

const OUTCOMES = { CONNECTED: "answered", CALLBACK_REQUESTED: "asked for a callback", NO_ANSWER: "no answer", BUSY: "busy", SWITCHED_OFF: "switched off",
  UNREACHABLE: "unreachable", DROPPED_CALL: "call dropped", TECHNICAL_ISSUE: "call failed", DND_REQUESTED: "asked not to be called", WRONG_NUMBER: "wrong number", INVALID_NUMBER: "invalid number" };
const OWNER_CALL = { queued: "Calling you to confirm", calling: "Calling you to confirm", retrying: "You did not answer · calling you again",
  scheduled: "Will call you in calling hours", unreached: "Could not reach you · confirm it in the app", not_needed: "Decided · no more calls to you", no_phone: "No phone number to call you" };
/** Last call, next AI call and the open meeting, in plain words, for the lead panel. */
export function contactTimes(snapshot, lead) {
  const rows = [];
  const last = snapshot?.last_call;
  rows.push(["LAST CALL", last?.at ? `${dayLabel(last.at, true)}${OUTCOMES[last.outcome] ? ` · ${OUTCOMES[last.outcome]}` : ""}` : "No call yet"]);
  const call = lead?.qualification_call?.status;
  rows.push(["NEXT AI CALL", ["queued", "initiated", "ringing", "in_progress", "calling"].includes(call) ? "Calling now"
    : snapshot?.next_call?.at ? `${dayLabel(snapshot.next_call.at, true)}${snapshot.next_call.kind === "callback" ? " · callback the lead asked for" : " · another try"}` : "None planned"]);
  const meeting = snapshot?.meeting;
  if (meeting) rows.push(["MEETING", meeting.status === "confirmed" && meeting.start ? `${dayLabel(meeting.start, true)} · confirmed`
    : meeting.start ? `${dayLabel(meeting.start, true)} · waiting for your yes` : "Asked · choose a time",
    OWNER_CALL[meeting.owner_call] || ""]);
  return rows;
}

function StagePill({ stage, states }) {
  return <span className="ld-pill" data-tone={stageTone(stage)}>{states.find((state) => state.key === stage)?.label || stage || "New"}</span>;
}

/** The stage pill as a dropdown: the stage changes right from the table, as on the old leads page. */
function StageSelect({ lead, states, onChange }) {
  const [busy, setBusy] = useState(false);
  const value = lead.status || "new";
  const options = states.some((state) => state.key === value) ? states : [{ key: value, label: value }, ...states];
  const change = async (event) => { const next = event.target.value; if (next === value) return; setBusy(true); try { await onChange(lead, next); } finally { setBusy(false); } };
  return <span className="ld-pill ld-stage-pick" data-tone={stageTone(value)}>
    <select aria-label={`Stage for ${leadName(lead)}`} value={value} disabled={busy} onChange={change}>{options.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select>
    <ChevronDown size={12} aria-hidden="true" /></span>;
}

/** Follow-up snapshots (last response, next action) for the leads on screen. */
function useSnapshots(base, leads, revision) {
  const [snapshots, setSnapshots] = useState({});
  const ids = leads.map((lead) => lead.id).filter(Boolean).slice(0, 100).join(",");
  useEffect(() => {
    if (!ids) return undefined;
    let live = true;
    cachedGet(`${base}/follow-ups/snapshots`, { params: { lead_ids: ids } }, (data) => { if (live) setSnapshots((current) => ({ ...current, ...data })); }).catch(() => {});
    return () => { live = false; };
  }, [base, ids, revision]);
  return snapshots;
}

export function AddLead({ base, fields, onClose, onSaved }) {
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
      <label className="ld-check"><input type="checkbox" checked={callNow} onChange={(event) => setCallNow(event.target.checked)} />Let the AI call this lead (when your new-lead calling setting says)</label>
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

export function ImportCsv({ base, fields, onClose, onDone }) {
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
    const total = file.rows.length; let done = 0; let failed = 0; let known = 0;
    setProgress({ done, failed, known, total });
    for (const row of file.rows) {
      const field_values = Object.fromEntries(mapping.map((field, index) => [field?.key, row[index]]).filter(([key, value]) => key && value));
      // someone already in the CRM (same phone or email) is skipped, never added twice
      try { await api.post(`${base}/leads`, { field_values, trigger_ai_call: callNow }); done += 1; } catch (e) { if (e.response?.status === 409) known += 1; else failed += 1; }
      setProgress({ done, failed, known, total });
    }
    onDone();
  };
  const finished = progress && progress.done + progress.failed + (progress.known || 0) === progress.total;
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
      {progress && <p className="ld-muted" role="status">{finished ? `Imported ${progress.done} of ${progress.total}.${progress.known ? ` ${progress.known} already in your CRM, skipped.` : ""}${progress.failed ? ` ${progress.failed} could not be saved (missing or invalid required fields).` : ""}` : `Importing… ${progress.done + progress.failed + (progress.known || 0)} of ${progress.total}`}</p>}
      <div className="ld-dialog-actions">
        {(!progress || finished) && <button type="button" className="ld-btn" onClick={onClose}>{finished ? "Close" : "Cancel"}</button>}
        {file && !progress && <button type="button" className="ld-btn" data-kind="primary" disabled={!file.rows.length || !mapping.some(Boolean)} onClick={run}>Import {file.rows.length} lead{file.rows.length === 1 ? "" : "s"}</button>}
      </div>
    </div>
  </div>;
}

/** Schedule a follow-up for a lead, or record the outcome of the one that is due. */
function FollowUp({ base, lead, snapshot, autoSuggest, onClose, onSaved }) {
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
  const asked = useRef(false);
  useEffect(() => { if (autoSuggest && !asked.current) { asked.current = true; suggest(); } }); // eslint-disable-line react-hooks/exhaustive-deps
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

/** The selected lead beside the list: who it is, what to do next, and the same eight tabs as the full view. */
function LeadPanel({ base, wsId, leadId, settings, currency, revision, snapshot, approval, onSettings, onClose, onChanged, onFollowUp }) {
  const [lead, setLead] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [compose, setCompose] = useState(""); // "whatsapp" | "sms"
  useEffect(() => {
    let live = true; setLead(null); setError("");
    cachedGet(`${base}/leads/${leadId}`, undefined, (data) => { if (live) setLead(data.lead || data); }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    return () => { live = false; };
  }, [base, leadId]);
  if (error) return <section className="ld-panel"><p role="alert" className="sm-alert ld-pad">{error}</p></section>;
  if (!lead) return <section className="ld-panel" role="status" aria-label="Loading lead"><div className="ld-panel-head" aria-hidden="true"><Bone w="45%" h={20} r={6} /><Bone w="30%" h={12} /><span className="ld-wait-pills"><Bone w={90} h={28} r={999} /><Bone w={90} h={28} r={999} /><Bone w={90} h={28} r={999} /></span></div>
    <div className="ld-panel-body" aria-hidden="true"><div className="ld-box"><Lines count={3} /></div><div className="ld-box"><Lines count={5} /></div></div></section>;
  const states = settings.states || [];
  const values = lead.field_values || {};
  const phone = String(values.phone || "").replace(/[^\d+]/g, "");
  const full = `/app/w/${wsId}/leads/${lead.id}`;
  const trashed = Boolean(lead.deleted_at);
  const junk = lead.qualification_call?.qualification_category === "junk";
  const merge = (updated) => setLead((current) => ({ ...current, ...(updated?.lead || updated) }));
  const act = async (key, request) => {
    setBusy(key);
    try { return await request(); } catch (e) { fail(e); return null; } finally { setBusy(""); }
  };
  const setStage = async (status) => {
    try { const { data } = await api.patch(`${base}/leads/${lead.id}`, { status }); setLead(data.lead || data); onChanged(); toast.success("Stage updated"); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
  };
  const callWithAi = async () => {
    if (!window.confirm(`Start an AI call to ${leadName(lead)} now? Your voice agent phones ${values.phone} straight away.`)) return;
    const result = await act("call", () => api.post(`${base}/leads/${lead.id}/calls/outbound`, {}));
    if (!result) return;
    if (result.data?.status === "already_active") toast.message(result.data.reason || "An AI call to this lead is already in progress.");
    else toast.success(`AI call started${result.data?.agent_display_name ? ` with ${result.data.agent_display_name}` : ""}.`);
    if (result.data?.lead) merge(result.data.lead);
    onChanged();
  };
  const trash = async () => {
    if (!window.confirm(`Move ${leadName(lead)} to Trash? You can restore it from the Trash filter.`)) return;
    if (await act("trash", () => api.delete(`${base}/leads/${lead.id}`))) { toast.success("Moved to Trash"); onChanged(); onClose(); }
  };
  const restore = async () => {
    const result = await act("restore", () => api.post(`${base}/leads/${lead.id}/restore`, {}));
    if (result) { toast.success("Lead restored"); merge({ deleted_at: null, delete_after: null, ...(result.data?.lead || result.data) }); onChanged(); }
  };
  const markSent = async (body) => {
    const payload = typeof body === "string" ? { body } : body;
    const result = await act("note", () => api.post(`${base}/leads/${lead.id}/notes`, payload));
    if (!result) return null;
    toast.success(payload.source === "manual_whatsapp" ? "WhatsApp message marked sent" : "Note added");
    merge(result.data); return result.data?.lead || result.data;
  };
  const next = snapshot?.next_action;
  const approve = async () => {
    try { await api.post(`/workspaces/${wsId}/ai-ops/actions/${approval.id}/approve`, {}); toast.success("Approved. Your AI crew will send it."); onChanged(); }
    catch (e) { fail(e); }
  };
  const callTitle = junk ? "Junk leads cannot be called" : phone ? "Call with AI" : "Phone number required";
  return <section className="ld-panel" aria-label={`Lead: ${leadName(lead)}`}>
    <header className="ld-panel-head">
      <div className="ld-panel-top"><div><h2>{leadName(lead)}</h2><p>{[company(lead), values.phone, values.email].filter(Boolean).join(" · ")}</p>
        {lead.created_at && <p>Captured on {new Date(lead.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}{junk ? " · Junk" : ""}{lead.is_test_lead ? " · Test lead" : ""}</p>}
        <LeadLabels wsId={wsId} lead={lead} settings={settings} onSettings={onSettings} onLead={merge} disabled={trashed} /></div>
        <div className="ld-panel-buttons"><Link className="ld-btn" to={full}>Open full view</Link><button type="button" className="ld-close" aria-label="Close lead panel" onClick={onClose}>×</button></div></div>
      {trashed ? <div className="ld-panel-actions"><button type="button" className="ld-btn" data-kind="primary" disabled={busy === "restore"} onClick={restore}>{busy === "restore" ? "Restoring…" : "Restore"}</button>
        <p className="ld-muted">This lead is in trash{lead.delete_after ? ` and can be restored until ${new Date(lead.delete_after).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}.</p></div>
        : <div className="ld-panel-actions">
          <label><span className="ld-hidden">Stage</span><select value={lead.status || "new"} onChange={(event) => setStage(event.target.value)}>{states.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select></label>
          <button type="button" className="ld-btn" disabled={!phone} title={phone ? "Send a WhatsApp message" : "Phone number required"} onClick={() => setCompose("whatsapp")}>WhatsApp</button>
          <button type="button" className="ld-btn" disabled={!phone} title={phone ? "Send an SMS" : "Phone number required"} onClick={() => setCompose("sms")}>SMS</button>
          <button type="button" className="ld-btn" disabled={!phone || junk || busy === "call"} title={callTitle} onClick={callWithAi}>{busy === "call" ? "Calling…" : "Call with AI"}</button>
          {values.email && <a className="ld-btn" href={`mailto:${values.email}`}>Email</a>}
          <button type="button" className="ld-btn" disabled={busy === "trash"} onClick={trash}>Trash</button>
        </div>}
    </header>
    <div className="ld-panel-body">
      <section className="ld-box" data-tone="warn"><div className="ld-two">
        <div><p className="ld-eyebrow">LAST RESPONSE{snapshot?.last_response_at ? ` · ${dayLabel(snapshot.last_response_at).toUpperCase()}` : ""}</p><p>{snapshot?.last_response || "Nothing recorded yet."}</p></div>
        <div><p className="ld-eyebrow" data-tone="warn">NEXT ACTION{next?.due_at ? ` · ${dayLabel(next.due_at).toUpperCase()}` : ""}</p><p><b>{next?.title || snapshot?.suggested_action || "No follow-up planned"}</b></p></div></div>
        <dl className="ld-times">{contactTimes(snapshot, lead).map(([label, value, note]) => <div key={label}><dt className="ld-eyebrow">{label}</dt><dd>{value}{note && <span>{note}</span>}</dd></div>)}</dl>
        {approval?.status === "awaiting_approval" && <p className="ld-muted">Waiting for your yes: {approval.purpose_label || approval.reason || `AI ${approval.kind}`}{approval.agent_name ? ` · ${approval.agent_name}` : ""}</p>}
        {!trashed && <div className="ld-box-actions">{approval?.status === "awaiting_approval" && <button type="button" className="ld-btn" data-kind="primary" onClick={approve}>Approve and send</button>}
          <button type="button" className="ld-btn" data-kind={approval?.status === "awaiting_approval" ? undefined : "primary"} onClick={() => onFollowUp(lead)}>{next ? "Record outcome" : "Plan follow-up"}</button>
          <button type="button" className="ld-btn" onClick={() => onFollowUp(lead, true)}>Suggest with AI</button></div>}</section>
      <LeadTabs wsId={wsId} base={base} lead={lead} settings={settings} currency={currency} revision={revision} onLead={merge} onSettings={onSettings} onChanged={onChanged} />
    </div>
    <LeadWhatsAppCompose open={compose === "whatsapp"} onOpenChange={(open) => setCompose(open ? "whatsapp" : "")} phone={values.phone} leadName={leadName(lead)} onMarkSent={markSent} />
    <LeadSmsCompose open={compose === "sms"} onOpenChange={(open) => setCompose(open ? "sms" : "")} wsId={wsId} lead={lead} />
  </section>;
}

function Pipeline({ base, stages, counts, onOpen, onMoved, revision, search, filters }) {
  const [columns, setColumns] = useState({}); // stage -> { items, limit }
  const [drag, setDrag] = useState(null); // { id, from }
  const [over, setOver] = useState("");
  const load = useCallback((stage, limit) => cachedGet(`${base}/leads`, { params: { ...filters, status: stage, page: 1, limit, ...(search ? { search } : {}) } },
    (data) => setColumns((current) => ({ ...current, [stage]: { items: data.items || [], limit, total: data.total || 0 } }))).catch(() => {}), [base, search, filters]);
  const keys = stages.map((stage) => stage.key).join(",");
  useEffect(() => { keys.split(",").filter(Boolean).forEach((stage) => load(stage, 3)); }, [keys, load, revision]);
  const snapshots = useSnapshots(base, Object.values(columns).flatMap((column) => column.items), revision);
  const move = async (id, from, to) => {
    if (!to || to === from) return;
    try {
      await api.patch(`${base}/leads/${id}`, { status: to });
      toast.success(`Moved to ${stages.find((stage) => stage.key === to)?.label || to}`);
      [from, to].forEach((stage) => load(stage, columns[stage]?.limit || 3)); onMoved();
    } catch (e) { fail(e); }
  };
  return <div className="ld-board">{stages.map((stage) => {
    const column = columns[stage.key];
    const total = column?.total ?? counts[stage.key] ?? 0;
    return <section key={stage.key} aria-label={stage.label} className="ld-col" data-over={over === stage.key || undefined}
      onDragOver={(event) => { if (drag) { event.preventDefault(); if (over !== stage.key) setOver(stage.key); } }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(""); }}
      onDrop={(event) => { event.preventDefault(); const moved = drag; setDrag(null); setOver(""); if (moved) move(moved.id, moved.from, stage.key); }}>
      <p className="ld-col-head" data-tone={stageTone(stage.key)}>{stage.label.toUpperCase()}<span>{total}</span></p>
      {(column?.items || []).map((lead) => { const [line, tone] = leadStatusLine(lead, snapshots[lead.id]); return <div key={lead.id} className="ld-card" draggable data-dragging={drag?.id === lead.id || undefined}
        onClick={(event) => { if (!ownControl(event)) onOpen(lead.id); }}
        onDragStart={(event) => { event.dataTransfer?.setData("text/plain", lead.id); if (event.dataTransfer) event.dataTransfer.effectAllowed = "move"; setDrag({ id: lead.id, from: stage.key }); }} onDragEnd={() => { setDrag(null); setOver(""); }}>
        <button type="button" className="ld-card-open" onClick={() => onOpen(lead.id)}><span>{leadName(lead)}</span><span>{company(lead) || source(lead)}</span>{line && <span data-tone={tone}>{line}</span>}</button>
        <select className="ld-card-move" aria-label={`Move ${leadName(lead)} to another stage`} value="" onChange={(event) => move(lead.id, stage.key, event.target.value)}><option value="">Move to…</option>{stages.filter((item) => item.key !== stage.key).map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></div>; })}
      {!column && Math.min(total, 3) > 0 && Array.from({ length: Math.min(total, 3) }, (_, i) => <div key={i} className="ld-card ld-card-wait" aria-hidden="true"><Bone w="65%" h={13} /><Bone w="45%" h={11} /></div>)}
      {column && column.items.length === 0 && <p className="ld-muted ld-empty">No leads here.</p>}
      {column && total > column.items.length && <button type="button" className="ld-show" onClick={() => load(stage.key, column.limit + 10)}>Show {total - column.items.length} more</button>}
    </section>;
  })}</div>;
}

export default function Leads() {
  const { ws, shell } = useOutletContext();
  const navigate = useNavigate();
  const people = useSalesPeople(ws.id);
  const [params, setParams] = useSearchParams();
  const base = `/workspaces/${ws.id}/crm`;
  const [settings, setSettings] = useState({ states: [], fields: [] });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState(params.get("q") || "");
  const [search, setSearch] = useState(query);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [picked, setPicked] = useState([]); // lead ids ticked for a bulk change
  const [bulkBusy, setBulkBusy] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [size, setSize] = useState(savedSize);
  const [selecting, setSelecting] = useState(false); // checkboxes and bulk actions show only in select mode
  const [shownKey, setShownKey] = useState(""); // which page/filter the rows on screen belong to
  const listRef = useRef(null);
  const [dialog, setDialog] = useState(null); // "add" | "import" | { followUp: lead }
  const [revision, setRevision] = useState(0);
  const [calling, setCalling] = useState("");
  const [pipelineValue, setPipelineValue] = useState(null);
  const stage = params.get("stage") || "all";
  const view = params.get("view") === "pipeline" ? "pipeline" : "list";
  const selected = params.get("lead") || "";
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const patch = useCallback((changes) => { const next = new URLSearchParams(params); Object.entries(changes).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key))); setParams(next); }, [params, setParams]);

  useEffect(() => { cachedGet(`${base}/settings`, undefined, (next) => setSettings(next)).catch(() => {}); }, [base]);
  // The Calling button shows the workspace's new-lead calling mode; Settings › CRM settings › Calling announces a change.
  useEffect(() => {
    const load = () => api.get(`${base}/qualification/profiles`).then(({ data: next }) => setCalling(callingSummary(next?.calling_settings))).catch(() => {});
    load(); window.addEventListener("arevei:calling-changed", load);
    return () => window.removeEventListener("arevei:calling-changed", load);
  }, [base]);
  const filterQuery = useMemo(() => filterParams(filters), [filters]);
  // The board has its own stage columns and never shows Trash, so Lost and Trash only filter the list.
  const boardQuery = useMemo(() => Object.fromEntries(Object.entries(filterQuery).filter(([key]) => key !== "status" && key !== "trashed")), [filterQuery]);
  useEffect(() => { const timer = setTimeout(() => setSearch(query.trim()), 350); return () => clearTimeout(timer); }, [query]);
  // A new stage, filter or search starts again from page 1 with nothing ticked.
  const listKey = `${stage}|${JSON.stringify(filters)}|${search}`;
  const lastListKey = useRef(listKey);
  useEffect(() => {
    if (lastListKey.current === listKey) return;
    lastListKey.current = listKey;
    setPicked([]);
    setParams((current) => { if (!current.get("page")) return current; const next = new URLSearchParams(current); next.delete("page"); return next; }, { replace: true });
  }, [listKey, setParams]);
  const request = useRef(0);
  useEffect(() => {
    if (view === "pipeline" && !selected) return;
    const id = ++request.current;
    const wanted = { page, limit: size, ...(stage !== "all" ? { status: stage } : {}), ...(search ? { search } : {}), ...filterQuery };
    const key = JSON.stringify(wanted);
    cachedGet(`${base}/leads`, { params: wanted }, (next) => { if (id === request.current) { setData(next); setShownKey(key); setError(""); } })
      .catch((e) => { if (id === request.current) setError(formatError(e.response?.data?.detail || e.message)); });
  }, [base, view, selected, stage, search, filterQuery, page, size, revision]);
  useEffect(() => {
    if (view !== "pipeline" || selected) return undefined;
    let live = true;
    api.get(`${base}/pipeline-value`, { params: { ...boardQuery, ...(search ? { search } : {}) } }).then(({ data: next }) => { if (live) setPipelineValue(next); }).catch(() => { if (live) setPipelineValue(null); });
    return () => { live = false; };
  }, [base, view, selected, boardQuery, search, revision]);
  useEffect(() => {
    const changed = () => setRevision((value) => value + 1);
    window.addEventListener("arevei:manager-changed", changed); window.addEventListener("arevei:follow-up-changed", changed);
    return () => { window.removeEventListener("arevei:manager-changed", changed); window.removeEventListener("arevei:follow-up-changed", changed); };
  }, []);

  const leads = useMemo(() => data?.items || [], [data]);
  const snapshots = useSnapshots(base, filters.trashed ? [] : leads, revision);
  const aiActions = useAiActions(ws.id, revision);
  const states = settings.states || [];
  const open = states.filter((state) => state.key !== "lost");
  const counts = shell?.analytics?.status_counts || {};
  const total = shell?.analytics?.totals?.leads ?? data?.total ?? 0;
  const refresh = () => { setRevision((value) => value + 1); shell?.reloadCounts?.(); };
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const setFilter = (key) => (event) => setFilters({ ...filters, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value });
  const tagNames = (settings.tag_library || []).map((item) => item.label).filter(Boolean);
  const toggle = (id) => setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  const allPicked = leads.length > 0 && leads.every((lead) => picked.includes(lead.id));
  const bulk = async (body, done) => {
    setBulkBusy(true);
    try {
      const { data: result } = await api.post(`${base}/leads/bulk`, { ...body, lead_ids: picked });
      if (result.updated) toast.success(`${result.updated} lead${result.updated === 1 ? "" : "s"} ${done}`);
      if (result.failed?.length) toast.error(`${result.failed.length} could not be changed: ${result.failed[0].detail}`);
      setPicked((result.failed || []).map((item) => item.id)); refresh();
    } catch (e) { fail(e); } finally { setBulkBusy(false); }
  };
  const askManager = () => {
    const names = leads.filter((lead) => picked.includes(lead.id)).map(leadName);
    const prompt = `Look at these ${names.length} leads together and tell me the best next step for each: ${names.join(", ")}.`;
    navigate(`/app/w/${ws.id}?ask=${encodeURIComponent(prompt)}`);
  };
  const agents = people.filter((person) => person.role === "sales_agent" && person.active);
  const partners = people.filter((person) => person.role === "channel_partner");
  const listTotal = data?.total || 0;
  const pages = Math.max(1, Math.ceil(listTotal / size));
  const wantedKey = JSON.stringify({ page, limit: size, ...(stage !== "all" ? { status: stage } : {}), ...(search ? { search } : {}), ...filterQuery });
  const turning = Boolean(data) && shownKey !== wantedKey; // the old rows stay, dimmed, until the next page arrives
  const goTo = (next) => {
    const target = Math.min(Math.max(1, next), pages);
    if (target === page) return;
    patch({ page: target > 1 ? String(target) : "" });
    const top = listRef.current;
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const changeSize = (value) => { setSize(value); try { window.localStorage.setItem(SIZE_KEY, String(value)); } catch { /* private mode */ } patch({ page: "" }); };
  const stopSelecting = () => { setSelecting(false); setPicked([]); };
  const ticks = selecting && !filters.trashed;
  const columns = ticks ? 6 : 5;
  const changeStage = async (lead, status) => {
    try {
      await api.patch(`${base}/leads/${lead.id}`, { status });
      setData((current) => current && { ...current, items: (current.items || []).map((item) => (item.id === lead.id ? { ...item, status } : item)) });
      toast.success(`${leadName(lead)} moved to ${states.find((state) => state.key === status)?.label || status}`);
      shell?.reloadCounts?.(); setRevision((count) => count + 1);
    } catch (e) { fail(e); }
  };
  const openRow = (event, id) => { if (!ownControl(event)) patch({ lead: id }); };
  const rowKey = (event, id) => { if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) { event.preventDefault(); patch({ lead: id }); } };
  const tabs = [["all", "All", total], ...open.map((state) => [state.key, state.label, counts[state.key] || 0])];
  const pipeline = view === "pipeline" && !selected;

  const stageTabs = (compact) => <div role="tablist" aria-label="Stage" className={compact ? "ld-chips" : "ld-tabs"}>{tabs.filter(([key]) => !compact || !selected || stageTone(key) !== "won").map(([key, label, count]) =>
    <button key={key} role="tab" type="button" aria-selected={stage === key} onClick={() => patch({ stage: key === "all" ? "" : key, page: "" })}>{label} {count}</button>)}</div>;
  const searchBox = (placeholder) => <label className="ld-search"><span className="ld-hidden">{placeholder}</span><span className="ld-search-icon">{searchIcon}</span>
    <input type="search" placeholder={placeholder} value={query} onChange={(event) => setQuery(event.target.value)} /></label>;

  return <div className="sm ld" data-split={selected ? true : undefined}>
    <header className="ld-head"><div><h1>{pipeline ? "Pipeline" : "Leads"}</h1><p>{pipeline ? `Sales Superintelligence Pipeline · ${ws.name || "this workspace"}` : selected ? `${ws.name || "This workspace"} · ${total} lead${total === 1 ? "" : "s"}` : "Every enquiry in this campaign, from new to won."}</p></div>
      <div className="ld-head-actions"><Link to={`/app/w/${ws.id}/settings/crm/calling`} className="ld-btn ld-calling" data-size="lg" aria-label={`Calling: ${calling || "settings"}. Open calling settings`} title="New-lead calling settings"><PhoneCall size={15} aria-hidden="true" /><span>{calling ? `Calling · ${calling}` : "Calling"}</span></Link>{!pipeline && !selected && <button type="button" className="ld-btn" data-size="lg" onClick={() => setDialog("import")}>Import CSV</button>}<button type="button" className="ld-btn" data-kind="primary" data-size="lg" onClick={() => setDialog("add")}>+ Add lead</button></div></header>

    {!selected && <>
      <nav aria-label="Leads and customers" className="ld-switch"><Link to={`/app/w/${ws.id}/leads`} aria-current="page">Leads</Link><Link to={`/app/w/${ws.id}/customers`}>Customers</Link></nav>
      <div className="ld-bar">{pipeline ? <div className="ld-board-info">{pipelineValue && <p className="ld-value">Pipeline value <b>{formatMoneyMinor(pipelineValue.value_minor, pipelineValue.currency)}</b></p>}<p className="ld-hint">Drag a card to change its stage</p></div> : stageTabs(false)}
        <div className="ld-tools">{searchBox("Search name, phone or campaign")}
          {!pipeline && !filters.trashed && <button type="button" className="ld-btn ld-select" data-size="lg" aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>{selecting ? "Cancel" : "Select"}</button>}
          <button type="button" className="ld-btn" data-size="lg" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters{activeFilters ? ` · ${activeFilters}` : ""}</button>
          <div role="group" aria-label="View" className="ld-view"><button type="button" aria-pressed={view === "list"} onClick={() => patch({ view: "" })}>List</button><button type="button" aria-pressed={view === "pipeline"} onClick={() => patch({ view: "pipeline" })}>Pipeline</button></div></div></div>
      {showFilters && <section className="ld-filters" aria-label="Filters">
        <label className="sm-field">Lead source<input className="sm-input" value={filters.source} onChange={setFilter("source")} placeholder="Meta ad, Website…" /></label>
        <label className="sm-field">Campaign<input className="sm-input" value={filters.campaign} onChange={setFilter("campaign")} placeholder="Campaign name" /></label>
        <label className="sm-field">Acquisition channel<select className="sm-input" value={filters.acquisition_channel} onChange={setFilter("acquisition_channel")}><option value="">Any</option><option value="direct">Direct enquiry</option><option value="marketing">Marketing</option><option value="referral">Referral</option></select></label>
        <label className="sm-field">Sales agent<select className="sm-input" value={filters.sales_agent_id} onChange={setFilter("sales_agent_id")}><option value="">Any</option>{people.filter((person) => person.role === "sales_agent").map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label className="sm-field">Lead brought by<select className="sm-input" value={filters.introduced_by_id} onChange={setFilter("introduced_by_id")}><option value="">Anyone</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label className="sm-field">Channel partner<select className="sm-input" value={filters.channel_partner_id} onChange={setFilter("channel_partner_id")}><option value="">Any</option>{partners.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label className="sm-field">Tag{tagNames.length ? <select className="sm-input" value={filters.tags} onChange={setFilter("tags")}><option value="">Any</option>{tagNames.map((name) => <option key={name}>{name}</option>)}</select>
          : <input className="sm-input" value={filters.tags} onChange={setFilter("tags")} placeholder="Tag name" />}</label>
        <label className="sm-field">Created from<input className="sm-input" type="date" value={filters.created_from} onChange={setFilter("created_from")} /></label>
        <label className="sm-field">Created until<input className="sm-input" type="date" value={filters.created_before} onChange={setFilter("created_before")} /></label>
        <div className="ld-filter-checks">{[["lost", "Lost"], ["junk", "Junk"], ["test_leads", "Test leads"], ["trashed", "Trash"]].filter(([key]) => !pipeline || !["lost", "trashed"].includes(key)).map(([key, label]) => <label key={key} className="ld-check"><input type="checkbox" checked={filters[key]} onChange={setFilter(key)} />{label}</label>)}
          {activeFilters > 0 && <button type="button" className="sm-link" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>}</div>
      </section>}
    </>}

    {error && <p role="alert" className="sm-alert">{error}</p>}
    {view === "pipeline" && !selected ? <Pipeline base={base} stages={open} counts={counts} revision={revision} search={search} filters={boardQuery} onMoved={() => shell?.reloadCounts?.()} onOpen={(id) => navigate(`/app/w/${ws.id}/leads/${id}`)} /> : selected ? (
      <div className="ld-split">
        <section className="ld-side" aria-label="Leads"><div className="ld-side-top">{searchBox("Search leads")}{stageTabs(true)}</div>
          <ol>{leads.map((lead) => { const [line, tone] = leadStatusLine(lead, snapshots[lead.id]); return <li key={lead.id}><button type="button" aria-current={lead.id === selected || undefined} onClick={() => patch({ lead: lead.id })}>
            <span className="ld-side-row"><span><b>{leadName(lead)}</b>{company(lead) && <span> · {company(lead)}</span>}</span><StagePill stage={lead.status} states={states} /></span>
            {snapshots[lead.id]?.last_response && <span className="ld-side-text">{snapshots[lead.id].last_response}</span>}{line && <span className="ld-side-line" data-tone={tone}>{line}</span>}</button></li>; })}</ol></section>
        <LeadPanel key={selected} base={base} wsId={ws.id} leadId={selected} settings={settings} currency={ws.currency || "INR"} revision={revision} snapshot={snapshots[selected]} approval={aiActions[selected]} onSettings={setSettings} onClose={() => patch({ lead: "" })} onChanged={refresh} onFollowUp={(lead, autoSuggest) => setDialog({ followUp: lead, autoSuggest })} />
      </div>
    ) : <>
      {ticks && <section className="ld-bulk" aria-label="Bulk actions"><b>{picked.length ? `${picked.length} selected` : "Tick the leads to change together"}</b>
        <select className="sm-input" aria-label="Change stage of the selected leads" disabled={bulkBusy || !picked.length} value="" onChange={(event) => event.target.value && bulk({ action: "stage", status: event.target.value }, "moved")}><option value="">Change stage…</option>{states.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select>
        <select className="sm-input" aria-label="Assign the selected leads" disabled={bulkBusy || !agents.length || !picked.length} value="" onChange={(event) => event.target.value && bulk({ action: "assign", sales_assignment: { sales_agent_id: event.target.value } }, "assigned")}><option value="">{agents.length ? "Assign to…" : "No sales agents yet"}</option>{agents.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select>
        <button type="button" className="ld-btn" disabled={!picked.length} onClick={askManager}>Ask the AI Manager</button>
        <button type="button" className="ld-btn" disabled={bulkBusy || !picked.length} onClick={() => window.confirm(`Move ${picked.length} lead${picked.length === 1 ? "" : "s"} to Trash? You can restore them from the Trash filter.`) && bulk({ action: "archive" }, "moved to Trash")}>Move to Trash</button>
        {picked.length > 0 && <button type="button" className="sm-link" onClick={() => setPicked([])}>Clear</button>}
        <button type="button" className="ld-btn" onClick={stopSelecting}>Cancel</button></section>}
      <section aria-label="Leads" className="ld-list" ref={listRef} data-turning={turning || undefined} aria-busy={turning || undefined}><div className="ld-scroll"><table>
        <thead><tr>{ticks && <th scope="col" className="ld-tick"><input type="checkbox" aria-label="Select all leads on this page" checked={allPicked} onChange={() => setPicked(allPicked ? [] : leads.map((lead) => lead.id))} /></th>}<th scope="col">Lead</th><th scope="col">Stage</th><th scope="col">Last response</th><th scope="col">Next action</th><th scope="col"><span className="ld-hidden">Actions</span></th></tr></thead>
        <tbody>
          {leads.map((lead) => { const snapshot = snapshots[lead.id]; const next = snapshot?.next_action; const action = aiActions[lead.id]; const [line, tone] = leadStatusLine(lead, snapshot); const [owner, ownerTone] = nextOwner(lead, snapshot, action);
            const ownerText = owner && <span className="ld-owner" data-owner={ownerTone}> · {owner}</span>;
            return <tr key={lead.id} className="ld-row" tabIndex={0} aria-label={`Open ${leadName(lead)}`} data-picked={picked.includes(lead.id) || undefined}
              onClick={(event) => openRow(event, lead.id)} onKeyDown={(event) => rowKey(event, lead.id)}>
              {ticks && <td className="ld-tick"><input type="checkbox" aria-label={`Select ${leadName(lead)}`} checked={picked.includes(lead.id)} onChange={() => toggle(lead.id)} /></td>}
              <td><button type="button" className="ld-name" onClick={() => patch({ lead: lead.id })}>{leadName(lead)}</button><div>{[company(lead), source(lead)].filter(Boolean).join(" · ")}</div></td>
              <td>{filters.trashed ? <StagePill stage={lead.status} states={states} /> : <StageSelect lead={lead} states={states} onChange={changeStage} />}</td>
              <td className="ld-last">{snapshot?.last_response ? <><p>{snapshot.last_response}</p><p>{[snapshot.last_response_source, dayLabel(snapshot.last_response_at)].filter(Boolean).join(" · ")}</p></> : <p className="ld-muted">—</p>}</td>
              <td>{next ? <><p><b>{next.title}</b></p><p><span data-tone={tone}>{dayLabel(next.due_at, true)}</span>{ownerText}</p></>
                : snapshot?.meeting && action?.status !== "awaiting_approval" ? <p><span data-tone={tone}>{line}</span></p>
                : action ? <><p><b>{action.purpose_label || action.reason || `AI ${action.kind}`}</b></p><p><span data-tone={action.status === "awaiting_approval" ? "warn" : "amber"}>{action.status === "awaiting_approval" ? "Waiting for your yes" : action.scheduled_for ? dayLabel(action.scheduled_for, true) : "Today"}</span>{ownerText}</p></>
                : line ? <p><span data-tone={tone}>{line}</span>{ownerText}</p> : <p className="ld-muted">—</p>}</td>
              <td>{!filters.trashed && <button type="button" className="ld-mini" onClick={() => setDialog({ followUp: lead })}>Follow up</button>}</td>
            </tr>; })}
          {data && leads.length === 0 && <tr><td colSpan={columns} className="ld-none">{search || activeFilters || stage !== "all" ? "No leads match. Try another stage or clear the search." : "No leads yet. Add your first lead or connect a lead source in Settings."}</td></tr>}
          {!data && !error && Array.from({ length: Math.min(size, 10) }, (_, i) => <tr key={`wait${i}`} className="ld-row-wait" aria-hidden="true">
            {ticks && <td className="ld-tick" />}<td><Bone w={`${60 - (i % 3) * 10}%`} h={13} /><Bone w="40%" h={11} style={{ marginTop: 6 }} /></td><td><Bone w={96} h={28} r={8} /></td>
            <td><Bone w="80%" h={12} /><Bone w="45%" h={11} style={{ marginTop: 6 }} /></td><td><Bone w="70%" h={12} /><Bone w="40%" h={11} style={{ marginTop: 6 }} /></td><td><Bone w={72} h={28} r={8} /></td></tr>)}
        </tbody></table></div></section>
      <div className="ld-cards">{stageTabs(true)}{searchBox("Search leads")}
        {leads.map((lead) => { const [line, tone] = leadStatusLine(lead, snapshots[lead.id]); return <button type="button" key={lead.id} className="ld-phone-card" onClick={() => patch({ lead: lead.id })}>
          <span><span>{leadName(lead)}</span><span>{company(lead) || source(lead)}</span>{line && <span data-tone={tone}>{line}</span>}</span><StagePill stage={lead.status} states={states} /></button>; })}</div>
      {listTotal > 0 && <nav className="ld-pager" aria-label="Pages">
        <span className="ld-pager-count" role="status">Showing {Math.min((page - 1) * size + 1, listTotal)}–{Math.min(page * size, listTotal)} of {listTotal}</span>
        {pages > 1 && <div className="ld-pager-pages">
          <button type="button" className="ld-page" aria-label="Previous page" disabled={page <= 1} onClick={() => goTo(page - 1)}>‹</button>
          {pageList(page, pages).map((item, index) => item === "…" ? <span key={`gap${index}`} className="ld-page-gap" aria-hidden="true">…</span>
            : <button key={item} type="button" className="ld-page" aria-label={`Page ${item}`} aria-current={item === page ? "page" : undefined} onClick={() => goTo(item)}>{item}</button>)}
          <button type="button" className="ld-page" aria-label="Next page" disabled={page >= pages} onClick={() => goTo(page + 1)}>›</button></div>}
        <label className="ld-pager-size">Rows<select className="sm-input" aria-label="Leads per page" value={size} onChange={(event) => changeSize(Number(event.target.value))}>{PAGE_SIZES.map((value) => <option key={value} value={value}>{value}</option>)}</select></label></nav>}
      <p className="ld-foot">Filters include created date, lead source, acquisition channel, sales agent, channel partner, tags, Lost, Junk, test leads and Trash. Select several leads to change stage, assign or ask the AI Manager to act on them together.</p>
    </>}

    {dialog === "add" && <AddLead base={base} fields={settings.fields || []} onClose={() => setDialog(null)} onSaved={(lead) => { setDialog(null); refresh(); toast.success(`${leadName(lead.lead || lead)} added`); }} />}
    {dialog === "import" && <ImportCsv base={base} fields={settings.fields || []} onClose={() => setDialog(null)} onDone={refresh} />}
    {dialog?.followUp && <FollowUp base={base} lead={dialog.followUp} snapshot={snapshots[dialog.followUp.id]} autoSuggest={dialog.autoSuggest} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); refresh(); }} />}
  </div>;
}
