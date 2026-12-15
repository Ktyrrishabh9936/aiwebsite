import { useEffect, useState, useCallback, useRef, Suspense } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Outlet, useParams, useNavigate, Link, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { SalesMarsLogo } from "../components/AuthLayout";
import { ModelPicker } from "../components/ModelPicker";
import { ManagerChatWidget } from "../components/ManagerChatWidget";
import { AgentWorkspace } from "../components/AgentWorkspace";
import LimitPrompt from "../components/LimitPrompt";
import ProductUpdates from "../components/ProductUpdates";
import { startCheckout } from "../lib/checkout";
import useReminderNotifications from "../hooks/useReminderNotifications";
import useDrawer from "../hooks/useDrawer";
import useLiveRefresh from "../hooks/useLiveRefresh";
import SalesPortal from "./SalesPortal";
import "../styles/salesmars.css";
import "./WorkspaceLayout.css";
import { supportLink } from "../components/SupportCard";

const icon = (children) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const ICONS = {
  manager: icon(<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />),
  brain: icon(<><path d="M9 4a3 3 0 0 0-3 3v.5A3 3 0 0 0 4 10v1a3 3 0 0 0 1 2.2V15a3 3 0 0 0 3 3h1V4z" /><path d="M15 4a3 3 0 0 1 3 3v.5a3 3 0 0 1 2 2.5v1a3 3 0 0 1-1 2.2V15a3 3 0 0 1-3 3h-1V4z" /></>),
  leads: icon(<><circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3-6 7-6s7 2 7 6M17 11h5" /></>),
  followups: icon(<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>),
  crew: icon(<><rect x="5" y="8" width="14" height="12" rx="4" /><path d="M12 4v4M9 13h.01M15 13h.01" /></>),
  properties: icon(<><path d="M3 21h18M5 21V8l7-5 7 5v13" /><path d="M9 21v-6h6v6M9 11h.01M15 11h.01" /></>),
  products: icon(<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8" />),
  reports: icon(<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />),
  // The standard gear (Lucide "settings"), not a sun-like burst.
  settings: icon(<><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></>),
  menu: icon(<path d="M4 6h16M4 12h16M4 18h16" />),
  close: icon(<path d="M6 6l12 12M18 6L6 18" />),
  bell: icon(<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4" />),
};
const chevron = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B9A99C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>;

// The pages a workspace owner opens most. The paths match the lazy imports in App.js, so each is the same file.
const PAGE_FILES = [
  () => import("./sections/Home"), () => import("./sections/Leads"), () => import("./sections/LeadDetail"), () => import("./sections/FollowUps"),
  () => import("./sections/Crew"), () => import("./sections/Reports"), () => import("./sections/Brain"), () => import("./sections/SettingsSources"),
  () => import("./sections/Customers"), () => import("./sections/DailyPlan"),
];

/**
 * One catalogue item per business module that is on: Properties for Real Estate, Projects for Agency,
 * both when both are on. A workspace with neither lists products and services.
 */
export function catalogItems(modules) {
  // The same defaults as the server: a workspace with no saved choice is Real Estate.
  const realEstate = modules?.real_estate !== false, agency = modules?.agency === true;
  return [
    ...(realEstate ? [{ key: "properties", label: "Properties", to: "properties" }] : []),
    ...(agency || !realEstate ? [{ key: "products", label: agency ? "Projects" : "Products & services", to: "products-services" }] : []),
  ];
}

/** The main destinations of the SalesMars sidebar: the six of the design plus Business brain, with one catalogue item per module. */
export function mainNavigation(modules) {
  return [
    { key: "manager", label: "Home", to: "" },
    { key: "brain", label: "Business brain", to: "brain" },
    { key: "leads", label: "Leads", to: "leads" },
    { key: "followups", label: "Follow-ups", to: "follow-ups" },
    { key: "crew", label: "AI crew", to: "agents" },
    ...catalogItems(modules),
    { key: "reports", label: "Reports", to: "reports" },
  ];
}

// Arevei tools sit outside the SalesMars navigation; they open from the account menu.
const TOOLS = [["tasks", "Content tasks"], ["blogs", "Blogs"], ["projects", "Code projects"]];
// Every page belongs to one sidebar destination, so the sidebar always shows where you are.
const HOME_OF = { "": "manager", "daily-plan": "manager", brain: "brain", leads: "leads", crm: "leads", customers: "leads", "follow-ups": "followups",
  agents: "crew", ai: "crew", qualification: "crew", properties: "properties", "products-services": "products", reports: "reports",
  settings: "settings" };
// Pages that still use the shell's title bar, with the page they are opened from.
const TITLES = { crm: "Lead", embed: "Blogs", ai: "AI control",
  tasks: "Content tasks", blogs: "Blogs", projects: "Code projects" };
const PARENTS = { crm: ["leads", "Leads"], ai: ["agents", "AI crew"] };
// Screens that bring their own page header in the new design: the top bar shows where they sit, not a second title.
const SUB_PAGES = { "daily-plan": "Today’s plan", customers: "Customers", "agents/autonomy": "Autonomy and daily run", "agents/voice": "Voice agent", "agents/automations": "Automations",
  "brain/history": "Version history", "brain/strategy": "Sales strategy", "settings/usage": "Plan and usage", "settings/billing": "Billing", "settings/workspace": "Workspaces",
  "settings/voice": "Voice and channels", "settings/crm": "CRM settings", "settings/app": "App and alerts",
  "settings/sources/add": "Add source", "settings/sources/meta-sheet": "Meta ads and Google Sheet", "settings/sources/forms": "Landing page forms" };
const OWN_HEADER = ["daily-plan", "leads", "follow-ups", "customers", "reports", "settings", "agents", "brain", "properties", "products-services"];

export function activeKey(section, search) {
  if (section === "crm" && new URLSearchParams(search).get("tab") === "reminders") return "followups";
  return HOME_OF[section] || "";
}

function useDismiss(open, close) {
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    // Menus opened from inside the panel (the model list) render outside it; clicks there keep it open.
    const handle = (event) => { if (event.key === "Escape" || (event.type === "mousedown" && !box.current?.contains(event.target) && !event.target.closest?.("[data-radix-popper-content-wrapper]"))) close(); };
    document.addEventListener("mousedown", handle); document.addEventListener("keydown", handle);
    return () => { document.removeEventListener("mousedown", handle); document.removeEventListener("keydown", handle); };
  }, [open, close]);
  return box;
}

function WorkspaceSwitcher({ ws, workspaces, compact, onPick, onNew, onOpen }) {
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, useCallback(() => setOpen(false), []));
  const mark = <span className="sh-ws-mark">{(ws.name || "W").trim().charAt(0).toUpperCase()}</span>;
  return <div className="sh-switch" ref={box}>
    <button type="button" className={compact ? "sh-ws sh-ws-compact" : "sh-ws"} aria-label="Switch workspace" aria-haspopup="menu" aria-expanded={open} onClick={() => { if (!open) onOpen(); setOpen(!open); }}>
      {mark}{compact ? <span className="sh-ws-name">{ws.name}</span> : <span className="sh-ws-text"><span>Workspace · 1 campaign</span><span className="sh-ws-name">{ws.name}</span></span>}{chevron}
    </button>
    {open && <div className="sh-menu" role="menu">
      {workspaces.map((item) => <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === ws.id} onClick={() => { setOpen(false); onPick(item.id); }}>
        <span className="sh-ws-mark">{(item.name || "W").trim().charAt(0).toUpperCase()}</span>
        <span className="sh-menu-text"><span>{item.name}</span><span>{item.access_role && item.access_role !== "owner" ? "Shared with you" : item.brain_status === "building" ? "Reading the website…" : item.website_url || "1 campaign"}</span></span>
      </button>)}
      <button type="button" role="menuitem" className="sh-menu-new" onClick={() => { setOpen(false); onNew(); }}>+ New workspace</button>
    </div>}
  </div>;
}

