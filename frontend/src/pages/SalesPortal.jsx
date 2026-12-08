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
import LeadSmsCompose from "../components/LeadSmsCompose";
import LeadTabs from "../components/LeadTabs";
import Modal from "../components/Modal";
import useDrawer from "../hooks/useDrawer";
import ReferralLeadDialog from "../components/ReferralLeadDialog";
import { TagChips } from "../components/LeadParts";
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
  menu: icon(<path d="M4 6h16M4 12h16M4 18h16" />), close: icon(<path d="M6 6l12 12M18 6L6 18" />) };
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
  // Phone: the sidebar opens as a drawer from the menu button in the top bar.
  const [drawer, setDrawer] = useState(false);
  const drawerRef = useRef(null);
  const menuButton = useRef(null);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  useDrawer(drawer, closeDrawer, drawerRef, menuButton);
  useEffect(() => { setDrawer(false); setMenu(false); }, [location.pathname, location.search]);
  const [settings, setSettings] = useState({ states: [], fields: [], tag_library: [] });
  const [performance, setPerformance] = useState(null);
  const [revoked, setRevoked] = useState("");
  const organization = workspace.organization || workspace.name;
  const sharedBy = workspace.shared_by || {};
  const role = ROLE_LABELS[workspace.access_role] || "Team member";
  const me = workspace.member_name || user?.name || "Team member";
  const onDenied = useCallback((error) => { if (denied(error)) setRevoked(formatError(error.response?.data?.detail) || "This workspace is no longer shared with you."); }, []);

  useEffect(() => { api.get(`${base}/settings`).then(({ data }) => setSettings({ states: data.states || [], fields: data.fields || [], tag_library: data.tag_library || [] })).catch(onDenied); }, [base, onDenied]);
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
  const account = <div className="sh-pop sh-pop-account">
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
    {drawer && <div className="sh-drawer-veil" data-testid="drawer-veil" aria-hidden="true" onMouseDown={closeDrawer} />}
    <aside id="sh-drawer" ref={drawerRef} aria-label="Sidebar" className="sm sh-side" data-open={drawer || undefined} {...(drawer ? { role: "dialog", "aria-modal": "true" } : {})}>
      <div className="sh-logo"><SalesMarsLogo to={home} /><button type="button" className="sh-icon sh-drawer-close" aria-label="Close menu" onClick={closeDrawer}>{ICONS.close}</button></div>
      <Link className="sh-ws tp-ws" to="/app?choose=1" aria-label="Switch workspace"><span className="sh-ws-mark">{(workspace.name || "W").trim().charAt(0).toUpperCase()}</span>
        <span className="sh-ws-text"><span>Shared by {sharedBy.name || "the workspace owner"}</span><span className="sh-ws-name">{workspace.name}</span></span></Link>
      <div className="sh-drawer-only sh-drawer-tools">
        <div role="group" aria-label="Mode" className="sh-mode">
          <button type="button" aria-pressed={!agentMode} onClick={() => { closeDrawer(); setAgentMode(false); }}>Human mode</button>
          <button type="button" aria-pressed={agentMode} onClick={() => { closeDrawer(); setAgentVisited(true); setAgentMode(true); }}>AI mode</button>
        </div>
      </div>
      <nav aria-label="Main" className="sh-nav">{links}</nav>
      <div className="sh-side-foot sh-drawer-only sh-drawer-account">
        <div className="sh-who"><span className="sh-avatar" aria-hidden="true">{initial}</span><span><b>{user?.name || me}</b><span>{role} in {organization}</span></span></div>
        <div className="sh-links"><button type="button" data-testid="drawer-logout" onClick={signOut}>Log out</button></div>
      </div>
    </aside>
    <div className="sh-body">
      {agentMode && <header className="sm sh-aitop"><div className="sh-aitop-brand"><SalesMarsLogo to={home} /><span>{workspace.name}</span></div>{mode}<div className="sh-aitop-end">{account}</div></header>}
      <header className="sm sh-top">
        <div className="sh-top-phone"><button type="button" ref={menuButton} className="sh-icon" data-testid="drawer-open" aria-label="Open menu" aria-controls="sh-drawer" aria-expanded={drawer} onClick={() => { setMenu(false); setDrawer(true); }}>{ICONS.menu}</button><SalesMarsLogo to={home} /></div>
        <nav aria-label="Breadcrumb" className="sh-top-title sh-trail">{view === "lead" ? <><Link to={`${home}/leads`}>Leads</Link><span aria-hidden="true">›</span><span aria-current="page">Lead</span></> : <span aria-current="page">{view === "followups" ? "Follow-ups" : "Leads"}</span>}</nav>
        <div className="sh-top-actions">{mode}{account}</div>
      </header>
      <p role="note" aria-label="Shared workspace details" className="sm tp-shared">
        <span>Shared workspace</span><span>Shared by <b>{sharedBy.name || "the workspace owner"}</b>{sharedBy.email && ` (${sharedBy.email})`}</span><span>Organization: <b>{organization}</b></span>
        <span>You: <b>{me}</b> · {role}</span><span>You control the {ROLE_ACCESS[workspace.access_role] || "leads shared with you"}</span></p>

      <main id="workspace-content" tabIndex={-1} hidden={agentMode} className={agentMode ? "hidden" : "sh-main"}>
        {revoked ? <div className="sm tp"><section className="lx-card" role="alert"><h1 className="tp-h1">Workspace access revoked</h1><p className="ld-muted">{revoked}</p><p><Link to="/app?choose=1">Choose another workspace</Link></p></section></div>
          : view === "lead" ? <MemberLead key={leadId} base={base} home={home} wsId={workspace.id} leadId={leadId} settings={settings} currency={performance?.currency || workspace.currency || "INR"} onDenied={onDenied} onChanged={loadPerformance} />
            : <MemberLeads key={view} base={base} home={home} wsId={workspace.id} followUps={view === "followups"} states={settings.states} tags={settings.tag_library} performance={performance} currency={performance?.currency || workspace.currency || "INR"} owner={sharedBy.name} onDenied={onDenied} />}
      </main>
      {agentVisited && <div hidden={!agentMode} className={agentMode ? "sh-main" : "hidden"}><AgentWorkspace key={workspace.id} ws={workspace} active={agentMode} /></div>}
    </div>
  </div>;
}

