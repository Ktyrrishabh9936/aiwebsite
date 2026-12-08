import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext";
import api, { formatError } from "../lib/api";
import { formatMoneyMinor } from "../lib/currency";
import { inputToUtc, zonedInput } from "../lib/timezone";
import { SalesMarsLogo } from "../components/AuthLayout";
import { AgentWorkspace } from "../components/AgentWorkspace";
import LeadPayments from "../components/LeadPayments";
import LeadSmsCompose from "../components/LeadSmsCompose";
import ReferralLeadDialog from "../components/ReferralLeadDialog";
import { dayLabel, leadName, stageTone } from "./sections/Leads";
import "../styles/salesmars.css";
import "./WorkspaceLayout.css";
import "./sections/Leads.css";
import "./sections/LeadDetail.css";
import "./SalesPortal.css";

const ROLE_LABELS = { sales_agent: "Sales agent", channel_partner: "Channel partner" };
const ROLE_ACCESS = { sales_agent: "leads assigned to you", channel_partner: "leads assigned to you or introduced by you" };
const PAGE = 20;
const icon = (path) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
const ICONS = { leads: icon(<><circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3-6 7-6s7 2 7 6M17 11h5" /></>), followups: icon(<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>),
  ai: icon(<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />) };
// A member whose access was withdrawn gets 401/403 on every member endpoint; a missing lead (404) is not that.
const denied = (error) => Boolean(error?.response) && [undefined, 401, 403].includes(error.response.status);
const stageLabel = (states, key) => states.find((state) => state.key === key)?.label || String(key || "new").replace(/_/g, " ");
const Pill = ({ states, stage }) => <span className="ld-pill" data-tone={stageTone(stage)}>{stageLabel(states, stage)}</span>;
const nextStep = (snapshot) => snapshot?.next_action ? `${snapshot.next_action.title}${snapshot.next_action.due_at ? ` · ${dayLabel(snapshot.next_action.due_at, true)}` : ""}` : snapshot?.closed ? "Closed" : snapshot?.suggested_action || "No next step yet";

// What a sales agent or channel partner sees: the SalesMars shell limited to Leads and Follow-ups, on the leads the owner
// shared with them. Every request goes to the member endpoints under /sales-portal; nothing here calls an owner endpoint.
export default function SalesPortal({ workspace, workspaces = [] }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  const base = `/workspaces/${workspace.id}/sales-portal`;
  const home = `/app/w/${workspace.id}`;
  const [, , , , section = "", sub = ""] = (location.pathname || "").split("/");
  const leadId = (section === "leads" && sub) || new URLSearchParams(location.search || "").get("lead") || "";
  const view = leadId ? "lead" : section === "follow-ups" ? "followups" : "leads";
  const [agentMode, setAgentMode] = useState(false);
  const [agentVisited, setAgentVisited] = useState(false);
  const [menu, setMenu] = useState(false);
  const [settings, setSettings] = useState({ states: [], fields: [] });
  const [performance, setPerformance] = useState(null);
  const [revoked, setRevoked] = useState("");
  const organization = workspace.organization || workspace.name;
  const sharedBy = workspace.shared_by || {};
  const role = ROLE_LABELS[workspace.access_role] || "Team member";
  const me = workspace.member_name || user?.name || "Team member";
  const onDenied = useCallback((error) => { if (denied(error)) setRevoked(formatError(error.response?.data?.detail) || "This workspace is no longer shared with you."); }, []);

  useEffect(() => { api.get(`${base}/settings`).then(({ data }) => setSettings({ states: data.states || [], fields: data.fields || [] })).catch(onDenied); }, [base, onDenied]);
  const loadPerformance = useCallback(() => { api.get(`${base}/performance`).then(({ data }) => setPerformance(data)).catch(() => setPerformance(null)); }, [base]);
  useEffect(() => {
    loadPerformance();
    window.addEventListener("focus", loadPerformance);
    window.addEventListener("arevei:manager-changed", loadPerformance);
    return () => { window.removeEventListener("focus", loadPerformance); window.removeEventListener("arevei:manager-changed", loadPerformance); };
  }, [loadPerformance]);

  const signOut = () => { logout(); navigate("/login"); };
  const initial = (user?.name || user?.email || me).trim().charAt(0).toUpperCase();
  const mode = <div role="group" aria-label="Mode" className={agentMode ? "sh-mode sh-mode-ai" : "sh-mode"}>
    <button type="button" aria-pressed={!agentMode} onClick={() => setAgentMode(false)}>Human mode</button>
    <button type="button" aria-pressed={agentMode} onClick={() => { setAgentVisited(true); setAgentMode(true); }}>AI mode</button>
  </div>;
  const account = <div className="sh-pop">
    <button type="button" className="sh-avatar" aria-label="Account menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{initial}</button>
    {menu && <div className="sh-panel sh-account" role="dialog" aria-label="Account">
      <div className="sh-who"><b>{user?.name || me}</b><span>{user?.email}</span><span>{role} in {organization}</span></div>
      <div className="sh-links"><Link to="/app?choose=1">Workspaces{workspaces.length > 1 ? ` · ${workspaces.length}` : ""}</Link></div>
      <div className="sh-links sh-links-end"><button type="button" onClick={signOut}>Log out</button></div>
    </div>}
  </div>;
  const nav = [["leads", "Leads", `${home}/leads`, view !== "followups"], ["followups", "Follow-ups", `${home}/follow-ups`, view === "followups"]];
  const links = nav.map(([key, label, to, current]) => <Link key={key} to={to} aria-current={current ? "page" : undefined}>{ICONS[key]}<span>{label}</span></Link>);

  return <div className="app-shell sh" data-own-header data-ai={agentMode || undefined}>
    <aside aria-label="Sidebar" className="sm sh-side">
      <div className="sh-logo"><SalesMarsLogo to={home} /></div>
      <Link className="sh-ws tp-ws" to="/app?choose=1" aria-label="Switch workspace"><span className="sh-ws-mark">{(workspace.name || "W").trim().charAt(0).toUpperCase()}</span>
        <span className="sh-ws-text"><span>Shared by {sharedBy.name || "the workspace owner"}</span><span className="sh-ws-name">{workspace.name}</span></span></Link>
      <nav aria-label="Main" className="sh-nav">{links}</nav>
    </aside>
    <div className="sh-body">
      {agentMode && <header className="sm sh-aitop"><div className="sh-aitop-brand"><SalesMarsLogo to={home} /><span>{workspace.name}</span></div>{mode}<div className="sh-aitop-end">{account}</div></header>}
      <header className="sm sh-top">
        <div className="sh-top-phone"><Link className="tp-phone-ws" to="/app?choose=1" aria-label="Switch workspace">{workspace.name}</Link></div>
        <nav aria-label="Breadcrumb" className="sh-top-title sh-trail">{view === "lead" ? <><Link to={`${home}/leads`}>Leads</Link><span aria-hidden="true">›</span><span aria-current="page">Lead</span></> : <span aria-current="page">{view === "followups" ? "Follow-ups" : "Leads"}</span>}</nav>
        <div className="sh-top-actions">{mode}{account}</div>
      </header>
      <p role="note" aria-label="Shared workspace details" className="sm tp-shared">
        <span>Shared workspace</span><span>Shared by <b>{sharedBy.name || "the workspace owner"}</b>{sharedBy.email && ` (${sharedBy.email})`}</span><span>Organization: <b>{organization}</b></span>
        <span>You: <b>{me}</b> · {role}</span><span>You control the {ROLE_ACCESS[workspace.access_role] || "leads shared with you"}</span></p>

      <main id="workspace-content" tabIndex={-1} hidden={agentMode} className={agentMode ? "hidden" : "sh-main"}>
        {revoked ? <div className="sm tp"><section className="lx-card" role="alert"><h1 className="tp-h1">Workspace access revoked</h1><p className="ld-muted">{revoked}</p><p><Link to="/app?choose=1">Choose another workspace</Link></p></section></div>
          : view === "lead" ? <MemberLead key={leadId} base={base} home={home} wsId={workspace.id} leadId={leadId} settings={settings} currency={performance?.currency || workspace.currency || "INR"} onDenied={onDenied} onChanged={loadPerformance} />
            : <MemberLeads key={view} base={base} home={home} followUps={view === "followups"} states={settings.states} performance={performance} currency={performance?.currency || workspace.currency || "INR"} owner={sharedBy.name} onDenied={onDenied} />}
      </main>
      {agentVisited && <div hidden={!agentMode} className={agentMode ? "sh-main" : "hidden"}><AgentWorkspace key={workspace.id} ws={workspace} active={agentMode} /></div>}
      <nav aria-label="Main" className="sm sh-tabs">{links}<button type="button" onClick={() => { setAgentVisited(true); setAgentMode(true); }}>{ICONS.ai}<span>AI mode</span></button></nav>
    </div>
  </div>;
}

// The shared-leads list, and the same leads ordered by their next step for Follow-ups.
function MemberLeads({ base, home, followUps, states, performance, currency, owner, onDenied }) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const request = useRef(0);
  useEffect(() => { const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300); return () => clearTimeout(timer); }, [search]);
  const load = useCallback(() => {
    const id = ++request.current;
    const params = new URLSearchParams({ page: String(followUps ? 1 : page), limit: String(followUps ? 100 : PAGE) });
    if (query) params.set("search", query);
    if (status) params.set("status", status);
    api.get(`${base}/leads?${params.toString()}`).then(({ data: next }) => { if (id === request.current) { setData(next); setError(""); } })
      .catch((e) => { if (id !== request.current) return; onDenied(e); setError(formatError(e.response?.data?.detail || e.message)); });
  }, [base, followUps, page, query, status, onDenied]);
  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    window.addEventListener("arevei:manager-changed", load);
    return () => { window.removeEventListener("focus", load); window.removeEventListener("arevei:manager-changed", load); };
  }, [load]);

  const items = data?.items || [];
  const total = data?.total || 0;
  const due = (lead) => lead.follow_up?.next_action?.due_at || "";
  const rows = followUps ? items.filter((lead) => !lead.follow_up?.closed).sort((a, b) => (due(a) || "9") < (due(b) || "9") ? -1 : 1) : items;
  const overdue = (lead) => due(lead) && new Date(due(lead)) < new Date();
  const item = performance?.item;
  const tiles = item ? [["ASSIGNED LEADS", item.assigned_leads], ["BOOKED SALES", item.sales], ["BOOKED SALES VALUE", formatMoneyMinor(item.sales_minor, currency)], ["LEADS INTRODUCED", item.introduced_leads]] : [];

  return <div className="sm tp">
    <header className="tp-head"><div><h1 className="tp-h1">{followUps ? "Follow-ups" : "Leads"}</h1>
      <p>{followUps ? "The next step on each lead shared with you, soonest first." : `You see the ${data ? `${total} ` : ""}lead${total === 1 ? "" : "s"} ${owner || "the owner"} shared with you. Settings and billing stay with the owner.`}</p></div>
      {!followUps && <button type="button" className="ld-btn" data-kind="primary" data-size="lg" onClick={() => setAdding(true)}>+ Add referral lead</button>}</header>
    {!followUps && tiles.length > 0 && <section aria-label="Your performance" className="tp-tiles">{tiles.map(([label, value]) => <div key={label}><p>{label}</p><p>{value}</p></div>)}</section>}
    <div className="tp-bar"><label className="tp-search"><span className="ld-hidden">Search leads</span><input className="sm-input" type="search" placeholder="Search name or phone" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label><span className="ld-hidden">Stage</span><select className="sm-input" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All stages</option>{states.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select></label></div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <section aria-label={followUps ? "Follow-ups" : "Leads"} className="tp-list">
      {!data && !error ? <p className="tp-none"><Loader2 size={18} className="sm-spin" /></p> : rows.length === 0 ? <p className="tp-none">{followUps ? "Nothing is waiting on you. New follow-ups appear here." : query || status ? "No lead matches this search." : "No lead has been shared with you yet."}</p>
        : <table><thead><tr><th scope="col">Lead</th><th scope="col">Stage</th><th scope="col">Next step</th><th scope="col">Last contact</th></tr></thead>
          <tbody>{rows.map((lead) => <tr key={lead.id}>
            <td data-label="Lead"><Link className="tp-name" to={`${home}/leads/${lead.id}`} aria-label={`Open details for ${leadName(lead)}`}>{leadName(lead)}</Link><span>{lead.phone || lead.field_values?.phone || "No phone"}</span></td>
            <td data-label="Stage"><Pill states={states} stage={lead.status} /></td>
            <td data-label="Next step" data-tone={overdue(lead) ? "warn" : undefined}>{nextStep(lead.follow_up)}{overdue(lead) ? " · overdue" : ""}</td>
            <td data-label="Last contact">{lead.follow_up?.last_response_at ? dayLabel(lead.follow_up.last_response_at) : "Not yet"}{lead.follow_up?.last_response && <span>{lead.follow_up.last_response}</span>}</td>
          </tr>)}</tbody></table>}
    </section>
    {!followUps && total > PAGE && <div className="ld-pager"><button type="button" className="ld-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {Math.ceil(total / PAGE)}</span>
      <button type="button" className="ld-btn" disabled={page * PAGE >= total} onClick={() => setPage(page + 1)}>Next</button></div>}
    {!followUps && <section className="lx-card"><h2 className="tp-h2">What you can do here</h2><div className="tp-can">
      <div><b>Open a shared lead</b><p>See its calls, notes and next step. Add your own notes and follow-ups.</p></div>
      <div><b>Move a lead to the next stage</b><p>The owner’s CRM updates straight away, payments and receipts included.</p></div>
      <div><b>Add a referral lead</b><p>It goes to the owner’s workspace with your name on it. No AI call is placed automatically.</p></div></div></section>}
    {adding && <ReferralLeadDialog apiBase={base} onClose={() => setAdding(false)} onCreated={() => { setAdding(false); setPage(1); load(); }} />}
  </div>;
}