function NewWorkspace({ modelId, onClose, onCreated }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError("");
    try { onCreated((await api.post("/workspaces", { website_url: url, model_id: modelId })).data); }
    catch (e) { setError(formatError(e.response?.data?.detail || e.message)); setBusy(false); }
  };
  return <div className="sm sh-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="sh-dialog" role="dialog" aria-modal="true" aria-labelledby="sh-new-title" onSubmit={submit} data-testid="create-workspace-form">
      <div><h2 id="sh-new-title">New workspace</h2><p>One workspace runs one campaign with its own AI agent. Your AI Manager reads the website to learn the business.</p></div>
      <label className="sm-field" htmlFor="sh-new-url">Website
        <input id="sh-new-url" className="sm-input" data-testid="workspace-url-input" type="text" inputMode="url" placeholder="yourcompany.com" value={url} onChange={(event) => setUrl(event.target.value)} autoFocus required /></label>
      {error && <p role="alert" className="sm-alert">{error}</p>}
      <div className="sh-dialog-actions"><button type="button" className="sm-sec" onClick={onClose}>Cancel</button>
        <button type="submit" className="sm-pri" data-testid="create-workspace-submit" disabled={busy || !url.trim()}>{busy ? <><Loader2 size={16} className="sm-spin" />Creating…</> : "Create workspace"}</button></div>
    </form>
  </div>;
}

