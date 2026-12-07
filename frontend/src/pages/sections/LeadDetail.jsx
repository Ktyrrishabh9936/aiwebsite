import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { inputToUtc } from "../../lib/timezone";
import LeadQualificationPanel from "../../components/LeadQualificationPanel";
import LeadLabels from "../../components/LeadLabels";
import ShareLead from "../../components/ShareLead";
import OpportunitySelector from "../../components/OpportunitySelector";
import LeadSmsCompose from "../../components/LeadSmsCompose";
import LeadWhatsAppCompose from "../../components/LeadWhatsAppCompose";
import LeadPayments from "../../components/LeadPayments";
import LeadContactSetting from "../../components/LeadContactSetting";
import LeadAttribution from "../../components/LeadAttribution";
import { SalesAssignment } from "../../components/SalesTeam";
import { dayLabel, leadName, stageTone } from "./Leads";
import "../../styles/salesmars.css";
import "./Leads.css";
import "./LeadDetail.css";

const unwrap = (data) => data?.lead || data;
const stamp = (value) => (value ? `${dayLabel(value)} ${new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "");
const SOURCE_LABELS = { ai_manager: "AI Manager", qualification_engine: "AI call · qualification", manual: "Note", manual_whatsapp: "WhatsApp", sms: "SMS", email: "Email", crm_reminder: "Follow-up" };
const INPUT_TYPES = { email: "email", phone: "tel", number: "number", currency: "number", date: "date", datetime: "datetime-local", url: "url" };

/** One editable lead field, drawn from the workspace's field definition. */
function FieldInput({ field, value, onChange }) {
  const set = (event) => onChange(event.target.value);
  const control = field.type === "long_text" || field.type === "json" ? <textarea className="sm-input lx-note-input" rows={3} value={value} onChange={set} />
    : field.type === "boolean" ? <select className="sm-input" value={value === true || value === "true" ? "true" : "false"} onChange={(event) => onChange(event.target.value === "true")}><option value="false">No</option><option value="true">Yes</option></select>
    : field.type === "select" ? <select className="sm-input" value={value} onChange={set}><option value="">Select</option>{(field.options || []).map((option) => <option key={option}>{option}</option>)}</select>
    : <input className="sm-input" type={INPUT_TYPES[field.type] || "text"} value={value} onChange={set} required={field.required} />;
  return <label className="sm-field">{field.label}{control}</label>;
}

/** What a history row is called, from the note that recorded it. */
export function historyTitle(note) {
  if (note.kind === "qualification_engine" || note.call_key) return "AI call";
  return SOURCE_LABELS[note.source] || (note.author ? `Note · ${note.author}` : "Note");
}

export default function LeadDetail() {
  const { wsId, leadId } = useParams();
  const { ws } = useOutletContext();
  const navigate = useNavigate();
  const base = `/workspaces/${wsId}/crm`;
  const [lead, setLead] = useState(null);
  const [settings, setSettings] = useState({ states: [], tag_library: undefined });
  const [snapshot, setSnapshot] = useState(null);
  const [insight, setInsight] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [panel, setPanel] = useState(""); // "outcome" | "plan" | "more"
  const [outcome, setOutcome] = useState("");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [sms, setSms] = useState(false);
  const [whatsapp, setWhatsapp] = useState(false);
  const [draft, setDraft] = useState(null); // lead details being edited
  const [owner, setOwner] = useState(false);

  const loadSnapshot = useCallback(() => api.get(`${base}/follow-ups/snapshots`, { params: { lead_ids: leadId } }).then(({ data }) => setSnapshot(data[leadId] || {})).catch(() => setSnapshot({})), [base, leadId]);
  useEffect(() => {
    let live = true; setLead(null); setError(""); setInsight(null);
    api.get(`${base}/leads/${leadId}`).then(({ data }) => { if (live) setLead(unwrap(data)); }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    api.get(`${base}/settings`).then(({ data }) => { if (live) setSettings(data); }).catch(() => {});
    api.get(`/workspaces/${wsId}/sales/leads/${leadId}/insights`).then(({ data }) => { if (live) setInsight(data); }).catch(() => { if (live) setInsight({}); });
    loadSnapshot();
    return () => { live = false; };
  }, [base, wsId, leadId, loadSnapshot]);

  const act = async (key, request, message) => {
    setBusy(key);
    try { const result = await request(); if (message) toast.success(message); return result; }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); return null; }
    finally { setBusy(""); }
  };
  if (error) return <div className="sm ld lx"><p role="alert" className="sm-alert">{error}</p><p><Link to={`/app/w/${wsId}/leads`}>← Leads</Link></p></div>;
  if (!lead) return <div className="sm ld lx lx-center"><Loader2 size={20} className="sm-spin" /></div>;

  const values = lead.field_values || {};
  const states = settings.states || [];
  const stage = states.find((state) => state.key === lead.status)?.label || lead.status || "New";
  const phone = String(values.phone || "").replace(/[^\d+]/g, "");
  const trashed = Boolean(lead.deleted_at);
  const next = snapshot?.next_action;
  const merge = (updated) => setLead((current) => ({ ...current, ...unwrap(updated) }));
  const fields = (settings.fields || []).filter((field) => field.active !== false && field.editable !== false && field.type !== "multi_select");
  const saveDetails = async (event) => {
    event.preventDefault();
    const result = await act("details", () => api.patch(`${base}/leads/${lead.id}`, { field_values: draft }), "Details saved");
    if (result) { setLead(unwrap(result.data)); setDraft(null); }
  };
  const removeNote = async (item) => {
    if (!window.confirm("Remove this note?")) return;
    const result = await act("note", () => api.delete(`${base}/leads/${lead.id}/notes/${item.id}`), "Note removed");
    if (result) setLead(unwrap(result.data));
  };
  const callWithAi = async () => {
    setPanel("");
    if (!window.confirm(`Start an AI call to ${leadName(lead)} now? Your voice agent phones ${values.phone} straight away.`)) return;
    const result = await act("call", () => api.post(`${base}/leads/${lead.id}/calls/outbound`, {}));
    if (!result) return;
    if (result.data?.status === "already_active") toast.message(result.data.reason || "An AI call to this lead is already in progress.");
    else toast.success(`AI call started${result.data?.agent_display_name ? ` with ${result.data.agent_display_name}` : ""}.`);
    if (result.data?.lead) merge(result.data.lead);
  };
  const setStage = async (status) => { const result = await act("stage", () => api.patch(`${base}/leads/${lead.id}`, { status }), "Stage updated"); if (result) setLead(unwrap(result.data)); };
  const addNote = async (body) => {
    const payload = typeof body === "string" ? { body } : body;
    const result = await act("note", () => api.post(`${base}/leads/${lead.id}/notes`, payload), payload.source === "manual_whatsapp" ? "WhatsApp message marked sent" : "Note added");
    if (!result) return null;
    setLead(unwrap(result.data)); return unwrap(result.data);
  };
  const recordOutcome = async (event) => {
    event.preventDefault();
    if (await act("outcome", () => api.patch(`${base}/reminders/${next.id}`, { status: "done", outcome: outcome.trim() }), "Outcome recorded")) { setPanel(""); setOutcome(""); loadSnapshot(); window.dispatchEvent(new Event("arevei:follow-up-changed")); }
  };
  const planNext = async (event) => {
    event.preventDefault();
    const request = next && panel === "reschedule" ? () => api.patch(`${base}/reminders/${next.id}`, { title: title.trim() || next.title, note: next.note || "", due_at: inputToUtc(when) })
      : () => api.post(`${base}/leads/${lead.id}/reminders`, { title: title.trim(), note: "", due_at: inputToUtc(when) });
    if (await act("plan", request, "Follow-up saved")) { setPanel(""); setTitle(""); setWhen(""); loadSnapshot(); window.dispatchEvent(new Event("arevei:follow-up-changed")); }
  };
  const suggest = async () => { const result = await act("suggest", () => api.post(`${base}/leads/${lead.id}/follow-up/suggest`)); if (result) { setTitle(result.data.title || ""); setPanel("plan"); toast.message(result.data.reason || "Suggested by your AI Manager"); } };
  const toggleTest = async () => { const result = await act("test", () => api.patch(`${base}/leads/${lead.id}/test-lead`, { is_test_lead: !lead.is_test_lead }), lead.is_test_lead ? "No longer a test lead" : "Marked as a test lead"); if (result) setLead({ ...lead, ...unwrap(result.data) }); setPanel(""); };
  const trash = async () => { if (!window.confirm(`Move ${leadName(lead)} to Trash? You can restore it from the Trash filter.`)) return; if (await act("trash", () => api.delete(`${base}/leads/${lead.id}`), "Moved to Trash")) navigate(`/app/w/${wsId}/leads`); };
  const copyLink = () => navigator.clipboard?.writeText(window.location.href).then(() => toast.success("Lead link copied")).catch(() => toast.error("Could not copy the link"));
  const history = [...(lead.lead_notes || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 12);
  const notes = (lead.lead_notes || []).filter((item) => !item.call_key && (!item.source || item.source === "manual")).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 5);
  const currency = ws.currency || "INR";
  const details = [["Phone", values.phone], ["Email", values.email], ["Company", values.company || values.company_name], ["Campaign", values.campaign || values.campaign_name], ["Source", values.source || lead.source],
    ["Address", values.address], ["Created", stamp(lead.created_at)]].filter(([, value]) => value);

  return <div className="sm ld lx">
    <header className="ld-head"><div><h1>{leadName(lead)}</h1><p>{[values.company || values.company_name, stage, lead.is_test_lead ? "Test lead" : "", trashed ? "In Trash" : ""].filter(Boolean).join(" · ")}</p></div>
      <div className="ld-head-actions lx-actions"><Link className="ld-btn" data-size="lg" to={`/app/w/${wsId}/leads`}>← Leads</Link>
        {phone && <a className="ld-btn" data-size="lg" href={`tel:${phone}`}>Call</a>}
        {phone && <button type="button" className="ld-btn" data-size="lg" onClick={() => setWhatsapp(true)}>WhatsApp</button>}
        {phone && <button type="button" className="ld-btn" data-size="lg" onClick={() => setSms(true)}>SMS</button>}
        {values.email && <a className="ld-btn" data-size="lg" href={`mailto:${values.email}`}>Email</a>}
        <div className="lx-more"><button type="button" className="ld-btn" data-size="lg" aria-expanded={panel === "more"} onClick={() => setPanel(panel === "more" ? "" : "more")}>More ▾</button>
          {panel === "more" && <div className="lx-menu" role="menu">{phone && !trashed && <button type="button" role="menuitem" disabled={busy === "call"} onClick={callWithAi}>Call with AI</button>}<button type="button" role="menuitem" onClick={toggleTest}>{lead.is_test_lead ? "Not a test lead" : "Mark as test lead"}</button>
            <button type="button" role="menuitem" onClick={copyLink}>Copy lead link</button>{!trashed && <button type="button" role="menuitem" data-danger onClick={trash}>Move to Trash</button>}</div>}</div></div></header>

    <div className="lx-split">
      <div className="lx-col">
        <section className="ld-box" data-tone="warn"><div className="ld-two">
          <div><p className="ld-eyebrow">LAST RESPONSE{snapshot?.last_response_at ? ` · ${dayLabel(snapshot.last_response_at).toUpperCase()}` : ""}</p><p>{snapshot ? snapshot.last_response || "Nothing recorded yet." : "…"}</p></div>
          <div><p className="ld-eyebrow" data-tone="warn">NEXT ACTION{next?.due_at ? ` · ${stamp(next.due_at).toUpperCase()}` : ""}</p><p><b>{next?.title || snapshot?.suggested_action || "No follow-up planned"}</b></p></div></div>
          {!trashed && <div className="ld-box-actions">
            {next && <button type="button" className="ld-btn" data-kind="primary" onClick={() => setPanel(panel === "outcome" ? "" : "outcome")}>Record the outcome</button>}
            <button type="button" className="ld-btn" data-kind={next ? undefined : "primary"} onClick={() => { setPanel(panel === "reschedule" || panel === "plan" ? "" : next ? "reschedule" : "plan"); setTitle(next?.title || ""); }}>{next ? "Reschedule" : "Plan a follow-up"}</button>
            <button type="button" className="ld-btn" disabled={busy === "suggest"} onClick={suggest}>Suggest next action with AI</button></div>}
          {panel === "outcome" && next && <form className="lx-inline" onSubmit={recordOutcome}><label className="sm-field">What happened?<input className="sm-input" autoFocus value={outcome} onChange={(event) => setOutcome(event.target.value)} maxLength={1000} placeholder="Spoke to her; wants the proposal by Wednesday" /></label><button type="submit" className="ld-btn" data-kind="primary" disabled={busy === "outcome"}>Save outcome</button></form>}
          {(panel === "plan" || panel === "reschedule") && <form className="lx-inline" onSubmit={planNext}><label className="sm-field">What to do<input className="sm-input" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required /></label>
            <label className="sm-field">When<input className="sm-input" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} required /></label><button type="submit" className="ld-btn" data-kind="primary" disabled={busy === "plan"}>Save follow-up</button></form>}
          <p className="lx-note">AI suggestions are drafts. Nothing is sent until you save or approve it.</p></section>

        <section className="lx-card"><div className="lx-card-head"><h2>Qualification</h2><Link to={`/app/w/${wsId}/qualification`}>Configure profiles</Link></div>
          {lead.qualification_score != null && <p className="ld-score"><b>{lead.qualification_score}</b><span> / 100 · {String(lead.qualification_status || "").replace(/_/g, " ") || "scored"}</span></p>}
          <div className="lx-legacy"><LeadQualificationPanel key={lead.id} lead={lead} /></div></section>

        <section className="ld-box" data-tone="hot"><div className="lx-card-head"><h2>AI Manager insights</h2><Link to={`/app/w/${wsId}/customers`}>Customer lifecycle</Link></div>
          <p>{!insight ? "Reviewing recorded activity…" : insight.next_action || "Nothing to add yet. Insights appear after the first call or reply."}</p>
          {(insight?.signals || []).slice(0, 3).map((signal) => <p key={signal.code || signal.reason} className="ld-muted">{signal.reason}</p>)}</section>

        <section className="lx-card"><div className="lx-card-head"><h2>History</h2></div>
          {history.length === 0 ? <p className="ld-muted">Calls, messages, notes and stage changes appear here.</p> : <ol className="lx-history">{history.map((item, index) => <li key={item.id || index}><span data-tone={item.call_key ? "hot" : item.source === "ai_manager" ? "amber" : undefined} />
            <div><p>{historyTitle(item)}<span>{stamp(item.created_at)}</span></p><p>{String(item.summary || item.body || "").slice(0, 260)}</p></div></li>)}</ol>}</section>
      </div>

      <div className="lx-col">
        <section className="lx-card"><div className="lx-fields">
          <label className="sm-field">Stage<select className="sm-input" value={lead.status || "new"} disabled={trashed || busy === "stage"} onChange={(event) => setStage(event.target.value)}>{states.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select></label></div>
          {!trashed && <div className="lx-legacy"><OpportunitySelector wsId={wsId} lead={lead} onUpdated={(updated) => setLead({ ...lead, ...unwrap(updated) })} /></div>}
          {draft ? <form className="lx-edit" onSubmit={saveDetails}>{fields.map((field) => <FieldInput key={field.key} field={field} value={draft[field.key] ?? ""} onChange={(value) => setDraft({ ...draft, [field.key]: value })} />)}
            <div className="ld-box-actions"><button type="submit" className="ld-btn" data-kind="primary" disabled={busy === "details"}>{busy === "details" ? "Saving…" : "Save details"}</button><button type="button" className="ld-btn" onClick={() => setDraft(null)}>Cancel</button></div></form>
            : <><dl className="lx-details">{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              {!trashed && fields.length > 0 && <button type="button" className="sm-link lx-edit-link" onClick={() => setDraft(Object.fromEntries(fields.map((field) => [field.key, values[field.key] ?? (field.type === "boolean" ? false : "")])))}>Edit details</button>}</>}
          <div className="lx-legacy"><LeadAttribution lead={lead} /></div>
          <div className="lx-legacy"><LeadLabels wsId={wsId} lead={lead} library={settings.tag_library} onLibraryUpdated={(library) => setSettings({ ...settings, tag_library: library })} onUpdated={(updated) => setLead({ ...lead, tags: updated.tags })} disabled={trashed} /></div>
          <span className="ld-pill" data-tone={stageTone(lead.status)}>{stage}</span></section>

        <section className="lx-card"><div className="lx-card-head"><h2>Sales ownership</h2></div>
          <dl className="lx-details"><div><dt>Sales agent</dt><dd>{lead.sales_assignment?.sales_agent_name || values.assigned_salesperson || "Not assigned"}</dd></div>
            <div><dt>Channel partner</dt><dd>{lead.sales_assignment?.channel_partner_name || "None"}</dd></div></dl>
          {!trashed && <div className="lx-legacy"><ShareLead wsId={wsId} lead={lead} onUpdated={(updated) => setLead({ ...lead, ...unwrap(updated) })} /></div>}
          <div className="ld-box-actions"><button type="button" className="ld-btn" onClick={copyLink}>Copy lead link</button>{!trashed && <button type="button" className="ld-btn" aria-expanded={owner} onClick={() => setOwner(!owner)}>Change owner</button>}</div>
          {owner && !trashed && <div className="lx-legacy"><SalesAssignment wsId={wsId} lead={lead} onUpdated={merge} /></div>}
          {!trashed && <details className="lx-fold"><summary>AI contact rules</summary><div className="lx-legacy"><LeadContactSetting wsId={wsId} lead={lead} onUpdated={merge} disabled={Boolean(busy)} /></div></details>}</section>

        <section className="lx-card"><div className="lx-card-head"><h2>Payments</h2></div>
          <LeadPayments base={base} lead={lead} currency={currency} disabled={trashed} onUpdated={merge} /></section>

        <section className="lx-card"><div className="lx-card-head"><h2>Notes</h2></div>
          <form onSubmit={async (event) => { event.preventDefault(); if (note.trim() && await addNote(note.trim())) setNote(""); }}>
            <label><span className="ld-hidden">Add a note</span><textarea className="sm-input lx-note-input" rows={3} placeholder="Add a note…" value={note} onChange={(event) => setNote(event.target.value)} disabled={trashed} /></label>
            {note.trim() && <button type="submit" className="ld-btn" data-kind="primary" disabled={busy === "note"}>Save note</button>}</form>
          {notes.map((item, index) => <p key={item.id || index} className="lx-note-row"><b>{item.author || "You"} · {dayLabel(item.created_at)}</b> <span>— {item.body}</span>{item.id && !trashed && <button type="button" className="sm-link lx-note-remove" aria-label="Remove note" disabled={busy === "note"} onClick={() => removeNote(item)}>Remove</button>}</p>)}</section>
      </div>
    </div>
    <LeadWhatsAppCompose open={whatsapp} onOpenChange={setWhatsapp} phone={values.phone} leadName={leadName(lead)} onMarkSent={addNote} />
    <LeadSmsCompose open={sms} onOpenChange={setSms} wsId={wsId} lead={lead} />
  </div>;
}
