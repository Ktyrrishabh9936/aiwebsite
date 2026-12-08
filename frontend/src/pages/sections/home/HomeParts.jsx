import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Circle, Clock, RefreshCw, X } from "lucide-react";
import { cachedGet } from "../../../lib/cache";
import { formatDateTime } from "../../../lib/timezone";

const number = (value) => Number(String(value ?? "0").replace(/,/g, "")) || 0;
const pad = (value) => String(value).padStart(2, "0");
const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
// Written out so every browser shows "Sep", not "Sept".
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/* ------------------------------------------------------------------ set-up checklist */
// Where each step is done in the new design, whatever address the server sends.
const STEP_PAGE = { brain: "brain", strategy: "brain/strategy", daily_run: "agents/autonomy", voice: "agents/voice", lead_source: "settings", sms: "settings/voice", first_lead: "leads" };

/** "5 of 7 done · Next: …": the workspace's set-up steps, each read from what is stored. Hidden when all are done. */
export function HomeSetup({ wsId }) {
  const storageKey = `salesmars_checklist_hidden_${wsId}`;
  const [data, setData] = useState(null);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(storageKey) === "1"; } catch { return false; } });
  useEffect(() => {
    let live = true;
    setData(null);
    cachedGet(`/workspaces/${wsId}/onboarding/checklist`, undefined, (value) => { if (live) setData(value); }).catch(() => {});
    return () => { live = false; };
  }, [wsId]);
  if (!data?.items?.length || hidden || data.done === data.total) return null;
  const hide = () => { try { localStorage.setItem(storageKey, "1"); } catch { /* Hidden for this visit only. */ } setHidden(true); };
  const to = (item) => (STEP_PAGE[item.key] !== undefined ? `/app/w/${wsId}/${STEP_PAGE[item.key]}` : item.href);
  return <section className="hm-card hm-setup" aria-labelledby="hm-setup-title">
    <div className="hm-card-head"><div><h2 id="hm-setup-title">Get the most out of SalesMars</h2>
      <p className="hm-sub">{data.done} of {data.total} done{data.next ? ` · Next: ${data.next.title.toLowerCase()}` : ""}</p></div>
      <button type="button" className="hm-icon-btn" aria-label="Hide the set-up list" onClick={hide}><X size={16} /></button></div>
    <div className="hm-progress" role="progressbar" aria-valuemin={0} aria-valuemax={data.total} aria-valuenow={data.done} aria-label="Set-up progress"><span style={{ width: `${Math.round((data.done / data.total) * 100)}%` }} /></div>
    <ul className="hm-steps">{data.items.map((item) => <li key={item.key}>
      <Link to={to(item)} data-done={item.done || undefined} data-next={data.next?.key === item.key || undefined}>
        {item.done ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
        <span><b>{item.title}</b>{!item.done && item.description && <span>{item.description}</span>}</span>
        {!item.done && item.minutes > 0 && <span className="hm-step-time"><Clock size={12} aria-hidden="true" />{item.minutes}m</span>}
        {item.done && <span className="hm-hidden">Done</span>}
      </Link></li>)}</ul>
  </section>;
}