/** This month's AI credits, as one small line and bar inside the plan card. */
function CreditLine({ credits }) {
  if (!credits) return null;
  return <span className="sh-credits" data-state={credits.state} data-testid="sidebar-ai-credits">
    <span className="sh-plan-text">AI credits · {credits.used.toLocaleString()} of {credits.limit.toLocaleString()}</span>
    <span className="sh-plan-bar" role="img" aria-label={`${credits.percent}% of this month's AI credits used`}><span style={{ width: `${credits.percent}%` }} /></span></span>;
}

/** Trial or plan summary at the foot of the sidebar; opens Plans. */
function PlanCard({ plan, wsId }) {
  if (!plan) return null;
  const { trial, current, usage, limits } = plan;
  const to = `/app/plans?ws=${wsId}`;
  const credits = <CreditLine credits={plan.ai_credits} />;
  if (current.plan !== "free") {
    return <Link className="sh-plan" to={to}><span className="sh-plan-label">{current.name.toUpperCase()} PLAN</span>
      <span className="sh-plan-text">{limits.leads ? `${usage.leads.toLocaleString()} of ${limits.leads.toLocaleString()} leads this month` : `${usage.leads.toLocaleString()} leads this month`}</span>
      {limits.leads && <span className="sh-plan-bar"><span style={{ width: `${Math.min(100, Math.round((usage.leads / limits.leads) * 100))}%` }} /></span>}{credits}</Link>;
  }
  if (!trial || trial.status === "unavailable") return <Link className="sh-plan" to={to}><span className="sh-plan-label">FREE PLAN</span><span className="sh-plan-text">See plans to switch on AI calls</span>{credits}</Link>;
  if (trial.status === "expired") return <Link className="sh-plan" to={to}><span className="sh-plan-label">FREE PLAN</span><span className="sh-plan-text">Trial ended · choose a plan to keep calling</span>{credits}</Link>;
  return <Link className="sh-plan" to={to}><span className="sh-plan-label">FREE TRIAL</span><span className="sh-plan-text">{trial.calls_left} of {trial.calls_total} AI calls left</span>
    <span className="sh-pips" role="img" aria-label={`${trial.calls_used} of ${trial.calls_total} calls used`}>{Array.from({ length: trial.calls_total }, (_, i) => <span key={i} data-used={i < trial.calls_used || undefined} />)}</span>{credits}</Link>;
}