const PERIODS = [["", "Any time"], ["today", "Today"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["month", "This month"], ["custom", "Custom dates"]];
const dayStart = (date) => { const day = new Date(date); day.setHours(0, 0, 0, 0); return day; };
/** created_from / created_before for a period, in the browser's own day. A custom end date includes that whole day. */
export function periodRange(period, from = "", to = "", now = new Date()) {
  const plus = (date, days) => { const next = new Date(date); next.setDate(next.getDate() + days); return next; };
  const today = dayStart(now);
  const range = period === "today" ? [today, plus(today, 1)] : period === "7" ? [plus(today, -6), plus(today, 1)] : period === "30" ? [plus(today, -29), plus(today, 1)]
    : period === "month" ? [new Date(today.getFullYear(), today.getMonth(), 1), plus(today, 1)]
      : period === "custom" ? [from ? dayStart(`${from}T00:00`) : null, to ? plus(dayStart(`${to}T00:00`), 1) : null] : [null, null];
  return Object.fromEntries([["created_from", range[0]], ["created_before", range[1]]].filter(([, value]) => value).map(([key, value]) => [key, value.toISOString()]));
}

// The shared-leads list or board, and Follow-ups: what is next on each lead, and what is already done or cancelled.
function MemberLeads({ base, home, wsId, followUps, states, tags = [], performance, currency, owner, onDenied }) {
  const [layout, setLayout] = useState("list");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [tag, setTag] = useState("");
  const [period, setPeriod] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [list, setList] = useState("upcoming");
  const [revision, setRevision] = useState(0);
  const request = useRef(0);
  useEffect(() => { const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300); return () => clearTimeout(timer); }, [search]);
  const range = periodRange(period, from, to);
  const rangeKey = JSON.stringify(range);
  const filters = { ...(query ? { search: query } : {}), ...(tag ? { tags: tag } : {}), ...range };
  const filterKey = JSON.stringify(filters);
  const load = useCallback(() => {
    const id = ++request.current;
    const params = new URLSearchParams({ page: String(followUps ? 1 : page), limit: String(followUps ? 100 : PAGE), ...JSON.parse(filterKey) });
    if (status && !followUps) params.set("status", status);
    api.get(`${base}/leads?${params.toString()}`).then(({ data: next }) => { if (id === request.current) { setData(next); setError(""); } })
      .catch((e) => { if (id !== request.current) return; onDenied(e); setError(formatError(e.response?.data?.detail || e.message)); });
  }, [base, followUps, page, status, filterKey, onDenied]);
  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    window.addEventListener("arevei:manager-changed", load);
    return () => { window.removeEventListener("focus", load); window.removeEventListener("arevei:manager-changed", load); };
  }, [load]);
  useEffect(() => { setPage(1); }, [tag, rangeKey]);

  const items = data?.items || [];
  const total = data?.total || 0;
  const due = (lead) => lead.follow_up?.next_action?.due_at || "";
  const rows = followUps ? items.filter((lead) => !lead.follow_up?.closed).sort((a, b) => (due(a) || "9") < (due(b) || "9") ? -1 : 1) : items;
  const overdue = (lead) => due(lead) && new Date(due(lead)) < new Date();
  const item = performance?.item;
  const tiles = item ? [["ASSIGNED LEADS", item.assigned_leads], ["BOOKED SALES", item.sales], ["BOOKED SALES VALUE", formatMoneyMinor(item.sales_minor, currency)], ["LEADS INTRODUCED", item.introduced_leads]] : [];
  const filtered = Boolean(query || status || tag || period);
  const board = !followUps && layout === "pipeline";

  return <div className="sm tp">
    <header className="tp-head"><div><h1 className="tp-h1">{followUps ? "Follow-ups" : "Leads"}</h1>
      <p>{followUps ? "The next step on each lead shared with you, and the follow-ups already done or cancelled." : `You see the ${data ? `${total} ` : ""}lead${total === 1 ? "" : "s"} ${owner || "the owner"} shared with you. Settings and billing stay with the owner.`}</p></div>
      {!followUps && <button type="button" className="ld-btn" data-kind="primary" data-size="lg" onClick={() => setAdding(true)}>+ Add referral lead</button>}</header>
    {!followUps && tiles.length > 0 && <section aria-label="Your performance" className="tp-tiles">{tiles.map(([label, value]) => <div key={label}><p>{label}</p><p>{value}</p></div>)}</section>}
    {followUps && <div role="tablist" aria-label="Follow-up lists" className="ld-tabs">{[["upcoming", "Upcoming"], ["done", "Done"], ["cancelled", "Cancelled"]].map(([key, text]) =>
      <button key={key} type="button" role="tab" aria-selected={list === key} onClick={() => setList(key)}>{text}</button>)}</div>}
    {(!followUps || list === "upcoming") && <div className="tp-bar">
      {!followUps && <div role="tablist" aria-label="View" className="ld-tabs">{[["list", "List"], ["pipeline", "Pipeline"]].map(([key, text]) => <button key={key} type="button" role="tab" aria-selected={layout === key} onClick={() => setLayout(key)}>{text}</button>)}</div>}
      <label className="tp-search"><span className="ld-hidden">Search leads</span><input className="sm-input" type="search" placeholder="Search name or phone" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      {!followUps && !board && <label><span className="ld-hidden">Stage</span><select className="sm-input" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All stages</option>{states.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select></label>}
      {tags.length > 0 && <label><span className="ld-hidden">Tag</span><select className="sm-input" aria-label="Tag" value={tag} onChange={(event) => setTag(event.target.value)}><option value="">All tags</option>{tags.map((item) => <option key={item.label} value={item.label}>{item.label}</option>)}</select></label>}
      <label><span className="ld-hidden">Created</span><select className="sm-input" aria-label="Created" value={period} onChange={(event) => setPeriod(event.target.value)}>{PERIODS.map(([key, text]) => <option key={key} value={key}>{key ? `Created: ${text}` : "Created: any time"}</option>)}</select></label>
      {period === "custom" && <><label><span className="ld-hidden">Created from</span><input className="sm-input" type="date" aria-label="Created from" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label><span className="ld-hidden">Created to</span><input className="sm-input" type="date" aria-label="Created to" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label></>}
    </div>}
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {followUps && list !== "upcoming" ? <PastFollowUps key={list} base={base} home={home} status={list} onDenied={onDenied} />
      : board ? <MemberBoard base={base} home={home} wsId={wsId} states={states} tags={tags} filterKey={filterKey} revision={revision} onMoved={() => { setRevision((value) => value + 1); load(); }} />
        : <section aria-label={followUps ? "Follow-ups" : "Leads"} className="tp-list">
          {!data && !error ? <p className="tp-none"><Loader2 size={18} className="sm-spin" /></p> : rows.length === 0 ? <p className="tp-none">{followUps ? (filtered ? "No follow-up matches these filters." : "Nothing is waiting on you. New follow-ups appear here.") : filtered ? "No lead matches these filters." : "No lead has been shared with you yet."}</p>
            : <table><thead><tr><th scope="col">Lead</th><th scope="col">Stage</th><th scope="col">Next step</th><th scope="col">Last contact</th></tr></thead>
              <tbody>{rows.map((lead) => <tr key={lead.id}>
                <td data-label="Lead"><Link className="tp-name" to={`${home}/leads/${lead.id}`} aria-label={`Open details for ${leadName(lead)}`}>{leadName(lead)}</Link><span>{lead.phone || lead.field_values?.phone || "No phone"}</span>
                  {(lead.tags || []).length > 0 && <div className="tp-tags"><TagChips wsId={wsId} lead={lead} library={tags} disabled /></div>}</td>
                <td data-label="Stage"><Pill states={states} stage={lead.status} /></td>
                <td data-label="Next step" data-tone={overdue(lead) ? "warn" : undefined}>{nextStep(lead.follow_up)}{overdue(lead) ? " · overdue" : ""}</td>
                <td data-label="Last contact">{lead.follow_up?.last_response_at ? dayLabel(lead.follow_up.last_response_at) : "Not yet"}{lead.follow_up?.last_response && <span>{lead.follow_up.last_response}</span>}</td>
              </tr>)}</tbody></table>}
        </section>}
    {!followUps && !board && total > PAGE && <div className="ld-pager"><button type="button" className="ld-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {Math.ceil(total / PAGE)}</span>
      <button type="button" className="ld-btn" disabled={page * PAGE >= total} onClick={() => setPage(page + 1)}>Next</button></div>}
    {!followUps && <section className="lx-card"><h2 className="tp-h2">What you can do here</h2><div className="tp-can">
      <div><b>Open a shared lead</b><p>See its calls, notes, payments and next step. Add your own notes and follow-ups.</p></div>
      <div><b>Move a lead to the next stage</b><p>From the lead or by dragging it on the Pipeline. The owner’s CRM updates straight away, payments and receipts included.</p></div>
      <div><b>Add a referral lead</b><p>It goes to the owner’s workspace with your name on it. No AI call is placed automatically.</p></div></div></section>}
    {adding && <ReferralLeadDialog apiBase={base} onClose={() => setAdding(false)} onCreated={() => { setAdding(false); setPage(1); load(); }} />}
  </div>;
}