/* ------------------------------------------------------------------ AI Manager insights */
/** Sales priorities worked out from recorded CRM activity (the briefing the old Overview showed). */
export function HomeInsights({ wsId, stageLabel, money }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/app/w/${wsId}`;
  const load = useCallback(() => {
    setBusy(true);
    return cachedGet(`/workspaces/${wsId}/sales/briefing`, undefined, (data) => { if (Array.isArray(data?.priorities)) { setReport(data); setError(""); } })
      .catch(() => setError("Sales insights could not be loaded. Try again."))
      .finally(() => setBusy(false));
  }, [wsId]);
  useEffect(() => { setReport(null); load(); }, [load]);
  const tiles = report ? [["Active opportunities", report.active_opportunities], ["Overdue tasks", report.overdue_tasks], ["Stale leads", report.stale_leads],
    ["Known pipeline value", report.known_pipeline_value === null ? "No deal value field" : money(number(report.known_pipeline_value))]] : [];
  return <section className="hm-card hm-insights" aria-labelledby="hm-insights-title">
    <div className="hm-card-head"><div><h2 id="hm-insights-title">AI Manager insights</h2><p className="hm-sub">Sales priorities worked out from your recorded leads, tasks and follow-ups.</p></div>
      <button type="button" className="hm-icon-btn" aria-label="Refresh sales insights" disabled={busy} onClick={load}><RefreshCw size={15} className={busy ? "sm-spin" : undefined} /></button></div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!report && !error && <p className="hm-empty">Reviewing your pipeline…</p>}
    {report && <>
      {!report.profile_ready && <p className="hm-note">Your sales profile is not filled in, so the advice below is general. <Link to={`${base}/brain/strategy`}>Complete sales setup</Link></p>}
      <ul className="hm-figures" data-cols="4">{tiles.map(([label, value]) => <li key={label}><p>{label}</p><p>{value}</p></li>)}</ul>
      <p className="hm-sub">As of {formatDateTime(report.generated_at, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
        {report.unpriced_opportunities > 0 && ` · ${report.unpriced_opportunities} ${report.unpriced_opportunities === 1 ? "opportunity has" : "opportunities have"} no recorded deal value`}
        {report.capped && " · only the analysed part of a large workspace is counted"}</p>
      {report.priorities.length === 0 ? <p className="hm-empty">No lead at risk in the recorded data.</p>
        : <ul className="hm-priorities">{report.priorities.slice(0, 3).map((lead) => <li key={lead.lead_id}>
          <div><Link to={`${base}/leads/${lead.lead_id}`}>{lead.name}</Link><span>{stageLabel(lead.stage)} · {lead.owner === "Unassigned" ? "No salesperson" : lead.owner}</span></div>
          <p>{lead.next_action}</p>
          {lead.signals?.length > 0 && <p className="hm-sub">{lead.signals.map((signal) => signal.reason).join(" ")}</p>}</li>)}</ul>}
      <p className="hm-foot"><Link to={`${base}/brain/strategy`}>Sales strategy and setup</Link>{report.priorities.length > 3 && <span> · {report.priorities.length - 3} more in <Link to={`${base}/leads`}>Leads</Link></span>}</p>
    </>}
  </section>;
}

/* ------------------------------------------------------------------ activity charts */
/** The last `count` days or months ending at `today` ("YYYY-MM-DD"), with empty ones filled in so the chart has no holes. */
export function activityBars(buckets = [], mode = "day", today = dayKey(new Date()), count = mode === "day" ? 14 : 6) {
  const key = mode === "day" ? "date" : "month";
  const found = Object.fromEntries(buckets.map((row) => [row[key], row]));
  const [year, month, day] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const back = count - 1 - index;
    const date = mode === "day" ? new Date(year, month - 1, day - back) : new Date(year, month - 1 - back, 1);
    const id = mode === "day" ? dayKey(date) : dayKey(date).slice(0, 7);
    const row = found[id] || {};
    return { id, label: mode === "day" ? `${date.getDate()} ${MONTHS[date.getMonth()]}` : `${MONTHS[date.getMonth()]} ${date.getFullYear()}`,
      leads: Number(row.leads || 0), collected: number(row.payments_collected) };
  });
}

function Chart({ title, mode, analytics, money }) {
  const [show, setShow] = useState("leads");
  const bars = useMemo(() => activityBars(mode === "day" ? analytics.day_buckets : analytics.month_buckets, mode, analytics.today), [analytics, mode]);
  const top = Math.max(1, ...bars.map((bar) => bar[show]));
  const span = mode === "day" ? "last 14 days" : "last 6 months";
  const text = (bar) => (show === "leads" ? plural(bar.leads, "lead") : `${money(bar.collected)} collected`);
  const quiet = bars.every((bar) => !bar[show]);
  return <section className="hm-card hm-chart-card">
    <div className="hm-card-head"><div><h2>{title}</h2><p className="hm-sub">{show === "leads" ? "New leads" : "Money collected"}, {span}</p></div>
      <div role="tablist" aria-label={`${title}: what to show`} className="hm-switch">{[["leads", "Leads"], ["collected", "Collected"]].map(([key, label]) =>
        <button key={key} role="tab" type="button" aria-selected={show === key} onClick={() => setShow(key)}>{label}</button>)}</div></div>
    {quiet ? <p className="hm-empty hm-chart-empty">{show === "leads" ? "No new leads" : "No payments"} in the {span}.</p>
      : <div className="hm-chart" data-mode={mode} role="img" aria-label={`${title}, ${span}: ${bars.map((bar) => `${bar.label} ${text(bar)}`).join(", ")}`}>
        {bars.map((bar, index) => <div key={bar.id} title={`${bar.label}: ${text(bar)}`}>
          <span className="hm-chart-value">{bar[show] ? (show === "leads" ? bar.leads : money(bar.collected)) : ""}</span>
          <i style={{ height: `${Math.max(bar[show] ? 4 : 0, Math.round((bar[show] / top) * 150))}px` }} />
          <span className="hm-chart-x" data-thin={mode === "day" && index % 2 === 1 ? "" : undefined}>{bar.label}</span></div>)}
      </div>}
  </section>;
}

/** Daily and monthly activity, each with a Leads / Collected switch. */
export function HomeCharts({ analytics, money }) {
  return <div className="hm-two"><Chart title="Daily activity" mode="day" analytics={analytics} money={money} /><Chart title="Monthly activity" mode="month" analytics={analytics} money={money} /></div>;
}
