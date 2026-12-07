import { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import api, { formatError } from "../../lib/api";
import { shortMoney } from "./Customers";
import "../../styles/salesmars.css";
import "./Leads.css";
import "./FollowUps.css";
import "./Reports.css";

const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/** Start and end of a period and of the equal period before it. */
export function periodRange(period, now = new Date()) {
  const months = { month: 1, quarter: 3, year: 12 }[period];
  const start = period === "year" ? new Date(now.getFullYear(), 0, 1) : new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
  const previousStart = period === "year" ? new Date(now.getFullYear() - 1, 0, 1) : new Date(start.getFullYear(), start.getMonth() - months, 1);
  const previousEnd = new Date(start); previousEnd.setDate(0);
  return { start: iso(start), end: iso(now), previousStart: iso(previousStart), previousEnd: iso(previousEnd) };
}
const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
/** The weakest step of the funnel, in one sentence, or the calling problem when calls are not getting through. */
export function bottleneck(stages, calling) {
  const attempted = calling?.calls_attempted || 0;
  const missed = (calling?.no_answer || 0) + (calling?.busy || 0) + (calling?.failed || 0);
  let worst = null;
  for (let i = 1; i < stages.length; i += 1) {
    const from = stages[i - 1], to = stages[i];
    if (from.count >= 5) { const kept = percent(to.count, from.count); if (!worst || kept < worst.kept) worst = { from, to, kept }; }
  }
  if (attempted >= 5 && percent(missed, attempted) >= 50 && (!worst || worst.kept > 40)) return { title: "Calls are not getting through", text: `${missed} of ${attempted} AI calls were not answered. Try calling at a different time of day, or follow up by WhatsApp first.` };
  if (worst) return { title: "Bottleneck found", text: `Only ${worst.kept}% of ${worst.from.label} leads reach ${worst.to.label} (${worst.to.count} of ${worst.from.count}). This is the step where most leads stop.` };
  return null;
}

function exportCsv(rows) {
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = "salesmars-report.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

export default function Reports() {
  const { ws, shell } = useOutletContext();
  const [period, setPeriod] = useState("month");
  const [data, setData] = useState(null);
  const [before, setBefore] = useState(null);
  const [states, setStates] = useState([]);
  const [error, setError] = useState("");
  const range = useMemo(() => periodRange(period), [period]);

  useEffect(() => { api.get(`/workspaces/${ws.id}/crm/settings`).then(({ data: next }) => setStates(next.states || [])).catch(() => {}); }, [ws.id]);
  useEffect(() => {
    let live = true; setData(null); setBefore(null); setError("");
    const get = (start, end) => api.get(`/workspaces/${ws.id}/crm/performance`, { params: { start, end } }).then(({ data: next }) => next);
    get(range.start, range.end).then((next) => { if (live) setData(next); }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    get(range.previousStart, range.previousEnd).then((next) => { if (live) setBefore(next); }).catch(() => {});
    return () => { live = false; };
  }, [ws.id, range]);

  const leads = data?.funnel?.total_leads || 0;
  const qualified = data?.qualification?.qualified || 0;
  const won = data?.sales?.converted || 0;
  const calls = data?.calling || {};
  const answered = percent(calls.connected || 0, calls.calls_attempted || 0);
  const beforeLeads = before?.funnel?.total_leads || 0;
  const beforeRate = percent(before?.qualification?.qualified || 0, beforeLeads);
  const rate = percent(qualified, leads);
  const change = before && beforeLeads > 0 ? Math.round(((leads - beforeLeads) / beforeLeads) * 100) : null;
  const counts = Object.fromEntries((data?.sales?.stages || []).map((row) => [row.key, row.count]));
  const order = (states.length ? states : [{ key: "new", label: "New" }]).filter((state) => state.key !== "lost");
  // A lead that moved on has also been through the stages before it, so each row counts it and everything after it.
  const funnel = order.map((state, index) => ({ ...state, count: order.slice(index).reduce((sum, later) => sum + (counts[later.key] || 0), 0) }));
  const top = Math.max(1, ...funnel.map((row) => row.count));
  const finding = data ? bottleneck(funnel, calls) : null;
  const label = { month: "this month", quarter: "in the last 3 months", year: "this year" }[period];
  const collected = period === "month" ? shell?.analytics?.this_month_totals?.payments_collected : null;
  const download = () => exportCsv([["Report", `${range.start} to ${range.end}`], ["Leads", leads], ["Qualified", qualified], ["Qualified rate %", rate], ["Won deals", won],
    ["AI calls attempted", calls.calls_attempted || 0], ["Answered", calls.connected || 0], ["No answer", calls.no_answer || 0], ["Busy", calls.busy || 0], ["Failed", calls.failed || 0],
    ...funnel.map((row) => [`Funnel · ${row.label}`, row.count])]);

  return <div className="sm ld rp">
    <header className="ld-head"><div><h1>Reports</h1><p>How leads move, where they stall, and who’s closing.</p></div>
      <div className="ld-head-actions"><button type="button" className="ld-btn" data-size="lg" disabled={!data} onClick={download}>Export</button></div></header>
    <div className="fu-bar"><div role="tablist" aria-label="Period" className="ld-tabs">{[["month", "This month"], ["quarter", "Last 3 months"], ["year", "This year"]].map(([key, text]) =>
      <button key={key} role="tab" type="button" aria-selected={period === key} onClick={() => setPeriod(key)}>{text}</button>)}</div></div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cu-stats">
      <div><p>LEADS {label.toUpperCase()}</p><p>{data ? leads : "…"}</p>{change != null && <p className="rp-delta" data-up={change >= 0 || undefined}>{change >= 0 ? "▲" : "▼"} {Math.abs(change)}% vs the period before</p>}</div>
      <div><p>AI CALLS ANSWERED</p><p>{data ? (calls.calls_attempted ? `${answered}%` : "—") : "…"}</p><p className="rp-delta">{calls.calls_attempted ? `${calls.connected || 0} of ${calls.calls_attempted} calls` : "No AI calls in this period"}</p></div>
      <div><p>QUALIFIED RATE</p><p>{data ? `${rate}%` : "…"}</p>{before && beforeLeads > 0 && <p className="rp-delta" data-up={rate >= beforeRate || undefined}>{rate >= beforeRate ? "▲" : "▼"} {Math.abs(rate - beforeRate)} pts</p>}</div>
      <div><p>WON</p><p>{data ? (collected != null ? shortMoney(collected, ws.currency || "INR") : won) : "…"}</p><p className="rp-delta">{won} deal{won === 1 ? "" : "s"}{collected != null ? " · collected this month" : ""}</p></div>
    </div>
    <div className="fu-split">
      <section className="fu-card"><h2>Funnel · {{ month: new Date().toLocaleDateString("en-GB", { month: "long" }), quarter: "last 3 months", year: String(new Date().getFullYear()) }[period]}</h2>
        {!data ? <p className="ld-muted">Loading…</p> : <div className="rp-funnel">{funnel.map((row) => <div key={row.key}><span>{row.label}</span><span className="rp-bar"><span style={{ width: `${Math.round((row.count / top) * 100)}%` }} /></span><span>{row.count}</span></div>)}</div>}
        <p className="ld-muted rp-foot">Counts leads created in this period by the stage they have reached. Lost leads are left out. <Link to={`/app/w/${ws.id}/crm?tab=performance`}>Detailed call and qualification report</Link> · <Link to={`/app/w/${ws.id}/overview`}>Charts and payments</Link></p></section>
      <div className="fu-side">
        <section className="fu-card"><h2>{finding?.title || "Bottleneck"}</h2><p>{!data ? "…" : finding ? finding.text : "Not enough leads in this period to point at one step yet."}</p></section>
        <section className="fu-card"><h2>AI calling</h2><table className="rp-table"><tbody>
          {[["Calls placed", calls.calls_attempted], ["Answered", calls.connected], ["No answer", calls.no_answer], ["Busy", calls.busy], ["Failed", calls.failed], ["Leads qualified", qualified]].map(([name, value]) => <tr key={name}><th scope="row">{name}</th><td>{data ? value || 0 : "…"}</td></tr>)}
        </tbody></table></section>
      </div>
    </div>
  </div>;
}