// The shared leads as a pipeline. Members may move any lead shared with them, so cards drag between stages.
function MemberBoard({ base, home, wsId, states, tags, filterKey, revision, onMoved }) {
  const [columns, setColumns] = useState({}); // stage -> { items, total, value_minor, currency, limit }
  const [value, setValue] = useState(null);
  const [drag, setDrag] = useState(null); // { id, from }
  const [over, setOver] = useState("");
  const load = useCallback((stage, limit) => api.get(`${base}/pipeline`, { params: { status: stage, offset: 0, limit, ...JSON.parse(filterKey) } })
    .then(({ data }) => setColumns((current) => ({ ...current, [stage]: { ...data, items: data.items || [], limit } }))).catch(() => {}), [base, filterKey]);
  const keys = states.map((state) => state.key).join(",");
  useEffect(() => { keys.split(",").filter(Boolean).forEach((stage) => load(stage, 10)); }, [keys, load, revision]);
  useEffect(() => { api.get(`${base}/pipeline-value`, { params: JSON.parse(filterKey) }).then(({ data }) => setValue(data)).catch(() => setValue(null)); }, [base, filterKey, revision]);
  const move = async (id, fromStage, toStage) => {
    if (!toStage || toStage === fromStage) return;
    try {
      await api.patch(`${base}/pipeline/leads/${id}`, { status: toStage });
      toast.success(`Moved to ${states.find((state) => state.key === toStage)?.label || toStage}`);
      [fromStage, toStage].forEach((stage) => load(stage, columns[stage]?.limit || 10)); onMoved();
    } catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
  };
  return <section aria-label="Pipeline" className="tp-board">
    <p className="tp-value">{value ? <>Pipeline value <b>{formatMoneyMinor(value.value_minor || 0, value.currency)}</b><span>Sum of the deal value on these leads; test leads left out.</span></> : "Pipeline value is loading…"}</p>
    <div className="ld-board">{states.map((stage) => {
      const column = columns[stage.key];
      return <section key={stage.key} aria-label={stage.label} className="ld-col" data-over={over === stage.key || undefined}
        onDragOver={(event) => { if (drag) { event.preventDefault(); if (over !== stage.key) setOver(stage.key); } }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(""); }}
        onDrop={(event) => { event.preventDefault(); const moved = drag; setDrag(null); setOver(""); if (moved) move(moved.id, moved.from, stage.key); }}>
        <p className="ld-col-head" data-tone={stageTone(stage.key)}>{stage.label.toUpperCase()}<span>{column ? column.total : "…"}</span></p>
        {column?.value_minor > 0 && <p className="tp-col-value">{formatMoneyMinor(column.value_minor, column.currency)}</p>}
        {(column?.items || []).map((lead) => <div key={lead.id} className="ld-card" draggable data-dragging={drag?.id === lead.id || undefined}
          onDragStart={(event) => { event.dataTransfer?.setData("text/plain", lead.id); if (event.dataTransfer) event.dataTransfer.effectAllowed = "move"; setDrag({ id: lead.id, from: stage.key }); }} onDragEnd={() => { setDrag(null); setOver(""); }}>
          <Link className="ld-card-open" to={`${home}/leads/${lead.id}`}><span>{leadName(lead)}</span><span>{lead.field_values?.phone || lead.phone || "No phone"}</span></Link>
          {(lead.tags || []).length > 0 && <TagChips wsId={wsId} lead={lead} library={tags} disabled />}
          <select className="ld-card-move" aria-label={`Move ${leadName(lead)} to another stage`} value="" onChange={(event) => move(lead.id, stage.key, event.target.value)}><option value="">Move to…</option>{states.filter((item) => item.key !== stage.key).map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></div>)}
        {column && column.items.length === 0 && <p className="ld-muted ld-empty">No leads here.</p>}
        {column && column.total > column.items.length && <button type="button" className="ld-show" onClick={() => load(stage.key, column.limit + 10)}>Show {column.total - column.items.length} more</button>}
      </section>;
    })}</div>
  </section>;
}

