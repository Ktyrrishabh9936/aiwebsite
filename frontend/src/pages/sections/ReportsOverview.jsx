import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import api from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { formatDateTime } from "../../lib/timezone";
import { shortMoney } from "./Customers";

export function exportCsv(rows, name = "salesmars-report.csv") {
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

const number = (value) => Number(String(value ?? "0").replace(/,/g, "")) || 0;
const pad = (value) => String(value).padStart(2, "0");
const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** "6 Dec" for a payment date; a date-only value is a calendar day, so it is not shifted by the timezone. */
const shortDay = (value) => (String(value).length === 10 ? new Date(`${value}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : formatDateTime(value, { day: "numeric", month: "short" }));
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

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
    return { id, label: mode === "day" ? String(date.getDate()) : date.toLocaleDateString("en-GB", { month: "short" }),
      leads: Number(row.leads || 0), customers: Number(row.customers || 0), receipts: Number(row.receipts || 0), collected: number(row.payments_collected) };
  });
}

/** Leads, how many of those leads became customers, money collected and number of payments for the chosen period. */
export function periodTotals(analytics, period) {
  if (period === "all") return { leads: analytics.totals?.leads || 0, customers: analytics.totals?.customers || 0, collected: number(analytics.totals?.payments_collected), receipts: analytics.totals?.receipts || 0 };
  if (period === "month") return { leads: analytics.this_month_totals?.leads || 0, customers: analytics.this_month_totals?.customers || 0, collected: number(analytics.this_month_totals?.payments_collected), receipts: analytics.this_month_totals?.receipts || 0 };
  return activityBars(analytics.month_buckets, "month", analytics.today, 3).reduce((sum, row) => ({ leads: sum.leads + row.leads, customers: sum.customers + row.customers, collected: sum.collected + row.collected, receipts: sum.receipts + row.receipts }), { leads: 0, customers: 0, collected: 0, receipts: 0 });
}

/**
 * The saved sales plan as it is stored. `month` is set only when the plan itself stores the calendar month each
 * part starts in and today falls inside one of them; otherwise only the day the plan was made is known.
 */
export function planSummary(strategy, now = new Date()) {
  const months = strategy?.months || [];
  if (!months.length) return null;
  const date = (value) => { const parsed = value ? new Date(value) : null; return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null; };
  const made = date(strategy.generated_at);
  const key = (value) => value.getUTCFullYear() * 12 + value.getUTCMonth();
  const today = now.getFullYear() * 12 + now.getMonth();
  const index = months.every((month) => date(month.starts_on)) ? months.findIndex((month) => key(date(month.starts_on)) === today) : -1;
  return { total: months.length, made: made ? made.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "", number: index + 1, month: index >= 0 ? months[index] : null };
}

const VOICE_OFF = ["voice", "trial_ended", "free_plan", "calling_paused"];
const PERIODS = [["month", "This month"], ["quarter", "Last 3 months"], ["all", "All time"]];

export default function ReportsOverview({ ws, switcher }) {
  const [period, setPeriod] = useState("month");
  const [mode, setMode] = useState("day");
  const [analytics, setAnalytics] = useState(null);
  const [failed, setFailed] = useState(false);
  const [cancelling, setCancelling] = useState("");
  const [setup, setSetup] = useState(null);
  const [versions, setVersions] = useState(null);
  const [automations, setAutomations] = useState(null);
  const [calls, setCalls] = useState(null);
  const base = `/app/w/${ws.id}`;
  const currency = ws.currency || "INR";
  const money = (value) => shortMoney(value, currency);
  const full = (value) => new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(number(value));
  const owner = !ws.access_role || ws.access_role === "owner";

  const load = useCallback(() => cachedGet(`/workspaces/${ws.id}/crm/analytics/overview`, undefined, (data) => { setAnalytics(data); setFailed(false); }).catch(() => setFailed(true)), [ws.id]);
  useEffect(() => { setAnalytics(null); load(); }, [load]);
  useEffect(() => {
    let live = true;
    setSetup(null); setVersions(null); setAutomations(null); setCalls(null);
    const now = new Date();
    const keep = (set) => (data) => { if (live) set(data); };
    cachedGet(`/workspaces/${ws.id}/setup-status`, undefined, keep(setSetup)).catch(() => {});
    cachedGet(`/workspaces/${ws.id}/brain/versions`, undefined, keep(setVersions)).catch(() => {});
    cachedGet(`/workspaces/${ws.id}/automations`, undefined, keep(setAutomations)).catch(() => {});
    cachedGet(`/workspaces/${ws.id}/crm/performance`, { params: { start: dayKey(new Date(now.getFullYear(), now.getMonth(), 1)), end: dayKey(now) } }, (data) => { if (live) setCalls(data?.calling || null); }).catch(() => {});
    return () => { live = false; };
  }, [ws.id]);

  const totals = useMemo(() => (analytics ? periodTotals(analytics, period) : null), [analytics, period]);
  const bars = useMemo(() => (analytics ? activityBars(mode === "day" ? analytics.day_buckets : analytics.month_buckets, mode, analytics.today) : []), [analytics, mode]);
  const top = Math.max(1, ...bars.map((bar) => Math.max(bar.leads, bar.receipts)));
  const quiet = bars.every((bar) => !bar.leads && !bar.receipts);
  const scheduled = [...(analytics?.scheduled_calls || [])].sort((a, b) => String(a.scheduled_for).localeCompare(String(b.scheduled_for)));
  const receipts = [...(analytics?.recent_receipts || [])].sort((a, b) => String(b.payment_date).localeCompare(String(a.payment_date))).slice(0, 5);
  const all = analytics?.totals || {};
  const periodName = PERIODS.find(([key]) => key === period)[1];
  // Customers and Outstanding are whole-workspace figures; when a period is chosen the tile says so.
  const allTime = period === "all" ? "" : " · ALL TIME";
  const moreCalls = Math.max(analytics?.scheduled_calls_total ?? scheduled.length, scheduled.length) - Math.min(scheduled.length, 5);
  const outstanding = number(all.due_amount);
  const value = (text) => (analytics ? text : failed ? "—" : "…");

  const cancel = async (call) => {
    setCancelling(call.lead_id);
    try { await api.post(`/workspaces/${ws.id}/crm/leads/${call.lead_id}/calls/qualification/cancel`, {}); toast.success(`The call to ${call.lead_name} is cancelled`); await load(); }
    catch { toast.error("That call could not be cancelled. Try again."); }
    finally { setCancelling(""); }
  };
  const download = () => exportCsv([["Overview", periodName], ["Leads", totals.leads], ["Customers (all time)", all.customers || 0], ["Customers from these leads", totals.customers], ["Collected", totals.collected], ["Outstanding (all time)", outstanding],
    ...bars.map((bar) => [`${mode === "day" ? "Day" : "Month"} · ${bar.id}`, `${bar.leads} leads`, `${bar.receipts} payments`, bar.collected]),
    ...receipts.map((row) => [`Payment · ${row.lead_name}`, row.receipt_number || "", row.payment_method || "", number(row.amount)])], "salesmars-overview.csv");

  // Workspace health: every line is read from what the workspace already stores; a line with no source is left out.
  const health = [];
  const version = versions?.versions?.[0];
  if (ws.brain_status === "ready") health.push({ key: "brain", ok: true, title: "Business brain · ready", text: version ? `Version ${version.number} · saved ${formatDateTime(version.created_at, { day: "numeric", month: "short" })}` : "Trained on your business", to: "brain", action: "Open" });
  else if (ws.brain_status === "building") health.push({ key: "brain", ok: true, title: "Business brain · training", text: "Your AI Manager is reading your business now.", to: "brain", action: "Open" });
  else health.push({ key: "brain", ok: false, title: "Business brain · not trained", text: "The AI does not know your business yet.", to: "brain", action: "Open" });
  const plan = planSummary(ws.sales_strategy);
  if (plan) health.push({ key: "plan", ok: true, title: plan.month ? `Sales plan · month ${plan.number} of ${plan.total}` : `Sales plan · ${plural(plan.total, "month")}`,
    text: [plan.month?.target_revenue ? `Target ${money(plan.month.target_revenue)} for ${plan.month.name || "this month"}` : "", plan.month?.theme || "", plan.made ? `Plan made ${plan.made}` : ""].filter(Boolean).join(" · ") || "Your sales plan is saved.", to: "brain/strategy", action: "Strategy" });
  else health.push({ key: "plan", ok: false, title: "Sales plan · not made yet", text: "Answer a few questions and the strategist writes your monthly plan.", to: "brain/strategy", action: "Strategy" });
  if (owner && setup) {
    const off = (setup.items || []).find((item) => VOICE_OFF.includes(item.key));
    const answered = calls?.calls_attempted ? Math.round(((calls.connected || 0) / calls.calls_attempted) * 100) : null;
    health.push(off ? { key: "voice", ok: false, title: `Voice agent · ${off.key === "voice" ? "not connected" : "not calling"}`, text: off.title, to: "agents/voice", action: "Voice agent" }
      : { key: "voice", ok: true, title: "Voice agent · connected", text: calls ? (calls.calls_attempted ? `${plural(calls.calls_attempted, "AI call")} this month · ${answered}% answered` : "No AI calls placed this month yet") : "Ready to call your leads", to: "agents/voice", action: "Voice agent" });
  }
  if (automations?.automations) {
    const list = automations.automations, on = list.filter((item) => item.enabled).length, paused = list.find((item) => !item.enabled);
    health.push({ key: "automations", ok: on > 0, title: list.length ? "Automations" : "Automations · none yet", text: !list.length ? "Set up when the AI calls, emails and reminds." : `${on} switched on${paused ? ` · ${list.length - on} switched off` : ""}`, to: "agents/automations", action: "Automations" });
  }

  return <div className="sm ld rp">
    <header className="ld-head"><div><h1>Overview</h1><p>Money in, money due, and what the AI has lined up next.</p></div>
      <div className="ld-head-actions"><button type="button" className="ld-btn" data-size="lg" disabled={!analytics} onClick={download}>Export</button></div></header>
    <div className="fu-bar">{switcher}
      <div role="tablist" aria-label="Period" className="ld-tabs">{PERIODS.map(([key, text]) => <button key={key} role="tab" type="button" aria-selected={period === key} onClick={() => setPeriod(key)}>{text}</button>)}</div></div>
    {failed && <p role="alert" className="sm-alert">These numbers could not be loaded. Your leads and payments are safe. <button type="button" className="ld-btn" onClick={load}>Try again</button></p>}
    <div className="cu-stats">
      <div><p>{period === "all" ? "TOTAL LEADS" : `LEADS · ${periodName.toUpperCase()}`}</p><p>{value(totals?.leads)}</p>{analytics && <p className="rp-delta">{analytics.today_totals?.leads || 0} today · {all.active_leads || 0} active</p>}</div>
      <div><p>CUSTOMERS{allTime}</p><p>{value(all.customers || 0)}</p>{analytics && <p className="rp-delta" data-up={(period !== "all" && totals.customers > 0) || undefined}>{period === "all" ? "Leads that became customers" : `${totals.customers} from leads created ${period === "month" ? "this month" : "in the last 3 months"}`}</p>}</div>
      <div><p>COLLECTED</p><p title={totals ? full(totals.collected) : undefined}>{value(totals ? money(totals.collected) : "")}</p>{analytics && <p className="rp-delta">{period === "all" ? `${money(number(analytics.this_month_totals?.payments_collected))} this month` : plural(totals.receipts, "payment")}</p>}</div>
      <div className="rp-due"><p>OUTSTANDING{allTime}</p><p title={analytics ? full(outstanding) : undefined}>{value(money(outstanding))}</p>{analytics && <p className="rp-delta">{outstanding > 0 ? <>Still to be collected · <Link to={`${base}/customers`}>See who</Link></> : "Nothing is waiting to be paid"}</p>}</div>
    </div>
    <div className="rp-split">
      <section className="fu-card"><div className="rp-card-head"><h2>Activity</h2>
        <div role="tablist" aria-label="Chart grouping" className="ld-tabs">{[["day", "Day"], ["month", "Month"]].map(([key, text]) => <button key={key} role="tab" type="button" aria-selected={mode === key} onClick={() => setMode(key)}>{text}</button>)}</div></div>
        <p className="rp-legend"><span><i data-kind="leads" />New leads</span><span><i data-kind="pay" />Payments received</span><span>{mode === "day" ? "Last 14 days" : "Last 6 months"}</span></p>
        {!analytics ? <p className="ld-muted">{failed ? "Not loaded." : "Loading…"}</p> : quiet ? <p className="ld-muted rp-empty">No new leads or payments in {mode === "day" ? "the last 14 days" : "the last 6 months"}.</p>
          : <div className="rp-chart-scroll"><div className="rp-chart" role="img" aria-label={`New leads and payments received, ${mode === "day" ? "last 14 days" : "last 6 months"}: ${bars.map((bar) => `${bar.label} ${bar.leads} leads ${bar.receipts} payments`).join(", ")}`}>
            {bars.map((bar) => <div key={bar.id} title={`${bar.id}: ${plural(bar.leads, "lead")}, ${plural(bar.receipts, "payment")}${bar.collected ? ` (${full(bar.collected)})` : ""}`}><span>{bar.leads}</span>
              <div><i data-kind="leads" style={{ height: `${Math.round((bar.leads / top) * 180)}px` }} /><i data-kind="pay" style={{ height: `${Math.round((bar.receipts / top) * 180)}px` }} /></div></div>)}</div>
            <div className="rp-chart-x" aria-hidden="true">{bars.map((bar) => <span key={bar.id}>{bar.label}</span>)}</div></div>}
      </section>
      <section className="fu-card"><div className="rp-card-head"><h2>Coming up</h2><Link to={`${base}/daily-plan`}>Today’s plan</Link></div>
        <p className="ld-muted">AI calls already scheduled. Cancel any you don’t want.</p>
        {!analytics ? <p className="ld-muted rp-empty">{failed ? "Not loaded." : "Loading…"}</p> : !scheduled.length ? <p className="ld-muted rp-empty">No AI calls are scheduled right now.</p>
          : <ul className="rp-rows">{scheduled.slice(0, 5).map((call) => <li key={call.lead_id}><div><Link to={`${base}/leads/${call.lead_id}`}>{call.lead_name}</Link><p>{call.scheduled_for ? formatDateTime(call.scheduled_for, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "Time not set"}</p></div>
            <button type="button" className="ld-btn" disabled={cancelling === call.lead_id} aria-label={`Cancel the call to ${call.lead_name}`} onClick={() => cancel(call)}>{cancelling === call.lead_id ? "Cancelling…" : "Cancel"}</button></li>)}</ul>}
        {moreCalls > 0 && <p className="ld-muted rp-foot">And {moreCalls} more in <Link to={`${base}/follow-ups`}>Follow-ups</Link>.</p>}
      </section>
    </div>
    <div className="rp-two">
      <section className="fu-card"><div className="rp-card-head"><h2>Recent payments</h2><Link to={`${base}/customers`}>All customers</Link></div>
        {!analytics ? <p className="ld-muted">{failed ? "Not loaded." : "Loading…"}</p> : !receipts.length ? <p className="ld-muted">No payments recorded yet. Record one from a lead’s page.</p>
          : <div className="rp-chart-scroll"><table className="rp-table rp-pay"><thead><tr><th scope="col">Customer</th><th scope="col">Receipt</th><th scope="col">Paid by</th><th scope="col">Amount</th></tr></thead>
            <tbody>{receipts.map((row) => <tr key={row.id || `${row.lead_id}-${row.receipt_number}`}><th scope="row"><Link to={`${base}/leads/${row.lead_id}`}>{row.lead_name || "Customer"}</Link><span>{row.payment_date ? shortDay(row.payment_date) : ""}</span></th>
              <td>{row.receipt_number || "—"}</td><td>{row.payment_method ? String(row.payment_method).replace(/_/g, " ") : "—"}</td><td>{full(row.amount)}</td></tr>)}</tbody></table></div>}
      </section>
      <section className="fu-card"><div className="rp-card-head"><h2>Workspace health</h2></div>
        <ul className="rp-rows rp-health">{health.map((line) => <li key={line.key}><i data-ok={line.ok || undefined} aria-hidden="true" /><div><b>{line.title}</b><p>{line.text}</p></div><Link to={`${base}/${line.to}`}>{line.action}</Link></li>)}</ul>
      </section>
    </div>
  </div>;
}
