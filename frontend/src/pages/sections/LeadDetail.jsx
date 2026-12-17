import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";

import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { inputToUtc } from "../../lib/timezone";
import LeadSmsCompose from "../../components/LeadSmsCompose";
import LeadWhatsAppCompose from "../../components/LeadWhatsAppCompose";
import LeadTabs from "../../components/LeadTabs";
import { LeadLabels, factRows } from "../../components/LeadParts";
import { dayLabel, leadName, stageTone } from "./Leads";
import Modal from "../../components/Modal";
import "../../styles/salesmars.css";
import "./Leads.css";
import "./LeadDetail.css";
import { Bone, Tiles, Card } from "../../components/Skeleton";

const unwrap = (data) => data?.lead || data;
const stamp = (value) => (value ? `${dayLabel(value)} ${new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "");
export const isJunk = (lead) => lead?.qualification_call?.qualification_category === "junk";

export { historyRows, historyTitle } from "../../components/LeadTabs";

export default function LeadDetail() {
  const { wsId, leadId } = useParams();
  const { ws } = useOutletContext();
  const navigate = useNavigate();
  const base = `/workspaces/${wsId}/crm`;
  const [lead, setLead] = useState(null);
  const [settings, setSettings] = useState({ states: [], tag_library: undefined });
  const [snapshot, setSnapshot] = useState(null);
  const [insight, setInsight] = useState(null);
  const [approval, setApproval] = useState(null); // an AI action for this lead that waits for a yes
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [panel, setPanel] = useState(""); // "outcome" | "plan" | "reschedule" | "more"
  const [outcome, setOutcome] = useState("");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [sms, setSms] = useState(false);
  const [whatsapp, setWhatsapp] = useState(false);
  const [revision, setRevision] = useState(0); // bumps when a follow-up is saved here, so the tabs reload
  const [full, setFull] = useState(false); // phone: show everything below the summary

  const loadSnapshot = useCallback(() => api.get(`${base}/follow-ups/snapshots`, { params: { lead_ids: leadId } }).then(({ data }) => setSnapshot(data?.[leadId] || {})).catch(() => setSnapshot({})), [base, leadId]);
  useEffect(() => {
    let live = true; setLead(null); setError(""); setInsight(null); setApproval(null);
    cachedGet(`${base}/leads/${leadId}`, undefined, (data) => { if (live) setLead(unwrap(data)); }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    cachedGet(`${base}/settings`, undefined, (data) => { if (live) setSettings(data); }).catch(() => {});
    cachedGet(`/workspaces/${wsId}/sales/leads/${leadId}/insights`, undefined, (data) => { if (live) setInsight(data); }).catch(() => { if (live) setInsight({}); });
    api.get(`/workspaces/${wsId}/ai-ops/today`).then(({ data }) => { if (live) setApproval((Array.isArray(data?.actions) ? data.actions : []).find((item) => item.lead_id === leadId && item.status === "awaiting_approval") || null); }).catch(() => {});
    loadSnapshot();
    window.addEventListener("arevei:follow-up-changed", loadSnapshot);
    return () => { live = false; window.removeEventListener("arevei:follow-up-changed", loadSnapshot); };
  }, [base, wsId, leadId, loadSnapshot]);

  const act = async (key, request, message) => {
    setBusy(key);
    try { const result = await request(); if (message) toast.success(message); return result; }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); return null; }
    finally { setBusy(""); }
  };
  if (error) return <div className="sm ld lx"><p role="alert" className="sm-alert">{error}</p><p><Link to={`/app/w/${wsId}/leads`}>← Leads</Link></p></div>;
  if (!lead) return <div className="sm ld lx" role="status" aria-label="Loading lead"><div className="lx-wait" aria-hidden="true"><Bone w={110} h={12} /><Bone w="40%" h={28} r={6} /><Bone w="30%" h={13} /><Tiles count={4} height={92} /><Card height={260} lines={6} /></div></div>;

  const values = lead.field_values || {};
  const states = settings.states || [];
  const stage = states.find((state) => state.key === lead.status)?.label || lead.status || "New";
  const phone = String(values.phone || "").replace(/[^\d+]/g, "");
  const company = values.company || values.company_name;
  const trashed = Boolean(lead.deleted_at);
  const junk = isJunk(lead);
  const next = snapshot?.next_action;
  const merge = (updated) => setLead((current) => ({ ...current, ...unwrap(updated) }));
  const callWithAi = async () => {
    setPanel("");
    if (!window.confirm(`Start an AI call to ${leadName(lead)} now? Your voice agent phones ${values.phone} straight away.`)) return;
    const result = await act("call", () => api.post(`${base}/leads/${lead.id}/calls/outbound`, {}));
    if (!result) return;
    if (result.data?.status === "already_active") toast.message(result.data.reason || "An AI call to this lead is already in progress.");
    else toast.success(`AI call started${result.data?.agent_display_name ? ` with ${result.data.agent_display_name}` : ""}.`);
    if (result.data?.lead) merge(result.data.lead);
  };
  const addNote = async (body) => {
    const payload = typeof body === "string" ? { body } : body;
    const result = await act("note", () => api.post(`${base}/leads/${lead.id}/notes`, payload), payload.source === "manual_whatsapp" ? "WhatsApp message marked sent" : "Note added");
    if (!result) return null;
    setLead(unwrap(result.data)); return unwrap(result.data);
  };
  const recordOutcome = async (event) => {
    event.preventDefault();
    if (await act("outcome", () => api.patch(`${base}/reminders/${next.id}`, { status: "done", outcome: outcome.trim() }), "Outcome recorded")) { setPanel(""); setOutcome(""); setRevision((value) => value + 1); window.dispatchEvent(new Event("arevei:follow-up-changed")); }
  };
  const planNext = async (event) => {
    event.preventDefault();
    const request = next && panel === "reschedule" ? () => api.patch(`${base}/reminders/${next.id}`, { title: title.trim() || next.title, note: next.note || "", due_at: inputToUtc(when) })
      : () => api.post(`${base}/leads/${lead.id}/reminders`, { title: title.trim(), note: "", due_at: inputToUtc(when) });
    if (await act("plan", request, "Follow-up saved")) { setPanel(""); setTitle(""); setWhen(""); window.dispatchEvent(new Event("arevei:follow-up-changed")); }
  };
  const suggest = async () => { const result = await act("suggest", () => api.post(`${base}/leads/${lead.id}/follow-up/suggest`)); if (result) { setTitle(result.data.title || ""); setPanel("plan"); toast.message(result.data.reason || "Suggested by your AI Manager"); } };
  const approve = async () => { if (await act("approve", () => api.post(`/workspaces/${wsId}/ai-ops/actions/${approval.id}/approve`, {}), "Approved. Your AI crew will send it.")) setApproval(null); };
  const toggleTest = async () => { setPanel(""); const result = await act("test", () => api.patch(`${base}/leads/${lead.id}/test-lead`, { is_test_lead: !lead.is_test_lead }), lead.is_test_lead ? "No longer a test lead" : "Marked as a test lead"); if (result) merge(result.data); };
  const toggleJunk = async () => {
    setPanel("");
    if (!junk && !window.confirm(`Mark ${leadName(lead)} as junk? The lead moves to Lost and the AI stops calling and emailing it.`)) return;
    const result = await act("junk", () => api.patch(`${base}/leads/${lead.id}/junk`, { is_junk: !junk, reason: "" }), junk ? "No longer junk" : "Marked as junk");
    if (result) setLead(unwrap(result.data));
  };
  const toggleContact = async () => {
    setPanel("");
    const stop = lead.contact_preference !== "no_contact";
    const result = await act("contact", () => api.patch(`${base}/leads/${lead.id}/contact-preference`, { preference: stop ? "no_contact" : "normal", reason: "" }), stop ? "The AI will not call or email this lead." : "The AI may contact this lead again.");
    if (result) merge(result.data);
  };
  const trash = async () => { if (!window.confirm(`Move ${leadName(lead)} to Trash? You can restore it from the Trash filter.`)) return; if (await act("trash", () => api.delete(`${base}/leads/${lead.id}`), "Moved to Trash")) navigate(`/app/w/${wsId}/leads`); };
  const restore = async () => { setPanel(""); const result = await act("restore", () => api.post(`${base}/leads/${lead.id}/restore`, {}), "Lead restored"); if (result) merge({ deleted_at: null, delete_after: null, ...unwrap(result.data) }); };
  const copyLink = () => navigator.clipboard?.writeText(window.location.href).then(() => toast.success("Lead link copied")).catch(() => toast.error("Could not copy the link"));
  const currency = ws.currency || "INR";
  const facts = factRows(lead.qualification_call?.engine_result).filter((row) => row.value).slice(0, 3);
  const agent = lead.qualification_call?.agent_display_name || lead.qualification_call?.agent_name;
  const nextLine = approval ? approval.purpose_label || approval.reason || `AI ${approval.kind} is ready` : next?.title || snapshot?.suggested_action || "No follow-up planned";
  const approveButton = approval && !trashed && <button type="button" className="ld-btn" data-kind="primary" disabled={busy === "approve"} onClick={approve}>{busy === "approve" ? "Approving…" : "Approve and send"}</button>;

  return <div className="sm ld lx" data-full={full || undefined}>
    <header className="ld-head lx-desk"><div><h1>{leadName(lead)}</h1><p>{[company, stage, junk ? "Junk" : "", lead.is_test_lead ? "Test lead" : "", trashed ? "In Trash" : ""].filter(Boolean).join(" · ")}</p>
      <LeadLabels wsId={wsId} lead={lead} settings={settings} onSettings={setSettings} onLead={merge} disabled={trashed} /></div>
      <div className="ld-head-actions lx-actions"><Link className="ld-btn" data-size="lg" to={`/app/w/${wsId}/leads`}>← Leads</Link>
        {trashed && <button type="button" className="ld-btn" data-size="lg" data-kind="primary" disabled={busy === "restore"} onClick={restore}>{busy === "restore" ? "Restoring…" : "Restore"}</button>}
        {phone && <button type="button" className="ld-btn" data-size="lg" onClick={() => setWhatsapp(true)}>WhatsApp</button>}
        {phone && <button type="button" className="ld-btn" data-size="lg" onClick={() => setSms(true)}>SMS</button>}
        {values.email && <a className="ld-btn" data-size="lg" href={`mailto:${values.email}`}>Email</a>}
        <div className="lx-more"><button type="button" className="ld-btn" data-size="lg" aria-expanded={panel === "more"} onClick={() => setPanel(panel === "more" ? "" : "more")}>More ▾</button>
          {panel === "more" && <div className="lx-menu" role="menu">{phone && !trashed && !junk && <button type="button" role="menuitem" disabled={busy === "call"} onClick={callWithAi}>Call with AI</button>}
            {!trashed && <button type="button" role="menuitem" onClick={toggleJunk}>{junk ? "Not junk" : "Mark as junk"}</button>}
            <button type="button" role="menuitem" onClick={toggleTest}>{lead.is_test_lead ? "Not a test lead" : "Mark as test lead"}</button>
            {!trashed && <button type="button" role="menuitem" onClick={toggleContact}>{lead.contact_preference === "no_contact" ? "Allow AI contact" : "Stop all AI contact"}</button>}
            <button type="button" role="menuitem" onClick={() => { setPanel(""); copyLink(); }}>Copy lead link</button>{!trashed && <button type="button" role="menuitem" data-danger onClick={trash}>Move to Trash</button>}</div>}</div></div></header>

    {/* Phone summary (LeadDetailPhone board). Hidden on wide screens. */}
    <section className="lx-phone" aria-label="Lead summary">
      <p className="lx-phone-top"><b>Lead</b><Link to={`/app/w/${wsId}/leads`}>← Leads</Link></p>
      <h2>{leadName(lead)}</h2>
      <p className="lx-phone-sub">{company ? `${company} · ` : ""}<span className="ld-pill" data-tone={stageTone(lead.status)}>{stage}</span>{junk ? " · Junk" : ""}</p>
      <div className="lx-phone-actions">{phone ? <a className="ld-btn" href={`tel:${phone}`}>Call</a> : <span className="ld-btn" aria-disabled="true">Call</span>}
        {phone ? <button type="button" className="ld-btn" onClick={() => setWhatsapp(true)}>WhatsApp</button> : <span className="ld-btn" aria-disabled="true">WhatsApp</span>}
        {values.email ? <a className="ld-btn" href={`mailto:${values.email}`}>Email</a> : <span className="ld-btn" aria-disabled="true">Email</span>}</div>
      <div className="lx-phone-card" data-tone="warn"><p className="ld-eyebrow" data-tone="warn">NEXT STEP{approval || next ? " · NEEDS YOU" : ""}{!approval && next?.due_at ? ` · ${stamp(next.due_at).toUpperCase()}` : ""}</p><p><b>{nextLine}</b></p>
        {approveButton || (!trashed && <button type="button" className="ld-btn" data-kind="primary" onClick={() => { setFull(true); setPanel(next ? "outcome" : "plan"); setTitle(""); }}>{next ? "Record the outcome" : "Plan a follow-up"}</button>)}</div>
      {facts.length > 0 && <div className="lx-phone-card"><p className="ld-eyebrow">FROM {agent ? `${String(agent).toUpperCase()}’S` : "THE AI"} CALL</p><p>{facts.map((row, index) => <span key={row.label}>{index ? " · " : ""}<b>{row.label}</b> {row.value}</span>)}</p></div>}
      <div className="lx-phone-card" data-tone="hot"><p className="ld-eyebrow" data-tone="hot">AI INSIGHT</p><p>{!insight ? "Reviewing recorded activity…" : insight.next_action || "Nothing to add yet. Insights appear after the first call or reply."}</p></div>
      <button type="button" className="ld-btn lx-phone-toggle" aria-expanded={full} onClick={() => setFull(!full)}>{full ? "Hide full details" : "Show full details"}</button>
    </section>

    {trashed && <p className="ld-box ld-muted">This lead is in trash{lead.delete_after ? ` and can be restored until ${dayLabel(lead.delete_after)}` : ""}.</p>}
    <div className="lx-split lx-one">
      <div className="lx-col">
        <section className="ld-box" data-tone="warn"><div className="ld-two">
          <div><p className="ld-eyebrow">LAST RESPONSE{snapshot?.last_response_at ? ` · ${dayLabel(snapshot.last_response_at).toUpperCase()}` : ""}</p><p>{snapshot ? snapshot.last_response || "Nothing recorded yet." : "…"}</p></div>
          <div><p className="ld-eyebrow" data-tone="warn">NEXT ACTION{next?.due_at ? ` · ${stamp(next.due_at).toUpperCase()}` : ""}</p><p><b>{next?.title || snapshot?.suggested_action || "No follow-up planned"}</b></p>
            {approval && <p className="ld-muted">Waiting for your yes: {approval.purpose_label || approval.reason || `AI ${approval.kind}`}{approval.agent_name ? ` · ${approval.agent_name}` : ""}</p>}</div></div>
          {!trashed && <div className="ld-box-actions">{approveButton}
            {next && <button type="button" className="ld-btn" data-kind={approval ? undefined : "primary"} aria-haspopup="dialog" onClick={() => setPanel("outcome")}>Record the outcome</button>}
            <button type="button" className="ld-btn" data-kind={next || approval ? undefined : "primary"} aria-haspopup="dialog" onClick={() => { setPanel(next ? "reschedule" : "plan"); setTitle(next?.title || ""); }}>{next ? "Reschedule" : "Plan a follow-up"}</button>
            <button type="button" className="ld-btn" disabled={busy === "suggest"} onClick={suggest}>Suggest next action with AI</button></div>}
          {panel === "outcome" && next && <Modal as="form" title="Record the outcome" subtitle={next.title} onClose={() => setPanel("")} locked={busy === "outcome"} onSubmit={recordOutcome}
            footer={<><button type="button" className="ld-btn" onClick={() => setPanel("")}>Cancel</button><button type="submit" className="ld-btn" data-kind="primary" disabled={busy === "outcome"}>Save outcome</button></>}><label className="sm-field">What happened?<input className="sm-input" value={outcome} onChange={(event) => setOutcome(event.target.value)} maxLength={1000} placeholder="Spoke to her; wants the proposal by Wednesday" /></label></Modal>}
          {(panel === "plan" || panel === "reschedule") && <Modal as="form" title={panel === "reschedule" ? "Reschedule the follow-up" : "Plan a follow-up"} onClose={() => setPanel("")} locked={busy === "plan"} onSubmit={planNext}
            footer={<><button type="button" className="ld-btn" onClick={() => setPanel("")}>Cancel</button><button type="submit" className="ld-btn" data-kind="primary" disabled={busy === "plan"}>Save follow-up</button></>}><label className="sm-field">What to do<input className="sm-input" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required /></label>
            <label className="sm-field">When<input className="sm-input" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} required /></label></Modal>}
          <p className="lx-note">AI suggestions are drafts. Nothing is sent until you save or approve it.</p></section>
        <LeadTabs wsId={wsId} base={base} lead={lead} settings={settings} currency={currency} revision={revision} onLead={merge} onSettings={setSettings} onCopyLink={copyLink} />
      </div>
    </div>
    <LeadWhatsAppCompose open={whatsapp} onOpenChange={setWhatsapp} phone={values.phone} leadName={leadName(lead)} onMarkSent={addNote} />
    <LeadSmsCompose open={sms} onOpenChange={setSms} wsId={wsId} lead={lead} />
  </div>;
}
