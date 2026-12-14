import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BadgeIndianRupee, Brain, Building2, CheckCircle2, Circle, Clock, PackageOpen, RefreshCw, Rocket, Users, WalletCards, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cachedGet } from "../../../lib/cache";
import { formatDateTime } from "../../../lib/timezone";
import InstallAppButton from "../../../components/InstallAppButton";
import useLiveRefresh from "../../../hooks/useLiveRefresh";

const number = (value) => Number(String(value ?? "0").replace(/,/g, "")) || 0;
// Written out so every browser shows "Sep", not "Sept".
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* ------------------------------------------------------------------ alerts: what is not connected or set up */
const ALERT_TAG = { blocking: "AI calls are off", warning: "Needs attention", setup: "Not set up", optional: "Optional" };
const hiddenKey = (wsId) => `salesmars_setup_hidden_${wsId}`;
const readHidden = (wsId) => { try { return JSON.parse(sessionStorage.getItem(hiddenKey(wsId)) || "[]"); } catch { return []; } };

/**
 * The open items from the set-up status, one alert row each (the Home board's alert format).
 * Items that stop AI calls stay until fixed; the others can be hidden until the browser tab closes.
 * `skip` lists keys another card on the page already shows.
 */
export function HomeAlerts({ wsId, skip = [] }) {
  const [items, setItems] = useState([]);
  const [hidden, setHidden] = useState(() => readHidden(wsId));
  const [all, setAll] = useState(false);
  const load = useCallback(() => { cachedGet(`/workspaces/${wsId}/setup-status`, undefined, (data) => setItems(data.items || [])).catch(() => {}); }, [wsId]);
  useEffect(() => { setItems([]); setHidden(readHidden(wsId)); load(); }, [wsId, load]);
  // Set-up items change when something is connected (an AI Manager save or a settings change): refresh then, else every 10 minutes.
  useLiveRefresh(load, { idleMs: 600000, staleMs: 300000, events: ["arevei:manager-changed", "arevei:calling-changed", "arevei:sheet-synced"] });
  const hide = (key) => {
    const next = [...new Set([...hidden, key])];
    setHidden(next);
    try { sessionStorage.setItem(hiddenKey(wsId), JSON.stringify(next)); } catch { /* Hidden for this page view only. */ }
  };
  const shown = items.filter((item) => !skip.includes(item.key) && (!item.dismissible || !hidden.includes(item.key)));
  if (shown.length === 0) return null;
  const visible = all ? shown : shown.slice(0, 3);
  return <section className="hm-alerts" aria-label="What is not set up" data-testid="home-alerts">
    {visible.map((item) => <div key={item.key} className="hm-alert" role="status" data-level={item.level}>
      <span className="hm-alert-dot" aria-hidden="true" />
      <p><span className="hm-alert-tag">{ALERT_TAG[item.level] || "Set up"}</span><b>{item.title}</b> {item.how}</p>
      <div className="hm-alert-actions">
        <Link className="hm-btn" to={item.href}>{item.action}</Link>
        {item.dismissible && <button type="button" className="hm-btn" data-kind="ghost" onClick={() => hide(item.key)} aria-label={`Hide: ${item.title}`}>Hide</button>}
      </div>
    </div>)}
    {shown.length > 3 && <button type="button" className="hm-linkbtn hm-alert-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `${shown.length - 3} more to set up`}</button>}
  </section>;
}

/* ------------------------------------------------------------------ hero (old Overview) */
export function HomeHero({ onOpenAi }) {
  return <section className="hm-hero" aria-label="Sales workspace overview">
    <div><p className="hm-eyebrow">YOUR AI NATIVE SALES WORKSPACE</p><h1>Your pipeline. A clearer next move.</h1>
      <p>Keep your leads, conversations, and sales activity connected. Focus on the relationships that move your business forward.</p></div>
    {onOpenAi && <div className="hm-hero-actions"><button type="button" className="hm-btn hm-hero-btn" data-kind="primary" onClick={onOpenAi}>Open AI Manager <ArrowRight size={15} aria-hidden="true" /></button></div>}
  </section>;
}

/* ------------------------------------------------------------------ set-up checklist (old Overview) */
// Where each step is done in the new design, whatever address the server sends.
const STEP_PAGE = { brain: "brain", strategy: "brain/strategy", daily_run: "agents/autonomy", voice: "agents/voice", lead_source: "settings", sms: "settings/voice", first_lead: "leads" };

/**
 * True while a step the server marks `required` is still open: the first-time view, where Home shows
 * only the set-up card and dims the rest, because nothing on the dashboard runs yet.
 */
export function setupFocus(data) {
  return Boolean(data?.items?.some((item) => item.required && !item.done));
}

function StepLink({ item, to, next }) {
  return <Link to={to(item)} data-done={item.done || undefined} data-next={next || undefined}>
    {item.done ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
    <span><b>{item.title}</b>{!item.done && item.description && <span>{item.description}</span>}</span>
    {!item.done && item.minutes > 0 && <span className="hm-step-time"><Clock size={12} aria-hidden="true" />{item.minutes}m</span>}
    {item.done && <span className="hm-hidden">Done</span>}
  </Link>;
}

/**
 * "5 of 7 done · Next: …": the workspace's set-up steps, each read from what is stored. Hidden when all are done.
 * Required steps (voice agent, sales strategy) come first as numbered rows; optional ones fold away.
 * While a required step is open the card cannot be hidden: it is the only live part of Home.
 */
export function HomeSetup({ wsId, onOpenSteps, onFocus, name = "" }) {
  const storageKey = `salesmars_checklist_hidden_${wsId}`;
  const [data, setData] = useState(null);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(storageKey) === "1"; } catch { return false; } });
  const [showOptional, setShowOptional] = useState(false);
  const load = useCallback(() => cachedGet(`/workspaces/${wsId}/onboarding/checklist`, undefined, (value) => setData(value)).catch(() => {}), [wsId]);
  useEffect(() => { setData(null); load(); }, [load]);
  // A step finished on another page (voice agent, strategy) is picked up when the owner comes back.
  useLiveRefresh(load, { idleMs: 600000, staleMs: 60000, events: ["arevei:manager-changed", "arevei:calling-changed", "arevei:sheet-synced"] });
  const focus = setupFocus(data);
  const visible = Boolean(data?.items?.length) && (focus || (!hidden && data.done !== data.total));
  const openKeys = visible ? data.items.filter((item) => !item.done).map((item) => item.key).join(",") : "";
  useEffect(() => { onOpenSteps?.(openKeys ? openKeys.split(",") : []); }, [openKeys, onOpenSteps]);
  // Reported only once the list has loaded, so a card that is still loading never flips the page back.
  useEffect(() => { if (data) onFocus?.(focus); }, [data, focus, onFocus]);
  if (!visible) return null;
  const hide = () => { try { localStorage.setItem(storageKey, "1"); } catch { /* Hidden for this visit only. */ } setHidden(true); };
  const to = (item) => (STEP_PAGE[item.key] !== undefined ? `/app/w/${wsId}/${STEP_PAGE[item.key]}` : item.href);
  const required = data.items.filter((item) => item.required);
  const main = data.items.filter((item) => !item.required && !item.optional);
  const optional = data.items.filter((item) => item.optional && !item.done);
  const firstOpen = required.find((item) => !item.done);
  const requiredLeft = required.filter((item) => !item.done).length;
  const share = Math.round((data.done / data.total) * 100);
  const firstName = String(name || "").trim().split(" ")[0];
  return <section className="hm-card hm-setup" data-focus={focus || undefined} aria-labelledby="hm-setup-title">
    <div className="hm-card-head"><div className="hm-setup-title"><span className="hm-setup-icon" aria-hidden="true"><Rocket size={20} /></span>
      <div><h2 id="hm-setup-title">Get the most out of SalesMars</h2>
        <p className="hm-sub">{focus
          ? `${firstName ? `Welcome, ${firstName}. ` : "Welcome. "}${requiredLeft === 1 ? "One step" : `${requiredLeft} steps`} left before your AI starts working. Your dashboard switches on when ${requiredLeft === 1 ? "it is" : "they are"} done.`
          : `${data.done} of ${data.total} done${data.next ? ` · Next: ${data.next.title}` : ""}`}</p></div></div>
      {!focus && <button type="button" className="hm-icon-btn" aria-label="Hide the set-up list" onClick={hide}><X size={16} /></button>}</div>
    <div className="hm-progress" role="progressbar" aria-valuemin={0} aria-valuemax={data.total} aria-valuenow={data.done} aria-label="Set-up progress"><span style={{ width: `${share}%` }} /></div>
    {focus && <p className="hm-progress-note">{data.done} of {data.total} steps done</p>}
    {required.length > 0 && <ol className="hm-required">{required.map((item, index) => <li key={item.key} data-done={item.done || undefined} data-next={firstOpen?.key === item.key || undefined}>
      <span className="hm-required-num" aria-hidden="true">{item.done ? <CheckCircle2 size={18} /> : index + 1}</span>
      <div><p><b>{item.title}</b>{item.done && <span className="hm-hidden"> Done</span>}</p>{!item.done && item.description && <p>{item.description}</p>}</div>
      {item.done ? <span className="hm-required-done">Done</span>
        : <Link className="hm-btn" data-kind={firstOpen?.key === item.key ? "primary" : undefined} to={to(item)}>{item.minutes > 0 ? `Start · ${item.minutes} min` : "Start"}</Link>}
    </li>)}</ol>}
    {main.length > 0 && <>
      {required.length > 0 && <p className="hm-label hm-setup-label">{focus ? "AFTER THAT" : "MORE TO SET UP"}</p>}
      <ul className="hm-steps">{main.map((item) => <li key={item.key}><StepLink item={item} to={to} next={!focus && data.next?.key === item.key} /></li>)}</ul>
    </>}
    {optional.length > 0 && <>
      <button type="button" className="hm-linkbtn hm-setup-more" aria-expanded={showOptional} onClick={() => setShowOptional(!showOptional)}>{showOptional ? "Hide optional steps" : `Show optional steps (${optional.length})`}</button>
      {showOptional && <ul className="hm-steps">{optional.map((item) => <li key={item.key}><StepLink item={item} to={to} /></li>)}</ul>}
    </>}
  </section>;
}