// One shared lead: contact, stage, next step, notes, AI call results, details and payments.
function MemberLead({ base, home, wsId, leadId, settings, currency, onDenied, onChanged }) {
  const [lead, setLead] = useState(null);
  const [reminders, setReminders] = useState([]);
  const [calls, setCalls] = useState([]);
  const [insight, setInsight] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState(() => zonedInput(new Date(Date.now() + 86400000)));
  const [outcome, setOutcome] = useState("");
  const [draft, setDraft] = useState(null);
  const [sms, setSms] = useState(false);
  const url = `${base}/leads/${leadId}`;
  const take = useCallback((data) => { if (data?.lead) { setLead(data.lead); setReminders(data.reminders || []); } else if (data?.id) setLead(data); }, []);
  const reload = useCallback(() => api.get(url).then(({ data }) => take(data)).catch((e) => { onDenied(e); setError(formatError(e.response?.data?.detail) || "This lead is no longer shared with you"); }), [url, take, onDenied]);
  useEffect(() => { window.addEventListener("focus", reload); return () => window.removeEventListener("focus", reload); }, [reload]);
  useEffect(() => {
    reload();
    api.get(`${base}/qualification/leads/${leadId}/history`).then(({ data }) => setCalls(Array.isArray(data) ? data : [])).catch(() => {});
    api.get(`${url}/insights`).then(({ data }) => setInsight(data)).catch(() => setInsight({}));
  }, [reload, base, leadId, url]);
  const act = async (key, request, message) => {
    setBusy(key);
    try { const { data } = await request(); if (message) toast.success(message); return data || true; }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); return null; }
    finally { setBusy(""); }
  };

  if (error) return <div className="sm tp"><p role="alert" className="sm-alert">{error}</p><p><Link to={`${home}/leads`}>← Leads</Link></p></div>;
  if (!lead) return <div className="sm tp tp-center"><Loader2 size={20} className="sm-spin" /></div>;

  const states = settings.states;
  const values = lead.field_values || {};
  const phone = lead.phone || values.phone || "";
  const digits = phone.replace(/[^\d]/g, "");
  const pending = reminders.filter((item) => item.status === "pending");
  const next = pending[0];
  const notes = [...(lead.lead_notes || [])].reverse();
  const setStage = async (status) => { const data = await act("stage", () => api.patch(url, { status }), "Stage updated"); if (data) { take(data); onChanged(); } };
  const addNote = async (source) => {
    const data = await act("note", () => api.post(`${url}/notes`, source ? { body: note.trim() || "WhatsApp message sent", source } : { body: note.trim() }), source ? "WhatsApp message marked as sent" : "Note added");
    if (data) { take(data); setNote(""); }
  };
  const plan = async () => { if (await act("plan", () => api.post(`${url}/reminders`, { title: title.trim(), note: "", due_at: inputToUtc(when) }), "Follow-up planned")) { setTitle(""); reload(); } };
  const suggest = async () => { const data = await act("suggest", () => api.post(`${url}/follow-up/suggest`)); if (data?.title) { setTitle(data.title); if (data.reason) toast.message(data.reason); } };
  const finish = async () => { if (await act("done", () => api.patch(`${base}/reminders/${next.id}`, { status: "done", outcome: outcome.trim() }), "Outcome recorded")) { setOutcome(""); reload(); } };
  const saveDetails = async () => { const data = await act("details", () => api.patch(url, { field_values: draft }), "Details saved"); if (data) { take(data); setDraft(null); } };
  const editable = settings.fields.filter((field) => field.editable !== false);
  const about = [["Assigned salesperson", lead.assigned_salesperson || "Unassigned"], ["Channel partner", lead.sales_assignment?.channel_partner_name], ["Source", lead.source || values.source], ["Property", lead.property_name]].filter(([, value]) => value);

  return <div className="sm tp">
    <header className="tp-head"><div><p className="tp-back"><Link to={`${home}/leads`}>← Leads</Link></p><h1 className="tp-h1">{leadName(lead)}</h1>
      <p>{phone || "No phone"}{values.email ? ` · ${values.email}` : ""}{lead.do_not_call ? " · Do not call" : ""}</p></div>
      <div className="tp-actions">
        {phone && !lead.do_not_call && <a className="ld-btn" data-size="lg" href={`tel:${phone}`}>Call</a>}
        {digits && <a className="ld-btn" data-size="lg" href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer">WhatsApp</a>}
        {phone && <button type="button" className="ld-btn" data-size="lg" onClick={() => setSms(true)}>SMS</button>}
        <label><span className="ld-hidden">Stage</span><select className="sm-input" aria-label="Stage" value={lead.status || ""} disabled={busy === "stage"} onChange={(event) => setStage(event.target.value)}>
          {!states.some((state) => state.key === lead.status) && <option value={lead.status || ""}>{stageLabel(states, lead.status)}</option>}{states.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select></label>
      </div></header>

    <div className="tp-split">
      <div className="tp-col">
        <section className="lx-card" aria-label="Next step"><div className="lx-card-head"><h2>Next step</h2><Pill states={states} stage={lead.status} /></div>
          {next ? <><p className="tp-line"><b>{next.title}</b>{next.scheduled_time ? ` · ${dayLabel(next.scheduled_time, true)}` : ""}</p>{next.objective && <p className="ld-muted">{next.objective}</p>}
            <label className="sm-field">What happened?<input className="sm-input" value={outcome} onChange={(event) => setOutcome(event.target.value)} placeholder="Spoke to them, wants a site visit" /></label>
            <div><button type="button" className="ld-btn" data-kind="primary" disabled={busy === "done"} onClick={finish}>Mark done</button></div></>
            : lead.follow_up?.next_action ? <p className="tp-line"><b>{lead.follow_up.next_action.title}</b>{lead.follow_up.next_action.due_at ? ` · ${dayLabel(lead.follow_up.next_action.due_at, true)}` : ""}</p>
              : <p className="ld-muted">{lead.follow_up?.suggested_action || "No follow-up is planned for this lead."}</p>}
          {lead.follow_up?.last_response && <p className="ld-muted">Last contact: {lead.follow_up.last_response}</p>}
          {pending.slice(1).map((item) => <p key={item.id} className="ld-muted">Then: {item.title}{item.scheduled_time ? ` · ${dayLabel(item.scheduled_time, true)}` : ""}</p>)}
          <div className="tp-plan"><label className="sm-field">Plan a follow-up<input className="sm-input" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} placeholder="Call back about the quote" /></label>
            <label className="sm-field">When<input className="sm-input" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} /></label></div>
          <div className="tp-row"><button type="button" className="ld-btn" data-kind="primary" disabled={!title.trim() || !when || busy === "plan"} onClick={plan}>Save follow-up</button>
            <button type="button" className="ld-btn" disabled={busy === "suggest"} onClick={suggest}>{busy === "suggest" ? "Thinking…" : "Suggest with AI"}</button></div></section>

        <section className="lx-card" aria-label="AI insight"><div className="lx-card-head"><h2>AI Manager insight</h2></div>
          <p className="tp-line">{!insight ? "Reviewing recorded activity…" : insight.next_action || "Nothing to add yet. Insights appear after the first call or reply."}</p>
          {(insight?.signals || []).map((signal) => <p key={signal.code} className="ld-muted">{signal.reason}</p>)}</section>

        <section className="lx-card" aria-label="Notes"><div className="lx-card-head"><h2>Notes</h2></div>
          <label><span className="ld-hidden">Add a note</span><textarea className="sm-input tp-note" rows={3} maxLength={4000} placeholder="Add a note…" value={note} onChange={(event) => setNote(event.target.value)} /></label>
          <div className="tp-row"><button type="button" className="ld-btn" data-kind="primary" disabled={!note.trim() || busy === "note"} onClick={() => addNote("")}>Add note</button>
            {digits && <button type="button" className="ld-btn" disabled={busy === "note"} onClick={() => addNote("manual_whatsapp")}>Mark WhatsApp as sent</button>}</div>
          {notes.length === 0 ? <p className="ld-muted">Notes you and the owner add appear here.</p> : notes.map((item, index) => <p key={item.id || index} className="lx-note-row"><b>{item.author || "Note"} · {dayLabel(item.created_at)}</b> <span>— {item.body}</span></p>)}</section>

        <section className="lx-card" aria-label="AI calls"><div className="lx-card-head"><h2>AI calls</h2></div>
          {lead.auto_qualification_enabled === false && <p className="ld-muted">The automatic AI call was skipped for this lead.</p>}
          {calls.length === 0 ? <p className="ld-muted">No AI call has been recorded for this lead.</p> : <ol className="lx-history">{calls.map((item) => <li key={item.id} data-tone="call"><span /><div>
            <p>{String(item.result?.lead_status || "Call").replace(/_/g, " ")}<span>{dayLabel(item.created_at, true)}</span></p>
            <p>{[item.result?.qualification_score != null && `Score ${item.result.qualification_score}`, item.profile_snapshot?.product_name, item.result?.call_outcome && String(item.result.call_outcome).replace(/_/g, " ")].filter(Boolean).join(" · ")}</p>
            {(item.result?.summary || item.result?.call_summary) && <p>{item.result.summary || item.result.call_summary}</p>}</div></li>)}</ol>}</section>
      </div>

      <div className="tp-col">
        <section className="lx-card" aria-label="Details"><div className="lx-card-head"><h2>Details</h2>{!draft && editable.length > 0 && <button type="button" className="sm-link" onClick={() => setDraft(Object.fromEntries(editable.map((field) => [field.key, values[field.key] ?? ""])))}>Edit</button>}</div>
          {draft ? <><div className="lx-fields">{editable.map((field) => <label key={field.key} className="sm-field">{field.label}<input className="sm-input" value={draft[field.key] ?? ""} onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })} /></label>)}</div>
            <div className="tp-row"><button type="button" className="ld-btn" data-kind="primary" disabled={busy === "details"} onClick={saveDetails}>Save</button><button type="button" className="ld-btn" onClick={() => setDraft(null)}>Cancel</button></div></>
            : <dl className="tp-facts">{[...settings.fields.map((field) => [field.label, values[field.key]]), ...about].filter(([, value]) => value !== undefined && value !== null && value !== "").map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{String(value)}</dd></div>)}</dl>}
          <p className="ld-muted">Phone, source and assignment are managed by the workspace owner.</p></section>
        <section className="lx-card" aria-label="Payments"><div className="lx-card-head"><h2>Payments</h2></div>
          <LeadPayments base={base} lead={lead} currency={currency} onUpdated={(fresh) => { take(fresh?.lead ? fresh : { lead: fresh, reminders }); onChanged(); }} /></section>
      </div>
    </div>
    <LeadSmsCompose open={sms} onOpenChange={setSms} wsId={wsId} lead={lead} apiBase={`${base}/sms`} />
  </div>;
}