// Follow-ups already done or cancelled on the leads shared with the member, newest first. A finished one can be reopened.
function PastFollowUps({ base, home, status, onDenied }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => api.get(`${base}/follow-ups`, { params: { status, offset, limit: 50 } }).then(({ data: next }) => { setData(next); setError(""); })
    .catch((e) => { onDenied(e); setError(formatError(e.response?.data?.detail || e.message)); }), [base, status, offset, onDenied]);
  useEffect(() => { load(); }, [load]);
  const reopen = async (id) => {
    setBusy(id);
    try { await api.patch(`${base}/reminders/${id}`, { status: "pending" }); toast.success("Follow-up reopened"); load(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(""); }
  };
  const items = data?.items || [];
  const total = data?.total || 0;
  return <>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <section aria-label={status === "done" ? "Done follow-ups" : "Cancelled follow-ups"} className="tp-list">
      {!data && !error ? <p className="tp-none"><Loader2 size={18} className="sm-spin" /></p> : items.length === 0 ? <p className="tp-none">{status === "done" ? "No follow-up has been completed yet." : "No follow-up has been cancelled."}</p>
        : <table><thead><tr><th scope="col">Lead</th><th scope="col">Follow-up</th><th scope="col">{status === "done" ? "Result" : "Status"}</th><th scope="col">Was due</th><th scope="col"><span className="ld-hidden">Action</span></th></tr></thead>
          <tbody>{items.map((row) => <tr key={row.id}>
            <td data-label="Lead">{row.lead_available ? <Link className="tp-name" to={`${home}/leads/${row.lead_id}`}>{row.lead_name}</Link> : <b>{row.lead_name}</b>}{row.lead_phone && <span>{row.lead_phone}</span>}</td>
            <td data-label="Follow-up">{row.title}{row.objective && <span>{row.objective}</span>}</td>
            <td data-label={status === "done" ? "Result" : "Status"}>{status === "done" ? row.outcome || "No result written" : "Cancelled"}</td>
            <td data-label="Was due">{row.scheduled_time ? dayLabel(row.scheduled_time, true) : "—"}</td>
            <td>{row.lead_available && <button type="button" className="ld-btn" disabled={busy === row.id} onClick={() => reopen(row.id)}>Reopen</button>}</td>
          </tr>)}</tbody></table>}
    </section>
    {total > 50 && <div className="ld-pager"><button type="button" className="ld-btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous</button><span>{offset + 1}–{Math.min(offset + 50, total)} of {total}</span>
      <button type="button" className="ld-btn" disabled={offset + 50 >= total} onClick={() => setOffset(offset + 50)}>Next</button></div>}
  </>;
}