/* ------------------------------------------------------------------ AI Manager insights (old Overview) */
/** Sales priorities worked out from recorded CRM activity. */
export function HomeInsights({ wsId, stageLabel, money }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/app/w/${wsId}`;
  const load = useCallback(() => {
    setBusy(true);
    return cachedGet(`/workspaces/${wsId}/sales/briefing`, undefined, (data) => { if (Array.isArray(data?.priorities)) { setReport(data); setError(""); } })
      .catch(() => setError("Sales insights could not refresh. Try again."))
      .finally(() => setBusy(false));
  }, [wsId]);
  useEffect(() => { setReport(null); load(); }, [load]);
  const tiles = report ? [["Active opportunities", report.active_opportunities], ["Overdue tasks", report.overdue_tasks], ["Stale leads", report.stale_leads],
    ["Known pipeline value", report.known_pipeline_value === null ? "Not configured" : money(number(report.known_pipeline_value))]] : [];
  return <section className="hm-card hm-insights" aria-labelledby="hm-insights-title">
    <div className="hm-card-head"><div><h2 id="hm-insights-title"><Brain size={18} className="hm-accent" aria-hidden="true" />AI Manager Insights</h2><p className="hm-sub">Live sales priorities based on recorded CRM activity.</p></div>
      <button type="button" className="hm-icon-btn" aria-label="Refresh sales insights" disabled={busy} onClick={load}><RefreshCw size={15} className={busy ? "sm-spin" : undefined} /></button></div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!report && !error && <p className="hm-empty">Reviewing your pipeline…</p>}
    {report && <>
      {!report.profile_ready && <p className="hm-text-row">Give your manager the business context first. <Link to={`${base}/brain/strategy`}>Complete sales setup</Link></p>}
      <ul className="hm-figures" data-cols="4">{tiles.map(([label, value]) => <li key={label}><p>{label}</p><p>{value}</p></li>)}</ul>
      <p className="hm-sub">As of {formatDateTime(report.generated_at, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        {report.unpriced_opportunities > 0 && ` · ${report.unpriced_opportunities} ${report.unpriced_opportunities === 1 ? "opportunity has" : "opportunities have"} no recorded deal value.`}
        {report.capped && " Only the analysed part of a large workspace is counted."}</p>
      {report.priorities.length === 0 ? <p className="hm-empty">No lead risks detected in the recorded data.</p>
        : <ul className="hm-priorities">{report.priorities.slice(0, 3).map((lead) => <li key={lead.lead_id}>
          <div><Link to={`${base}/leads/${lead.lead_id}`}>{lead.name}</Link><span>{stageLabel(lead.stage)} · {lead.owner === "Unassigned" ? "Unassigned" : lead.owner}</span></div>
          <p>{lead.next_action}</p>
          {lead.signals?.length > 0 && <p className="hm-sub">{lead.signals.map((signal) => signal.reason).join(" ")}</p>}</li>)}</ul>}
      <p className="hm-foot"><Link to={`${base}/brain/strategy`}>Sales strategy &amp; setup</Link></p>
    </>}
  </section>;
}

/* ------------------------------------------------------------------ business overview: four tiles (old Overview) */
function Stat({ icon: Icon, label, value, detail, tone }) {
  return <li data-tone={tone}><div className="hm-stat-head"><span>{label}</span><span className="hm-stat-icon" aria-hidden="true"><Icon size={16} /></span></div>
    <p className="hm-stat-value">{value}</p>{detail && <p className="hm-stat-detail">{detail}</p>}</li>;
}

export function HomeBusiness({ base, analytics, money }) {
  const totals = analytics?.totals || {};
  const ready = Boolean(analytics);
  const value = (text) => (ready ? text : "—");
  return <>
    <div className="hm-business-head">
      <div><h2 className="hm-business-title">Business overview</h2><p className="hm-sub">Track your leads, collections, and next steps.</p></div>
      <div className="hm-head-actions"><InstallAppButton className="hm-install" /><Link className="hm-btn" data-kind="primary" to={`${base}/leads`}>Open CRM <ArrowRight size={15} aria-hidden="true" /></Link></div>
    </div>
    <ul className="hm-stats" aria-label="Sales snapshot">
      <Stat icon={Users} label="Total leads" value={value(totals.leads || 0)} detail={ready ? `${analytics.today_totals?.leads || 0} today · ${analytics.this_month_totals?.leads || 0} this month` : "All time"} />
      <Stat icon={BadgeIndianRupee} label="Total collected" value={value(money(number(totals.payments_collected)))} detail={ready ? `${money(number(analytics.this_month_totals?.payments_collected))} this month` : "All time"} />
      <Stat icon={WalletCards} label="Outstanding amount" value={value(money(number(totals.due_amount)))} detail="Payments still to be collected" tone={number(totals.due_amount) > 0 ? "warn" : undefined} />
      <Stat icon={Users} label="Customers" value={value(totals.customers || 0)} detail={ready ? `${totals.new_leads || 0} new leads · ${totals.active_leads || 0} active` : "Converted leads"} />
    </ul>
  </>;
}

/* ------------------------------------------------------------------ business type: inventory for Real Estate, catalogue for Agency */
/**
 * One card per business type that is on (Settings › Workspace › Business type), from stored inventory only:
 * Properties shows units available, reserved and sold; Projects shows what is active and what is out of stock.
 */
export function HomeCatalog({ wsId, base }) {
  const [data, setData] = useState(null);
  useEffect(() => { setData(null); cachedGet(`/workspaces/${wsId}/crm/business-summary`, undefined, setData).catch(() => setData(null)); }, [wsId]);
  if (!data) return null;
  const estate = data.real_estate, agency = data.agency;
  const interested = (count) => (count > 0 ? `${count} open lead${count === 1 ? " has" : "s have"} one linked to their deal.` : "No open lead has one linked to their deal yet.");
  const cards = [
    estate && <section key="estate" className="hm-card" aria-labelledby="hm-estate" data-testid="home-properties">
      <div className="hm-card-head"><div><h2 id="hm-estate"><Building2 size={18} className="hm-accent" aria-hidden="true" />Properties</h2>
        <p className="hm-sub">{estate.projects ? `${estate.projects} project${estate.projects === 1 ? "" : "s"} · ${estate.listings} unit${estate.listings === 1 ? "" : "s"} for sale or rent` : "Real Estate is on"}</p></div>
        <Link to={`${base}/properties`}>Open Properties</Link></div>
      {estate.projects ? <><ul className="hm-figures" data-cols="3">{[["Available", estate.available], ["Reserved", estate.reserved], ["Sold or rented", estate.sold]].map(([label, value]) => <li key={label}><p>{label}</p><p>{value}</p></li>)}</ul>
        <p className="hm-foot hm-sub">{interested(estate.leads_linked)}</p></>
        : <p className="hm-empty">No projects yet. <Link to={`${base}/properties`}>Add your first project</Link> to link units to leads’ deals.</p>}
    </section>,
    agency && <section key="agency" className="hm-card" aria-labelledby="hm-agency" data-testid="home-projects">
      <div className="hm-card-head"><div><h2 id="hm-agency"><PackageOpen size={18} className="hm-accent" aria-hidden="true" />{data.modules?.agency ? "Projects" : "Products & services"}</h2>
        <p className="hm-sub">{agency.active ? `${agency.active} active · ${agency.services} service${agency.services === 1 ? "" : "s"} · ${agency.products} product${agency.products === 1 ? "" : "s"}` : "Nothing listed yet"}</p></div>
        <Link to={`${base}/products-services`}>Open {data.modules?.agency ? "Projects" : "Products & services"}</Link></div>
      {agency.active ? <><ul className="hm-figures" data-cols="3">{[["Active", agency.active], ["Out of stock", agency.out_of_stock], ["Leads linked", agency.leads_linked]].map(([label, value]) => <li key={label}><p>{label}</p><p>{value}</p></li>)}</ul></>
        : <p className="hm-empty">Nothing listed yet. <Link to={`${base}/products-services`}>Add what you sell</Link> to link it to leads’ deals.</p>}
    </section>,
  ].filter(Boolean);
  return cards.length > 1 ? <div className="hm-two">{cards}</div> : cards[0] || null;
}

/* ------------------------------------------------------------------ activity charts (old Overview) */
/** "9 Sep" for a day, "Sep 2026" for a month: the buckets the server returns, in order. */
export function chartRows(buckets = [], mode = "day") {
  return buckets.map((row) => {
    const id = mode === "day" ? row.date : row.month;
    const [year, month, day] = String(id || "").split("-").map(Number);
    const label = !year || !month ? String(id || "") : mode === "day" ? `${day} ${MONTHS[month - 1]}` : `${MONTHS[month - 1]} ${year}`;
    return { id, label, leads: Number(row.leads || 0), collected: number(row.payments_collected) };
  });
}

function Chart({ title, mode, analytics, money, empty }) {
  const [show, setShow] = useState("leads");
  const rows = chartRows(mode === "day" ? analytics.day_buckets : analytics.month_buckets, mode);
  return <section className="hm-card hm-chart-card" aria-label={title}>
    <div className="hm-card-head"><h2>{title}</h2>
      <div role="group" aria-label={`${title} measure`} className="hm-switch">{[["leads", "Leads"], ["collected", "Collected"]].map(([key, label]) =>
        <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)}>{label}</button>)}</div></div>
    {rows.length === 0 ? <p className="hm-empty hm-chart-empty">{empty}</p>
      : <div className="hm-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#3A2A23" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#B9A99C" }} tickLine={false} axisLine={false} />
            <YAxis width={show === "collected" ? 64 : 40} allowDecimals={show === "collected"} tickFormatter={show === "collected" ? (value) => money(value) : undefined} tick={{ fontSize: 11, fill: "#B9A99C" }} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} contentStyle={{ background: "#1D1411", border: "1px solid #3A2A23", borderRadius: 10, color: "#F5F0E8" }} labelStyle={{ color: "#F5F0E8" }}
              formatter={(value) => [show === "collected" ? money(value) : value, show === "collected" ? "Collected" : "Leads"]} />
            <Bar dataKey={show} fill="#FF5A1F" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>}
  </section>;
}

/** Daily and monthly activity, each with a Leads / Collected switch. */
export function HomeCharts({ analytics, money }) {
  return <div className="hm-two">
    <Chart title="Daily activity" mode="day" analytics={analytics} money={money} empty="Add a lead or record a payment to see daily activity." />
    <Chart title="Monthly activity" mode="month" analytics={analytics} money={money} empty="Your monthly trends will appear as you add leads and payments." />
  </div>;
}
