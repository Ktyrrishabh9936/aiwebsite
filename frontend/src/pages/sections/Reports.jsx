import { useEffect, useMemo, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import api, { formatError } from "../../lib/api";
import { shortMoney } from "./Customers";
import ReportsOverview, { exportCsv } from "./ReportsOverview";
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
export function bottleneck(stages, calling, stageDays = []) {
  // Real waiting time, when the workspace has recorded enough stage moves to trust it.
  const names = Object.fromEntries(stages.map((stage) => [stage.key, stage.label]));
  const slow = stageDays.filter((row) => names[row.key] && row.key !== "won" && row.moves >= 3 && row.days >= 1).sort((a, b) => b.days - a.days)[0];
  if (slow) return { title: "Bottleneck found", text: `Leads wait ${slow.days} day${slow.days === 1 ? "" : "s"} in ${names[slow.key]} before they move on, the longest of any stage (from ${slow.moves} moves). Acting on these within a day is the quickest way to win more.` };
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

const FIXED = ["new", "ai_qualified", "meeting", "proposal", "won"];
/** "2m 41s", "3h 12m" or "1.5 days" for a number of seconds. */
export function duration(seconds) {
  if (seconds == null) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${String(Math.round(seconds % 60)).padStart(2, "0")}s`;
  if (seconds < 172800) return `${Math.floor(seconds / 3600)}h ${String(Math.round((seconds % 3600) / 60)).padStart(2, "0")}m`;
  return `${(seconds / 86400).toFixed(1).replace(/\.0$/, "")} days`;
}
/** Plain name for a lead source key; sources with the same name are added together. */
export function sourceRows(sources = []) {
  const name = (key) => /meta|facebook|instagram/.test(key) ? "Meta ads" : /form|website|landing/.test(key) ? "Website" : /sheet/.test(key) ? "Google Sheet" : /referr|partner/.test(key) ? "Referral"
    : /inbound/.test(key) ? "Inbound call" : key === "manual" ? "Added by hand" : key.replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase());
  const rows = new Map();
  sources.forEach((row) => { const label = name(String(row.source || "manual").toLowerCase()); const now = rows.get(label) || { label, leads: 0, qualified: 0 }; now.leads += row.leads || 0; now.qualified += row.qualified || 0; rows.set(label, now); });
  return [...rows.values()].sort((a, b) => b.leads - a.leads);
}

const pct = (value) => (value == null ? "—" : `${value}%`);
const share = (count, value) => `${count ?? 0} · ${pct(value)}`;

/** Reports opens on Overview; Performance is the funnel, sources and calling report. */
export default function Reports() {
  const { ws, shell } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "performance" ? "performance" : "overview";
  const switcher = <div role="tablist" aria-label="Report" className="ld-tabs">{[["overview", "Overview"], ["performance", "Performance"]].map(([key, text]) =>
    <button key={key} role="tab" type="button" aria-selected={view === key} onClick={() => setParams(key === "overview" ? {} : { view: key }, { replace: true })}>{text}</button>)}</div>;
  return view === "performance" ? <Performance ws={ws} shell={shell} switcher={switcher} /> : <ReportsOverview ws={ws} switcher={switcher} />;
}

function Performance({ ws, shell, switcher }) {
  const [period, setPeriod] = useState("month");
  const [data, setData] = useState(null);
  const [before, setBefore] = useState(null);
  const [states, setStates] = useState([]);
  const [error, setError] = useState("");
  const [people, setPeople] = useState([]);
  const [agent, setAgent] = useState("");
  const [profiles, setProfiles] = useState([]);
  const [byProfile, setByProfile] = useState(null);
  const range = useMemo(() => periodRange(period), [period]);
  // Only the owner can read the team; a shared member simply sees no per-person tabs.
  useEffect(() => { setAgent(""); api.get(`/workspaces/${ws.id}/crm/sales-team`).then(({ data: next }) => setPeople((next.items || []).filter((person) => person.role === "sales_agent" && person.active))).catch(() => setPeople([])); }, [ws.id]);

  useEffect(() => { api.get(`/workspaces/${ws.id}/crm/settings`).then(({ data: next }) => setStates(next.states || [])).catch(() => {}); }, [ws.id]);
  useEffect(() => {
    let live = true; setData(null); setBefore(null); setError("");
    const get = (start, end) => api.get(`/workspaces/${ws.id}/crm/performance`, { params: agent ? { start, end, sales_agent_id: agent } : { start, end } }).then(({ data: next }) => next);
    get(range.start, range.end).then((next) => { if (live) setData(next); }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    get(range.previousStart, range.previousEnd).then((next) => { if (live) setBefore(next); }).catch(() => {});
    return () => { live = false; };
  }, [ws.id, range, agent]);

  useEffect(() => { api.get(`/workspaces/${ws.id}/crm/qualification/profiles`).then(({ data: next }) => setProfiles(next?.profiles || [])).catch(() => setProfiles([])); }, [ws.id]);
  // One row per qualification profile, only when the workspace has more than one to compare.
  useEffect(() => {
    let live = true; setByProfile(null);
    if (profiles.length < 2) return undefined;
    Promise.all(profiles.slice(0, 8).map((profile) => api.get(`/workspaces/${ws.id}/crm/performance`, { params: { start: range.start, end: range.end, profile_id: profile.id, ...(agent ? { sales_agent_id: agent } : {}) } })
      .then(({ data: next }) => ({ id: profile.id, name: profile.product_name || profile.name || "Profile", leads: next?.funnel?.total_leads || 0, qualified: next?.qualification?.qualified || 0, disqualified: next?.qualification?.disqualified || 0, calls: next?.calling?.calls_attempted || 0 }))))
      .then((rows) => { if (live) setByProfile(rows); }).catch(() => { if (live) setByProfile([]); });
    return () => { live = false; };
  }, [ws.id, profiles, range, agent]);

  const leads = data?.funnel?.total_leads || 0;
  const qualified = data?.qualification?.qualified || 0;
  const won = data?.sales?.converted || 0;
  const calls = data?.calling || {};
  const q = data?.qualification || {}, reach = data?.funnel || {}, reviews = data?.reviews || {}, sales = data?.sales || {};
  const answered = percent(calls.connected || 0, calls.calls_attempted || 0);
  const beforeLeads = before?.funnel?.total_leads || 0;
  const beforeRate = percent(before?.qualification?.qualified || 0, beforeLeads);
  const rate = percent(qualified, leads);
  const change = before && beforeLeads > 0 ? Math.round(((leads - beforeLeads) / beforeLeads) * 100) : null;
  const counts = Object.fromEntries((data?.sales?.stages || []).map((row) => [row.key, row.count]));
  const order = (states.length ? states : [{ key: "new", label: "New" }]).filter((state) => state.key !== "lost");
  // A lead that moved on has also been through the stages before it, so each row counts it and everything after it.
  const every = order.map((state, index) => ({ ...state, count: order.slice(index).reduce((sum, later) => sum + (counts[later.key] || 0), 0) }));
  // The design shows five fixed steps; a workspace that still has all five gets exactly those, others see their own stages.
  const fixed = FIXED.map((key) => every.find((row) => row.key === key));
  const funnel = fixed.every(Boolean) ? fixed : every;
  const top = Math.max(1, ...funnel.map((row) => row.count));
  const finding = data ? bottleneck(every, calls, data.stage_days || []) : null;
  const now = new Date();
  const versus = { month: new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString("en-GB", { month: "short" }), quarter: "the 3 months before", year: String(now.getFullYear() - 1) }[period];
  const response = data?.sales?.first_response_seconds;
  const responseBefore = before?.sales?.first_response_seconds;
  const wonValue = (data?.sales?.won_value_minor || 0) / 100;
  const sources = sourceRows(data?.sources);
  const label = { month: "this month", quarter: "in the last 3 months", year: "this year" }[period];
  const collected = !agent && period === "month" && !wonValue ? shell?.analytics?.this_month_totals?.payments_collected : null;
  const download = () => exportCsv([["Report", `${range.start} to ${range.end}`], ["Leads", leads], ["Qualified", qualified], ["Qualified rate %", rate], ["Won deals", won], ["Won value", wonValue], ["Average first response (seconds)", response ?? ""],
    ["AI calls attempted", calls.calls_attempted || 0], ["Answered", calls.connected || 0], ["No answer", calls.no_answer || 0], ["Busy", calls.busy || 0], ["Failed", calls.failed || 0],
    ...funnel.map((row) => [`Funnel · ${row.label}`, row.count]), ...sources.map((row) => [`Source · ${row.label}`, row.leads, `${percent(row.qualified, row.leads)}% qualified`])]);

  return <div className="sm ld rp">
    <header className="ld-head"><div><h1>Reports</h1><p>How leads move, where they stall, and who’s closing.</p></div>
      <div className="ld-head-actions"><button type="button" className="ld-btn" data-size="lg" disabled={!data} onClick={download}>Export</button></div></header>
    <div className="fu-bar">{switcher}<div role="tablist" aria-label="Period" className="ld-tabs">{[["month", "This month"], ["quarter", "Last 3 months"], ["year", "This year"]].map(([key, text]) =>
      <button key={key} role="tab" type="button" aria-selected={period === key} onClick={() => setPeriod(key)}>{text}</button>)}</div>
      {people.length > 0 && <div role="tablist" aria-label="Team member" className="ld-tabs">{[{ id: "", name: "Whole team" }, ...people].map((person) =>
        <button key={person.id || "all"} role="tab" type="button" aria-selected={agent === person.id} title={person.name} onClick={() => setAgent(person.id)}>{person.id ? person.name.trim().split(/\s+/)[0] : person.name}</button>)}</div>}</div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cu-stats">
      <div><p>LEADS {label.toUpperCase()}</p><p>{data ? leads : "…"}</p>{change != null && <p className="rp-delta" data-up={change >= 0 || undefined}>{change >= 0 ? "▲" : "▼"} {Math.abs(change)}% vs {versus}</p>}</div>
      <div><p>AVG FIRST RESPONSE</p><p>{data ? duration(response) : "…"}</p><p className="rp-delta" data-up={(response != null && responseBefore != null && response <= responseBefore) || undefined}>{response == null ? "No lead was called in this period"
        : responseBefore != null ? `${response <= responseBefore ? "▼" : "▲"} ${duration(responseBefore)} in ${versus}` : `From ${data.sales.first_response_sample} lead${data.sales.first_response_sample === 1 ? "" : "s"} called`}</p></div>
      <div><p>QUALIFIED RATE</p><p>{data ? `${rate}%` : "…"}</p>{before && beforeLeads > 0 && <p className="rp-delta" data-up={rate >= beforeRate || undefined}>{rate >= beforeRate ? "▲" : "▼"} {Math.abs(rate - beforeRate)} pts</p>}</div>
      <div><p>WON</p><p>{data ? (wonValue ? shortMoney(wonValue, ws.currency || "INR") : collected != null ? shortMoney(collected, ws.currency || "INR") : won) : "…"}</p><p className="rp-delta">{won} deal{won === 1 ? "" : "s"}{wonValue ? "" : collected != null ? " · collected this month" : ""}</p></div>
    </div>
    <div className="fu-split">
      <section className="fu-card"><h2>Funnel · {{ month: new Date().toLocaleDateString("en-GB", { month: "long" }), quarter: "last 3 months", year: String(new Date().getFullYear()) }[period]}</h2>
        {!data ? <p className="ld-muted">Loading…</p> : <div className="rp-funnel">{funnel.map((row) => <div key={row.key}><span>{row.label}</span><span className="rp-bar"><span style={{ width: `${Math.round((row.count / top) * 100)}%` }} /></span><span>{row.count}</span></div>)}</div>}
        <p className="ld-muted rp-foot">Counts leads created in this period by the stage they have reached. Lost leads are left out.</p></section>
      <div className="fu-side">
        <section className="fu-card rp-find"><h2>{finding?.title || "Bottleneck"}</h2><p>{!data ? "…" : finding ? finding.text : "Not enough leads in this period to point at one step yet."}</p></section>
        <section className="fu-card"><h2>By source</h2>{!data ? <p className="ld-muted">Loading…</p> : !sources.length ? <p className="ld-muted">No leads in this period.</p>
          : <table className="rp-table rp-sources"><thead><tr><th scope="col">Source</th><th scope="col">Leads</th><th scope="col">Qualified</th></tr></thead>
            <tbody>{sources.map((row) => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.leads}</td><td>{percent(row.qualified, row.leads)}%</td></tr>)}</tbody></table>}</section>
        <section className="fu-card"><h2>AI calling</h2><table className="rp-table"><tbody>
          {[["Calls placed", calls.calls_attempted], ["Answered", calls.calls_attempted ? `${calls.connected || 0} (${answered}%)` : calls.connected], ["No answer", calls.no_answer], ["Busy", calls.busy], ["Failed", calls.failed], ["Leads qualified", qualified]].map(([name, value]) => <tr key={name}><th scope="row">{name}</th><td>{data ? value || 0 : "…"}</td></tr>)}
        </tbody></table></section>
      </div>
    </div>
    <section className="fu-card" aria-label="Qualification and calls"><h2>Qualification and calls</h2>
      {!data ? <p className="ld-muted">Loading…</p> : <div className="rp-facts">
        {[["Reaching leads", [["Leads that can be called", reach.eligible_leads], ["Leads called", reach.leads_attempted], ["Connection rate", pct(calls.connection_rate)], ["Completed conversations", calls.completed_conversations], ["Average call length", calls.average_duration_seconds == null ? "—" : duration(calls.average_duration_seconds)]]],
          ["What the AI decided", [["Qualified", q.qualified], ["Not a fit", q.disqualified], ["Needs a follow-up", q.follow_up_required], ["Calls with a clear result", pct(q.completion_rate)], ["Junk leads", share(sales.junk, sales.junk_rate)], ["Not qualified", share(sales.not_qualified, sales.not_qualified_rate)]]],
          ["Checked by a person", [["Reviewed", reviews.reviewed], ["AI was right", reviews.correct], ["AI was wrong", reviews.incorrect], ["Not reviewed yet", reviews.not_reviewed], ["AI accuracy", reviews.accuracy == null ? "Not enough reviews" : pct(reviews.accuracy)]]]].map(([title, rows]) =>
          <div key={title}><h3>{title}</h3><table className="rp-table"><tbody>{rows.map(([name, value]) => <tr key={name}><th scope="row">{name}</th><td>{value ?? 0}</td></tr>)}</tbody></table></div>)}
      </div>}
      {byProfile?.length > 0 && <><h3 className="rp-sub">By qualification profile</h3>
        <div className="rp-chart-scroll"><table className="rp-table rp-sources rp-profiles"><thead><tr><th scope="col">Profile</th><th scope="col">Leads</th><th scope="col">AI calls</th><th scope="col">Qualified</th><th scope="col">Not a fit</th></tr></thead>
          <tbody>{byProfile.map((row) => <tr key={row.id}><th scope="row">{row.name}</th><td>{row.leads}</td><td>{row.calls}</td><td>{row.qualified}</td><td>{row.disqualified}</td></tr>)}</tbody></table></div></>}
      <p className="ld-muted rp-foot">Junk and not qualified come from each lead’s latest saved result. A retry counts as a separate call. Test leads and deleted leads are left out.</p></section>
  </div>;
}