export default function WorkspaceLayout() {
  const { wsId } = useParams();
  const location = useLocation();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [ws, setWs] = useState(null);
  const isOwner = Boolean(ws) && (!ws.access_role || ws.access_role === "owner");
  useReminderNotifications(isOwner ? wsId : null, navigate);
  const [notes, setNotes] = useState([]);
  const [workspaces, setWorkspaces] = useState([]);
  const [notFound, setNotFound] = useState(false);
  const [agentMode, setAgentMode] = useState(false);
  const [agentVisited, setAgentVisited] = useState(false);
  const [panel, setPanel] = useState(""); // "notes" | "account" | "new"
  // Phone: the sidebar opens as a drawer from the menu button in the top bar.
  const [drawer, setDrawer] = useState(false);
  const drawerRef = useRef(null);
  const menuButton = useRef(null);
  const [analytics, setAnalytics] = useState(null);
  const [due, setDue] = useState(0);
  const [plan, setPlan] = useState(null);
  const refreshInFlight = useRef(null);
  const closePanel = useCallback(() => setPanel((current) => (current === "new" ? current : "")), []);
  const notesBox = useDismiss(panel === "notes", closePanel);
  const accountBox = useDismiss(panel === "account", closePanel);
  const currentSection = location.pathname.split("/")[4] || "";
  const isHome = currentSection === "";
  useEffect(() => { setAgentMode(false); setPanel(""); setDrawer(false); }, [location.pathname, location.search]);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  useDrawer(drawer, closeDrawer, drawerRef, menuButton);

  const refresh = useCallback(async () => {
    if (refreshInFlight.current) return refreshInFlight.current;
    const request = (async () => {
      try { const r = await api.get(`/workspaces/${wsId}`); setWs(r.data); return r.data; }
      catch { setNotFound(true); return null; }
      finally { refreshInFlight.current = null; }
    })();
    refreshInFlight.current = request;
    return request;
  }, [wsId]);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await queryClient.fetchQuery({
        queryKey: ["workspace-bootstrap", user?.id, wsId],
        queryFn: async () => (await api.get(`/workspaces/${wsId}/bootstrap`)).data,
        staleTime: 60_000,
      });
      setWs(data.workspace); setWorkspaces(data.workspaces || []); setNotes(data.notifications || []); setNotFound(false);
      return data;
    } catch { setNotFound(true); return null; }
  }, [queryClient, user?.id, wsId]);

  const loadNotes = useCallback(() => { api.get(`/workspaces/${wsId}/notifications`).then((r) => setNotes(r.data)).catch(() => {}); }, [wsId]);
  const loadWorkspaces = useCallback(() => { api.get("/workspaces").then((r) => setWorkspaces(r.data)).catch(() => {}); }, []);
  // Numbers the shell shows: lead and follow-up counts, and the trial or plan card.
  const loadCounts = useCallback(() => {
    api.get(`/workspaces/${wsId}/crm/analytics/overview`).then((r) => setAnalytics(r.data)).catch(() => {});
    api.get(`/workspaces/${wsId}/crm/reminders`, { params: { status: "pending", end: new Date().toISOString(), offset: 0, limit: 1 } }).then((r) => setDue(r.data.total || 0)).catch(() => {});
  }, [wsId]);
  const loadPlan = useCallback(() => { api.get("/plans", { params: { workspace_id: wsId } }).then((r) => setPlan(r.data)).catch(() => {}); }, [wsId]);

  // AI Manager saves from chat: reload the workspace and remount the visible page so it shows the change.
  const [dataVersion, setDataVersion] = useState(0);
  const sectionRef = useRef(currentSection);
  sectionRef.current = currentSection;
  useEffect(() => {
    let timer;
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        refresh(); loadNotes(); loadCounts();
        // The home chat and CRM refresh in place; the blog editor must keep unsaved edits.
        if (!["", "crm", "leads"].includes(sectionRef.current) && !/\/blogs\/[^/]+$/.test(window.location.pathname)) setDataVersion((value) => value + 1);
      }, 600);
    };
    window.addEventListener("arevei:manager-changed", changed);
    return () => { clearTimeout(timer); window.removeEventListener("arevei:manager-changed", changed); };
  }, [refresh, loadNotes, loadCounts]);

  useEffect(() => { loadBootstrap(); }, [loadBootstrap]);
  useEffect(() => { if (isOwner) { loadCounts(); loadPlan(); } }, [isOwner, loadCounts, loadPlan]);
  // Sidebar numbers: at once when a lead or follow-up changes in this tab, otherwise every 5 minutes at most (new leads
  // from a sheet or form). The whole workspace (it carries the business brain) every 15 minutes: changes made in this
  // tab reload it straight away. Nothing is asked while the tab is hidden; coming back catches up if it is stale.
  useLiveRefresh(loadCounts, { enabled: isOwner, idleMs: 300000, events: ["arevei:follow-up-changed", "arevei:lead-metrics-changed"] });
  useLiveRefresh(refresh, { enabled: isOwner, idleMs: 900000, staleMs: 300000 });
  // Each page is its own file, fetched on first visit. Once the shell is up and the browser is idle, the main
  // pages are fetched in the background, so the first click on Leads or Reports does not wait for a download.
  useEffect(() => {
    if (!isOwner || process.env.NODE_ENV === "test" || navigator.connection?.saveData) return undefined;
    const fetchPages = () => PAGE_FILES.forEach((load) => { load().catch(() => {}); });
    if (window.requestIdleCallback) { const id = window.requestIdleCallback(fetchPages, { timeout: 5000 }); return () => window.cancelIdleCallback?.(id); }
    const id = setTimeout(fetchPages, 2500);
    return () => clearTimeout(id);
  }, [isOwner]);
  // While the business brain is being built: 3s, 5s, 10s, 30s, then each minute, until it is ready.
  useLiveRefresh(refresh, { busy: true, enabled: ws?.brain_status === "building" });

  const changeModel = async (modelId) => {
    const r = await api.patch(`/workspaces/${wsId}`, { model_id: modelId });
    setWs(r.data);
    queryClient.setQueryData(["workspace-bootstrap", user?.id, wsId], (current) => (current ? { ...current, workspace: r.data } : current));
    toast.success("Model updated");
  };
  const workspaceCreated = (created) => {
    toast.success("Workspace created. Your AI Manager is reading the website.");
    setPanel("");
    queryClient.invalidateQueries({ queryKey: ["workspace-bootstrap"] });
    loadWorkspaces();
    navigate(`/app/w/${created.id}`);
  };
  const signOut = () => { queryClient.clear(); logout(); navigate("/"); };
  const buy = async (item) => {
    // The billing country is confirmed on the Plans page the first time someone pays.
    if (!plan?.billing_country) { navigate(`/app/plans?ws=${wsId}`); return; }
    try {
      const result = await startCheckout(item, plan.billing_country);
      if (result.status === "active") { setPlan(result.plan); toast.success("Your plan is updated."); }
      else if (result.status === "unavailable") navigate(`/app/plans?ws=${wsId}`);
    } catch (e) { toast.error(e.message); }
  };
  const isBlogEditor = /\/blogs\/[^/]+$/.test(location.pathname);

  if (notFound) return <div className="min-h-screen grid place-items-center text-muted-foreground">Workspace not found. <Link to="/app" className="text-primary ml-1">Back</Link></div>;
  if (!ws || ws.id !== wsId) return <div className="min-h-screen grid place-items-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>;
  if (["sales_agent", "channel_partner"].includes(ws.access_role)) return <SalesPortal key={wsId} workspace={ws} workspaces={workspaces} />;

  const base = `/app/w/${wsId}`;
  const items = mainNavigation(ws.modules);
  const active = agentMode ? "" : activeKey(currentSection, location.search);
  const title = agentMode ? "AI Manager" : TITLES[currentSection] || items.find((item) => item.key === active)?.label || "Workspace";
  const parent = agentMode ? null : PARENTS[currentSection];
  const zone = user?.onboarding?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zoneLabel = /^Asia\/(Kolkata|Calcutta)$/.test(zone) ? "IST" : new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "short" }).formatToParts(new Date()).find((part) => part.type === "timeZoneName")?.value || zone;
  const today = new Date().toLocaleDateString("en-GB", { timeZone: zone, weekday: "long", day: "numeric", month: "long" }).replace(/^(\w+) /, "$1, ");
  const badge = { leads: analytics?.totals?.leads || 0, followups: due };
  const navLink = (item, extra = {}) => <Link key={item.key} to={`${base}${item.to ? `/${item.to}` : ""}`} aria-current={active === item.key ? "page" : undefined} data-testid={`nav-${item.key}`} {...extra}>
    {ICONS[item.key]}<span>{item.label}</span>
    {badge[item.key] > 0 && <span className={item.key === "followups" ? "sh-count sh-count-hot" : "sh-count"}>{badge[item.key]}</span>}
  </Link>;
  const trial = plan?.current?.plan === "free" ? plan.trial : null;
  const freeCalls = trial && ["active", "available"].includes(trial.status) ? `${trial.calls_left} free call${trial.calls_left === 1 ? "" : "s"}` : "";
  const switcher = (compact) => <WorkspaceSwitcher ws={ws} workspaces={workspaces} compact={compact} onOpen={loadWorkspaces} onPick={(id) => navigate(`/app/w/${id}`)} onNew={() => setPanel("new")} />;
  const initial = (user?.name || user?.email || "?").trim().charAt(0).toUpperCase();
  const ownHeader = !agentMode && OWN_HEADER.includes(currentSection);
  // Where an own-header page sits: its sidebar destination, then the page inside it.
  const [, , , , , subSection, deepSection] = location.pathname.split("/");
  const home = active === "settings" ? { label: "Settings", to: "settings" } : items.find((item) => item.key === active);
  const subPage = (deepSection && SUB_PAGES[`${currentSection}/${subSection}/${deepSection}`]) || SUB_PAGES[subSection ? `${currentSection}/${subSection}` : currentSection] || (currentSection === "leads" && subSection ? "Lead" : "");
  // The same controls, in the same order, on every page: AI model, activity, account.
  const tools = <>
    <ModelPicker compact value={ws.model_id} onChange={changeModel} />
    <div className="sh-pop" ref={notesBox}>
      <button type="button" className="sh-icon" data-testid="notifications-btn" aria-label={notes.length ? `Notifications, ${Math.min(notes.length, 10)} recent` : "Notifications"} aria-expanded={panel === "notes"} onClick={() => { if (panel !== "notes") loadNotes(); setPanel(panel === "notes" ? "" : "notes"); }}>{ICONS.bell}{notes.length > 0 && <span className="sh-dot" />}</button>
      {panel === "notes" && <div className="sh-panel" role="dialog" aria-label="Activity"><p className="sh-panel-title">Activity</p><p className="sh-panel-note">The latest 10 updates. Older ones are cleared.</p>
        {notes.length === 0 ? <p className="sh-panel-empty">No activity yet.</p> : <ul>{notes.slice(0, 10).map((note) => <li key={note.id} data-testid="notification-item" data-kind={note.kind}><b>{note.title}</b>{note.body && <span>{note.body}</span>}</li>)}</ul>}</div>}
    </div>
    <div className="sh-pop sh-pop-account" ref={accountBox}>
      <button type="button" className="sh-avatar" data-testid="account-menu-btn" aria-label={user?.name || "Account"} aria-expanded={panel === "account"} onClick={() => setPanel(panel === "account" ? "" : "account")}>{initial}</button>
      {panel === "account" && <div className="sh-panel sh-account" role="dialog" aria-label="Account">
        <div className="sh-who"><b>{user?.name || "Account"}</b><span>{user?.email}</span></div>
        <div className="sh-links"><Link to={`${base}/settings/usage`}>Plan and usage</Link><Link to={`${base}/settings/billing`}>Billing and invoices</Link><Link to={`/app/plans?ws=${wsId}`}>Plans</Link>
          <Link to={`${base}/settings/workspace`}>Workspaces</Link><Link to={`${base}/settings`}>Settings</Link>
          <a href={supportLink()} target="_blank" rel="noreferrer">Help and support</a></div>
        <div className="sh-model"><span>What’s new</span><ProductUpdates userId={user?.id} wsId={wsId} onExplore={(path) => { setPanel(""); navigate(path); }} /></div>
        {user?.role === "admin" && <p className="sh-panel-label">ADMIN TOOLS</p>}
        {user?.role === "admin" && <div className="sh-links">{TOOLS.map(([to, label]) => <Link key={to} to={`${base}/${to}`}>{label}</Link>)}</div>}
        <div className="sh-links sh-links-end">{user?.role === "admin" && <Link to="/app/admin/metrics">Admin</Link>}
          <button type="button" data-testid="account-logout" onClick={signOut}>Log out</button></div>
      </div>}
    </div>
  </>;

  return (
    <div className="app-shell sh" data-home={isHome || undefined} data-own-header={ownHeader || undefined} data-ai={agentMode || undefined}>
      <a href="#workspace-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:bg-background focus:p-3 focus:rounded-lg">Skip to content</a>
      {drawer && <div className="sh-drawer-veil" data-testid="drawer-veil" aria-hidden="true" onMouseDown={() => setDrawer(false)} />}
      <aside id="sh-drawer" ref={drawerRef} aria-label="Sidebar" className="sm sh-side" data-open={drawer || undefined} {...(drawer ? { role: "dialog", "aria-modal": "true" } : {})}>
        <div className="sh-logo"><SalesMarsLogo to={base} /><button type="button" className="sh-icon sh-drawer-close" aria-label="Close menu" onClick={() => setDrawer(false)}>{ICONS.close}</button></div>
        {switcher(false)}
        {/* Phone only: what the desktop top bar carries. */}
        <div className="sh-drawer-only sh-drawer-tools">
          <div role="group" aria-label="Mode" className="sh-mode">
            <button type="button" aria-pressed={!agentMode} onClick={() => { setDrawer(false); setAgentMode(false); }}>Human mode</button>
            <button type="button" aria-pressed={agentMode} onClick={() => { setDrawer(false); setAgentVisited(true); setAgentMode(true); }}>AI mode</button>
          </div>
          <ModelPicker compact value={ws.model_id} onChange={changeModel} />
          {freeCalls && <Link className="sh-free" to={`/app/plans?ws=${wsId}`}>{freeCalls}</Link>}
        </div>
        <nav aria-label="Main" className="sh-nav">{items.map((item) => navLink(item))}</nav>
        <div className="sh-side-foot">
          {isOwner && <PlanCard plan={plan} wsId={wsId} />}
          <Link className="sh-settings" to={`${base}/settings`} aria-current={active === "settings" ? "page" : undefined} data-testid="nav-settings">{ICONS.settings}Settings</Link>
          <div className="sh-drawer-only sh-drawer-account">
            <div className="sh-who"><span className="sh-avatar" aria-hidden="true">{initial}</span><span><b>{user?.name || "Account"}</b><span>{user?.email}</span></span></div>
            <div className="sh-links"><Link to={`/app/plans?ws=${wsId}`}>Plans</Link><Link to={`${base}/settings/billing`}>Billing and invoices</Link><Link to={`${base}/settings/workspace`}>Workspaces</Link>
              <a href={supportLink()}>Help and support</a>
              {user?.role === "admin" && TOOLS.map(([to, label]) => <Link key={to} to={`${base}/${to}`}>{label}</Link>)}
              {user?.role === "admin" && <Link to="/app/admin/metrics">Admin</Link>}
              <button type="button" data-testid="drawer-logout" onClick={signOut}>Log out</button></div>
          </div>
        </div>
      </aside>

      <div className="sh-body">
        {agentMode && <header className="sm sh-aitop">
          <div className="sh-aitop-brand"><SalesMarsLogo to={base} /><span>{ws.name}</span><span className="sh-aitop-note">AI asks before changes that matter</span></div>
          {/* The same switch and controls, in the same places, as the Human mode top bar. */}
          <div className="sh-top-actions sh-aitop-end">
            <div role="group" aria-label="Mode" className="sh-mode sh-mode-ai">
              <button type="button" aria-pressed={false} onClick={() => setAgentMode(false)}>Human mode</button>
              <button type="button" aria-pressed>AI mode</button>
            </div>
            {tools}
          </div>
        </header>}
        <header className="sm sh-top">
          <div className="sh-top-phone"><button type="button" ref={menuButton} className="sh-icon" data-testid="drawer-open" aria-label="Open menu" aria-controls="sh-drawer" aria-expanded={drawer} onClick={() => { setPanel(""); setDrawer(true); }}>{ICONS.menu}</button><SalesMarsLogo to={base} /></div>
          {ownHeader ? <nav aria-label="Breadcrumb" className="sh-top-title sh-trail">
            {subPage ? <><Link to={`${base}${home?.to ? `/${home.to}` : ""}`}>{home?.label || "Workspace"}</Link><span aria-hidden="true">›</span><span aria-current="page">{subPage}</span></> : <span aria-current="page">{home?.label || title}</span>}
          </nav> : <div className="sh-top-title">{parent && <Link className="sh-crumb" to={`${base}${parent[0] ? `/${parent[0]}` : ""}`}>← {parent[1]}</Link>}{isHome && !agentMode ? <h1>{title}</h1> : <p className="sh-h1">{title}</p>}{isHome && <p>{today} · {zoneLabel}</p>}</div>}
          <div className="sh-top-actions">
            <div role="group" aria-label="Mode" className="sh-mode">
              <button type="button" aria-pressed={!agentMode} onClick={() => setAgentMode(false)}>Human mode</button>
              <button type="button" aria-pressed={agentMode} onClick={() => { setAgentVisited(true); setAgentMode(true); }}>AI mode</button>
            </div>
            {!agentMode && tools}
          </div>
        </header>

        <main id="workspace-content" tabIndex={-1} hidden={agentMode} className={`sh-main ${agentMode ? "hidden" : ""} ${isBlogEditor ? "sh-main-fixed" : ""}`}>
          {/* A page file that is still downloading shows a spinner here; the sidebar and top bar stay on screen. */}
          <Suspense fallback={<div className="sh-page-wait" role="status" aria-label="Loading page"><Loader2 size={20} className="sm-spin" /></div>}>
            <Outlet key={dataVersion} context={{ ws, setWs, refresh, loadNotes, shell: { analytics, plan, zone, reloadCounts: loadCounts, openAi: () => { setAgentVisited(true); setAgentMode(true); } } }} />
          </Suspense>
        </main>
        {agentVisited && <div hidden={!agentMode} className={agentMode ? "sh-main" : "hidden"}><AgentWorkspace key={ws.id} ws={ws} active={agentMode} /></div>}
        {!isBlogEditor && !agentMode && <ManagerChatWidget ws={ws} />}

      </div>

      {panel === "new" && <NewWorkspace modelId={ws.model_id} onClose={() => setPanel("")} onCreated={workspaceCreated} />}
      {isOwner && <LimitPrompt data={plan} onBuy={buy} />}
    </div>
  );
}