// One shared lead: contact and quick actions, the next step, then the same eight tabs as the owner's lead, limited to member endpoints.
function MemberLead({ base, home, wsId, leadId, settings, currency, onDenied, onChanged }) {
  const [lead, setLead] = useState(null);
  const [reminders, setReminders] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [planning, setPlanning] = useState(false);
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState(() => zonedInput(new Date(Date.now() + 86400000)));
  const [outcome, setOutcome] = useState("");
  const [sms, setSms] = useState(false);
  const [revision, setRevision] = useState(0);
  const url = `${base}/leads/${leadId}`;
  const take = useCallback((data) => { if (data?.lead) { setLead(data.lead); setReminders(data.reminders || []); } else if (data?.id) setLead(data); }, []);
  const reload = useCallback(() => api.get(url).then(({ data }) => take(data)).catch((e) => { onDenied(e); setError(formatError(e.response?.data?.detail) || "This lead is no longer shared with you"); }), [url, take, onDenied]);
  useEffect(() => { reload(); window.addEventListener("focus", reload); return () => window.removeEventListener("focus", reload); }, [reload]);
  useEffect(() => {
    const changed = () => reload();
    window.addEventListener("arevei:follow-up-changed", changed);
    return () => window.removeEventListener("arevei:follow-up-changed", changed);
  }, [reload]);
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
  const next = reminders.filter((item) => item.status === "pending")[0];
  const logWhatsApp = async () => { const data = await act("whatsapp", () => api.post(`${url}/notes`, { body: "WhatsApp message sent", source: "manual_whatsapp" }), "WhatsApp message logged"); if (data) take(data); };
  const plan = async (event) => {
    event.preventDefault();
    if (await act("plan", () => api.post(`${url}/reminders`, { title: title.trim(), note: "", due_at: inputToUtc(when) }), "Follow-up planned")) { setTitle(""); setPlanning(false); reload(); setRevision((value) => value + 1); }
  };
  const suggest = async () => { const data = await act("suggest", () => api.post(`${url}/follow-up/suggest`)); if (data?.title) { setTitle(data.title); if (data.reason) toast.message(data.reason); } };
  const finish = async () => { if (await act("done", () => api.patch(`${base}/reminders/${next.id}`, { status: "done", outcome: outcome.trim() }), "Outcome recorded")) { setOutcome(""); reload(); setRevision((value) => value + 1); } };
  const onLead = (changed) => { const fresh = changed?.lead || changed; if (fresh) setLead((current) => ({ ...current, ...fresh })); };

  return <div className="sm tp">
    <header className="tp-head"><div><p className="tp-back"><Link to={`${home}/leads`}>← Leads</Link></p><h1 className="tp-h1">{leadName(lead)}</h1>
      <p>{phone || "No phone"}{values.email ? ` · ${values.email}` : ""}{lead.do_not_call ? " · Do not call" : ""}</p></div>
      <div className="tp-actions">
        <Pill states={states} stage={lead.status} />
        {phone && !lead.do_not_call && <a className="ld-btn" data-size="lg" href={`tel:${phone}`}>Call</a>}
        {digits && <a className="ld-btn" data-size="lg" href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer">WhatsApp</a>}
        {digits && <button type="button" className="ld-btn" data-size="lg" disabled={busy === "whatsapp"} onClick={logWhatsApp}>Log WhatsApp sent</button>}
        {phone && <button type="button" className="ld-btn" data-size="lg" onClick={() => setSms(true)}>SMS</button>}
      </div></header>

    <section className="lx-card" aria-label="Next step"><div className="lx-card-head"><h2>Next step</h2><button type="button" className="ld-btn" onClick={() => setPlanning(true)}>Plan a follow-up</button></div>
      {next ? <><p className="tp-line"><b>{next.title}</b>{next.scheduled_time ? ` · ${dayLabel(next.scheduled_time, true)}` : ""}</p>{next.objective && <p className="ld-muted">{next.objective}</p>}
        <div className="tp-done"><label className="sm-field">What happened?<input className="sm-input" value={outcome} onChange={(event) => setOutcome(event.target.value)} placeholder="Spoke to them, wants a site visit" /></label>
          <button type="button" className="ld-btn" data-kind="primary" disabled={busy === "done"} onClick={finish}>Mark done</button></div></>
        : lead.follow_up?.next_action ? <p className="tp-line"><b>{nextStep(lead.follow_up)}</b></p>
        : <p className="ld-muted">{lead.follow_up?.suggested_action || "No follow-up is planned for this lead."}</p>}
      {lead.follow_up?.last_response && <p className="ld-muted">Last contact: {lead.follow_up.last_response}</p>}</section>

    <LeadTabs member wsId={wsId} base={base} lead={lead} settings={settings} currency={currency} revision={revision} onLead={onLead} onChanged={() => { reload(); onChanged(); }} />

    {planning && <Modal as="form" title="Plan a follow-up" subtitle={leadName(lead)} onClose={() => setPlanning(false)} locked={busy === "plan"} onSubmit={plan}
      footer={<><button type="button" className="ld-btn" disabled={busy === "suggest"} onClick={suggest}>{busy === "suggest" ? "Thinking…" : "Suggest with AI"}</button>
        <button type="button" className="ld-btn" onClick={() => setPlanning(false)}>Cancel</button>
        <button type="submit" className="ld-btn" data-kind="primary" disabled={!title.trim() || !when || busy === "plan"}>Save follow-up</button></>}>
      <label className="sm-field">What to do<input className="sm-input" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} placeholder="Call back about the quote" /></label>
      <label className="sm-field">When<input className="sm-input" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} /></label>
    </Modal>}
    <LeadSmsCompose open={sms} onOpenChange={setSms} wsId={wsId} lead={lead} apiBase={`${base}/sms`} />
  </div>;
}
