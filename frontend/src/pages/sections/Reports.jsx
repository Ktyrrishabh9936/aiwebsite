import { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { shortMoney } from "./Customers";
import "../../styles/salesmars.css";
import "./Leads.css";
import "./FollowUps.css";
import { Bone } from "../../components/Skeleton";
import "./Reports.css";

const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/** Start and end of a period, and the same number of days at the start of the period before it. */
export function periodRange(period, now = new Date()) {
  const months = { month: 1, quarter: 3, year: 12 }[period];
  const start = period === "year" ? new Date(now.getFullYear(), 0, 1) : new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
  const previousStart = period === "year" ? new Date(now.getFullYear() - 1, 0, 1) : new Date(start.getFullYear(), start.getMonth() - months, 1);
  // A part period is compared with the same number of days, never with a whole earlier period.
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - start) / 86400000);
  const lastBefore = new Date(start); lastBefore.setDate(0);
  const sameSpan = new Date(previousStart.getFullYear(), previousStart.getMonth(), previousStart.getDate() + days);
  return { start: iso(start), end: iso(now), previousStart: iso(previousStart), previousEnd: iso(sameSpan < lastBefore ? sameSpan : lastBefore) };
}
/** A chosen From–To range, compared with the same number of days just before it. */
export function customRange(from, to) {
  const a = new Date(`${from}T12:00:00`), b = new Date(`${to}T12:00:00`);
  const days = Math.max(0, Math.round((b - a) / 86400000));
  const previousEnd = new Date(a); previousEnd.setDate(a.getDate() - 1);
  const previousStart = new Date(previousEnd); previousStart.setDate(previousEnd.getDate() - days);
  return { start: from, end: to, previousStart: iso(previousStart), previousEnd: iso(previousEnd) };
}
/** Accuracy is only shown once enough results were reviewed to mean something. */
export const ENOUGH_REVIEWED = 10;
/** "1–8 Nov", "1 Sep – 8 Nov" or "1 Jan – 8 Dec 2025" for two "YYYY-MM-DD" days. */
export function rangeLabel(from, to, now = new Date()) {
  const [a, b] = [from, to].map((value) => new Date(`${value}T12:00:00`));
  const month = (date) => ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][date.getMonth()];
  const year = b.getFullYear() === now.getFullYear() ? "" : ` ${b.getFullYear()}`;
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${a.getDate() === b.getDate() ? a.getDate() : `${a.getDate()}–${b.getDate()}`} ${month(b)}${year}`;
  return `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)}${year}`;
}
const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
/**
 * The stage where leads wait longest, from the recorded times of real stage moves. Null when too few moves are
 * recorded: nothing is guessed from the funnel counts, which cannot show where a lead stopped.
 */
export function bottleneck(stages, stageDays = []) {
  const names = Object.fromEntries(stages.map((stage) => [stage.key, stage.label]));
  const slow = stageDays.filter((row) => names[row.key] && row.key !== "won" && row.moves >= 3 && row.days >= 1).sort((a, b) => b.days - a.days)[0];
  return slow ? { title: "Slowest stage", text: `Leads wait ${slow.days} day${slow.days === 1 ? "" : "s"} in ${names[slow.key]} before they move on, the longest of any stage (from ${slow.moves} recorded stage moves).` } : null;
}

const FIXED = ["new", "ai_qualified", "meeting", "proposal", "won"];
const CLOSING = /^(won|customer|closed|converted|closed_won)$/;
/** The workspace's stages in pipeline order, with the closing stage (Won) always last, wherever it was saved. */
export function pipelineOrder(states) {
  return [...states.filter((state) => !CLOSING.test(state.key)), ...states.filter((state) => CLOSING.test(state.key))];
}
/** "▲ 12% vs 1–14 Nov", or "Same as 1–14 Nov" when nothing changed. */
const delta = (change, text, versus) => (change === 0 ? `Same as ${versus}` : `${change > 0 ? "▲" : "▼"} ${text} vs ${versus}`);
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
  sources.forEach((row) => { const label = name(String(row.source || "manual").toLowerCase()); const now = rows.get(label) || { label, leads: 0, qualified: 0, won: 0 }; now.leads += row.leads || 0; now.qualified += row.qualified || 0; now.won += row.won || 0; rows.set(label, now); });
  return [...rows.values()].sort((a, b) => b.leads - a.leads);
}


export function exportCsv(rows, name = "salesmars-report.csv") {
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/**
 * Bars for the trend chart from the report's per-day rows ({ date, leads, converted }): the last 6 months,
 * 12 weeks (starting Monday) or 30 days ending today, with empty ones filled in so the chart has no holes.
 */
export function trendBars(days = [], mode = "month", now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  const key = (date) => (mode === "month" ? iso(date).slice(0, 7) : iso(mode === "week" ? monday(date) : date));
  const sums = {};
  days.forEach((row) => { if (!row?.date) return; const id = key(new Date(`${row.date}T12:00:00`)); const sum = sums[id] || (sums[id] = { leads: 0, won: 0 }); sum.leads += row.leads || 0; sum.won += row.converted || 0; });
  const count = { month: 6, week: 12, day: 30 }[mode];
  return Array.from({ length: count }, (_, index) => {
    const back = count - 1 - index;
    const date = mode === "month" ? new Date(today.getFullYear(), today.getMonth() - back, 1) : mode === "week" ? monday(new Date(today.getFullYear(), today.getMonth(), today.getDate() - back * 7)) : new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
    const id = key(date);
    return { id, label: mode === "month" ? MONTHS[date.getMonth()] : mode === "week" ? `${date.getDate()} ${MONTHS[date.getMonth()]}` : String(date.getDate()), leads: sums[id]?.leads || 0, won: sums[id]?.won || 0 };
  });
}

/** Label, bar and number rows, scaled to the largest row (the first one in both funnels). */
/** Bars where a block of rows will show, so the cards keep their height while the numbers load. */
function Waiting({ rows = 4, height = 22, chart = 0 }) {
  if (chart) return <div className="rp-wait" role="status" aria-label="Loading" style={{ height: chart }}><Bone h="100%" r={10} /></div>;
  return <div className="rp-wait" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <Bone key={i} h={height} w={`${92 - (i % 3) * 14}%`} r={6} />)}</div>;
}

function Bars({ rows }) {
  const most = Math.max(1, ...rows.map(([, count]) => count));
  return <div className="rp-funnel rp-bars">{rows.map(([label, count, tone]) => <div key={label} data-tone={tone}><span>{label}</span>
    <span className="rp-bar"><span style={{ width: `${Math.round((count / most) * 100)}%` }} /></span><span>{count}</span></div>)}</div>;
}

const ROLE_NAMES = { first_call: "First call", follow_up: "Follow-up", proposal: "Proposal", customer_care: "Customer care", custom: "Custom role" };
const OUTCOMES = [["qualified", "Qualified"], ["not_fit", "Not a fit"], ["follow_up", "Asked for a follow-up"], ["junk", "Junk"], ["no_result", "No result yet"]];
const TREND = { month: "Last 6 months", week: "Last 12 weeks", day: "Last 30 days" };

/** Reports is analysis over time only: what happened in a period, by stage, source, AI role and call result. Today is on Home. */
export default function Reports() {
  const { ws } = useOutletContext();
  const [period, setPeriod] = useState("month");
  const [data, setData] = useState(null);
  const [before, setBefore] = useState(null);
  const [states, setStates] = useState([]);
  const [error, setError] = useState("");
  const [people, setPeople] = useState([]);
  const [agent, setAgent] = useState("");
  const [profiles, setProfiles] = useState([]);
  const [byProfile, setByProfile] = useState(null);
  const [roles, setRoles] = useState(null);
  const [trend, setTrend] = useState(null);
  const [grouping, setGrouping] = useState("month");
  const [custom, setCustom] = useState(() => { const month = periodRange("month"); return { from: month.start, to: month.end }; });
  const [stage, setStage] = useState("");
  const range = useMemo(() => (period === "custom" ? customRange(custom.from, custom.to) : periodRange(period)), [period, custom.from, custom.to]);
  // Who and which stage apply to every lead count on the page; AI work by role is read for the whole workspace.
  const filter = useMemo(() => ({ ...(agent ? { sales_agent_id: agent } : {}), ...(stage ? { status: stage } : {}) }), [agent, stage]);
  const today = iso(new Date());
  // From never passes To: moving one past the other moves both.
  const pick = (key, value) => { if (!value) return; setCustom((now) => (key === "from" ? { from: value, to: value > now.to ? value : now.to } : { to: value, from: value < now.from ? value : now.from })); };
  const base = `/app/w/${ws.id}`;
  // Only the owner can read the team; a shared member simply sees no per-person tabs.
  useEffect(() => { setAgent(""); cachedGet(`/workspaces/${ws.id}/crm/sales-team`, undefined, (next) => setPeople((next.items || []).filter((person) => person.role === "sales_agent" && person.active))).catch(() => setPeople([])); }, [ws.id]);

  useEffect(() => { cachedGet(`/workspaces/${ws.id}/crm/settings`, undefined, (next) => setStates(next.states || [])).catch(() => {}); }, [ws.id]);
  useEffect(() => {
    let live = true; setData(null); setBefore(null); setError("");
    // The last numbers for this period show at once; the fresh ones replace them when they arrive.
    const get = (start, end, apply) => cachedGet(`/workspaces/${ws.id}/crm/performance`, { params: { start, end, ...filter } }, apply);
    get(range.start, range.end, (next) => { if (live) setData(next); }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    get(range.previousStart, range.previousEnd, (next) => { if (live) setBefore(next); }).catch(() => {});
    return () => { live = false; };
  }, [ws.id, range, filter]);

  // AI work is not split by team member, so the role table is read for the whole workspace only.
  useEffect(() => {
    let live = true; setRoles(null);
    if (agent) return undefined;
    cachedGet(`/workspaces/${ws.id}/crm/performance/roles`, { params: { start: range.start, end: range.end } }, (next) => { if (live) setRoles(next?.roles || []); }).catch(() => { if (live) setRoles([]); });
    return () => { live = false; };
  }, [ws.id, range, agent]);

  // The trend always covers the last six months, whatever period is chosen above.
  useEffect(() => {
    let live = true; setTrend(null);
    const now = new Date(), start = iso(new Date(now.getFullYear(), now.getMonth() - 5, 1));
    cachedGet(`/workspaces/${ws.id}/crm/performance`, { params: { start, end: iso(now), ...filter } }, (next) => { if (live) setTrend(next?.sales?.trend || []); }).catch(() => { if (live) setTrend([]); });
    return () => { live = false; };
  }, [ws.id, filter]);

  useEffect(() => { cachedGet(`/workspaces/${ws.id}/crm/qualification/profiles`, undefined, (next) => setProfiles(next?.profiles || [])).catch(() => setProfiles([])); }, [ws.id]);
  // One row per qualification profile, only when the workspace has more than one to compare.
  useEffect(() => {
    let live = true; setByProfile(null);
    if (profiles.length < 2) return undefined;
    Promise.all(profiles.slice(0, 8).map((profile) => api.get(`/workspaces/${ws.id}/crm/performance`, { params: { start: range.start, end: range.end, profile_id: profile.id, ...filter } })
      .then(({ data: next }) => ({ id: profile.id, name: profile.product_name || profile.name || "Profile", leads: next?.funnel?.total_leads || 0, qualified: next?.qualification?.qualified || 0, disqualified: next?.qualification?.disqualified || 0, calls: next?.calling?.calls_attempted || 0 }))))
      .then((rows) => { if (live) setByProfile(rows); }).catch(() => { if (live) setByProfile([]); });
    return () => { live = false; };
  }, [ws.id, profiles, range, filter]);

  const leads = data?.funnel?.total_leads || 0;
  // Qualified by hand or by the AI, junk left out: the same count as the outcome table and the source table.
  const qualified = data?.outcomes?.qualified || 0;
  const won = data?.sales?.converted || 0;
  const calls = data?.calling || {};
  const reviews = data?.reviews || {};
  const reach = data?.funnel || {};
  const decided = data?.qualification || {};
  const enough = (reviews.reviewed || 0) >= ENOUGH_REVIEWED;
  const answered = percent(calls.connected || 0, calls.calls_attempted || 0);
  const beforeLeads = before?.funnel?.total_leads || 0;
  const beforeRate = percent(before?.outcomes?.qualified || 0, beforeLeads);
  const rate = percent(qualified, leads);
  const change = before && beforeLeads > 0 ? Math.round(((leads - beforeLeads) / beforeLeads) * 100) : null;
  const counts = Object.fromEntries((data?.sales?.stages || []).map((row) => [row.key, row.count]));
  const order = pipelineOrder((states.length ? states : [{ key: "new", label: "New" }]).filter((state) => state.key !== "lost"));
  // A lead that moved on has also been through the stages before it, so each row counts it and everything after it.
  const every = order.map((state, index) => ({ ...state, count: order.slice(index).reduce((sum, later) => sum + (counts[later.key] || 0), 0) }));
  // The design shows five fixed steps; a workspace that still has all five gets exactly those, others see their own stages.
  const fixed = FIXED.map((key) => every.find((row) => row.key === key));
  const funnel = fixed.every(Boolean) ? fixed : every;
  const top = Math.max(1, ...funnel.map((row) => row.count));
  const finding = data ? bottleneck(every, data.stage_days || []) : null;
  // The earlier days this period is compared with, for example "1–8 Nov".
  const versus = rangeLabel(range.previousStart, range.previousEnd);
  const response = data?.sales?.first_response_seconds;
  const responseBefore = before?.sales?.first_response_seconds;
  const wonValue = (data?.sales?.won_value_minor || 0) / 100;
  const sources = sourceRows(data?.sources);
  const outcomes = OUTCOMES.map(([key, text]) => ({ key, text, count: data?.outcomes?.[key] || 0 }));
  const bars = useMemo(() => trendBars(trend || [], grouping), [trend, grouping]);
  const topLeads = Math.max(1, ...bars.map((bar) => bar.leads));
  const topWon = Math.max(1, ...bars.map((bar) => bar.won));
  const quiet = bars.every((bar) => !bar.leads && !bar.won);
  const label = period === "custom" ? `in ${rangeLabel(range.start, range.end)}` : { month: "this month", quarter: "in the last 3 months", year: "this year" }[period];
  const stageName = stage ? (states.find((state) => state.key === stage)?.label || stage) : "";
  const roleName = (key) => ROLE_NAMES[key] || String(key).replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase());
  const who = agent ? people.find((person) => person.id === agent)?.name || "One team member" : "Whole team";
  const download = () => exportCsv([["Report", `${range.start} to ${range.end}`, who, stageName ? `Stage: ${stageName}` : "All stages"], ["Leads", leads], ["Qualified", qualified], ["Qualified rate %", rate], ["Won deals", won], ["Won value", wonValue], ["Average first response (seconds)", response ?? ""],
    ...funnel.map((row) => [`Reached stage · ${row.label}`, row.count]), ...(finding ? [[finding.title, finding.text]] : []),
    ...sources.map((row) => [`Source · ${row.label}`, `${row.leads} leads`, `${percent(row.qualified, row.leads)}% qualified`, `${row.won} won`]),
    ...(roles || []).map((row) => [`AI role · ${roleName(row.role)}`, `${row.planned} planned`, `${row.done} done`, `${row.skipped} skipped`, `${row.failed} failed`, `${row.calls_placed} calls`, `${row.calls_answered} answered`, `${row.emails_sent} emails`]),
    ["AI calls placed", calls.calls_attempted || 0], ["Answered", calls.connected || 0], ["No answer", calls.no_answer || 0], ["Busy", calls.busy || 0], ["Failed", calls.failed || 0], ["Full conversations", calls.completed_conversations || 0],
    ["Average call (seconds)", calls.average_duration_seconds ?? ""],
    ["Leads arrived", reach.total_leads || 0], ["Leads that could be called", reach.eligible_leads || 0], ["Leads called", reach.leads_attempted || 0],
    ["AI results", decided.ai_results || 0], ["AI results that reached a decision", decided.completed || 0], ["AI decisions %", decided.ai_results ? decided.completion_rate ?? "" : ""],
    ["Reviewed correct", reviews.correct || 0], ["Reviewed incorrect", reviews.incorrect || 0], ["Not reviewed", reviews.not_reviewed || 0], ["AI accuracy %", enough ? reviews.accuracy ?? "" : ""],
    ...outcomes.map((row) => [`Outcome · ${row.text}`, row.count, `${percent(row.count, leads)}%`]),
    ...(byProfile || []).map((row) => [`Profile · ${row.name}`, `${row.leads} leads`, `${row.calls} calls`, `${row.qualified} qualified`, `${row.disqualified} not a fit`]),
    ...bars.map((bar) => [`Trend · ${grouping} · ${bar.id}`, `${bar.leads} new leads`, `${bar.won} of them won`])]);

  return <div className="sm ld rp">
    <header className="ld-head"><div><h1>Reports</h1><p>How leads move over time and where they stall. Today’s numbers are on Home.</p></div>
      <div className="ld-head-actions"><button type="button" className="ld-btn" data-size="lg" disabled={!data} onClick={download}>Export</button></div></header>
    <div className="rp-toolbar">
      <div role="tablist" aria-label="Period" className="ld-tabs">{[["month", "This month"], ["quarter", "Last 3 months"], ["year", "This year"], ["custom", "Custom"]].map(([key, text]) =>
        <button key={key} role="tab" type="button" aria-selected={period === key} onClick={() => setPeriod(key)}>{text}</button>)}</div>
      <div className="rp-pickers">
        {period === "custom" && <><label className="rp-pick"><span>From</span><input type="date" value={custom.from} max={today} onChange={(event) => pick("from", event.target.value)} /></label>
          <label className="rp-pick"><span>To</span><input type="date" value={custom.to} max={today} onChange={(event) => pick("to", event.target.value)} /></label></>}
        <label className="rp-pick"><span>Stage</span><select value={stage} onChange={(event) => setStage(event.target.value)}><option value="">All stages</option>
          {states.map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></label>
      </div>
    </div>
    {people.length > 0 && <div role="tablist" aria-label="Who" className="ld-tabs">{[{ id: "", name: "Whole team" }, ...people].map((person) =>
      <button key={person.id || "all"} role="tab" type="button" aria-selected={agent === person.id} title={person.name} onClick={() => setAgent(person.id)}>{person.id ? person.name.trim().split(/\s+/)[0] : person.name}</button>)}</div>}
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {stage && <p className="ld-muted rp-line">Showing leads now in {stageName}. AI work by role still covers every lead.</p>}
    <div className="cu-stats">
      <div><p>LEADS {label.toUpperCase()}</p><p>{data ? leads : "…"}</p>{change != null ? <p className="rp-delta" data-up={change > 0 || undefined}>{delta(change, `${Math.abs(change)}%`, versus)}</p>
        : data && <p className="rp-delta">No leads in {versus} to compare</p>}</div>
      <div><p>AVG FIRST RESPONSE</p><p>{data ? duration(response) : "…"}</p><p className="rp-delta" data-up={(response != null && responseBefore != null && response < responseBefore) || undefined}>{response == null ? "No lead was called in this period"
        : responseBefore == null ? `From ${data.sales.first_response_sample} lead${data.sales.first_response_sample === 1 ? "" : "s"} called`
        : duration(response) === duration(responseBefore) ? `Same as ${versus}` : `${response < responseBefore ? "Faster" : "Slower"} than ${duration(responseBefore)} in ${versus}`}</p></div>
      <div><p>QUALIFIED RATE</p><p>{data ? `${rate}%` : "…"}</p>{before && beforeLeads > 0 ? <p className="rp-delta" data-up={rate > beforeRate || undefined}>{delta(rate - beforeRate, `${Math.abs(rate - beforeRate)} pts`, versus)}</p>
        : data && <p className="rp-delta">{qualified} of {leads} lead{leads === 1 ? "" : "s"} qualified</p>}</div>
      <div><p>WON</p><p>{data ? (wonValue ? shortMoney(wonValue, ws.currency || "INR") : won) : "…"}</p>{data && <p className="rp-delta">{wonValue ? `${won} deal${won === 1 ? "" : "s"} won` : `${won === 1 ? "Deal" : "Deals"} won · no value recorded`}</p>}</div>
    </div>
    <div className="fu-split rp-even">
      <section className="fu-card"><h2>Reached this stage · {period === "custom" ? rangeLabel(range.start, range.end) : { month: new Date().toLocaleDateString("en-GB", { month: "long" }), quarter: "last 3 months", year: String(new Date().getFullYear()) }[period]}</h2>
        {!data ? <Waiting rows={6} /> : <div className="rp-funnel">{funnel.map((row) => <div key={row.key}><span>{row.label}</span><span className="rp-bar"><span style={{ width: `${Math.round((row.count / top) * 100)}%` }} /></span><span>{row.count}</span></div>)}</div>}
        <p className="ld-muted rp-foot">Leads created in this period. Each row counts the leads now in that stage or a later one, so a won lead is counted in every row. Lost leads are left out.</p></section>
      <div className="fu-side">
        {finding && <section className="fu-card rp-find"><h2>{finding.title}</h2><p>{finding.text}</p></section>}
        <section className="fu-card"><h2>By source</h2>{!data ? <Waiting rows={5} height={30} /> : !sources.length ? <p className="ld-muted">No leads in this period.</p>
          : <table className="rp-table rp-sources"><thead><tr><th scope="col">Source</th><th scope="col">Leads</th><th scope="col">Qualified</th><th scope="col">Won</th></tr></thead>
            <tbody>{sources.map((row) => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.leads}</td><td>{percent(row.qualified, row.leads)}%</td><td>{row.won}</td></tr>)}</tbody></table>}</section>
      </div>
    </div>
    <div className="rp-two rp-even">
      <section className="fu-card" aria-label="Lead reach"><div className="rp-card-head"><h2>Lead reach</h2></div>
        <p className="ld-muted rp-line">How many leads from this period could be called, and how many were.</p>
        {!data ? <Waiting rows={3} /> : <Bars rows={[["Leads arrived", reach.total_leads || 0], ["Could be called", reach.eligible_leads || 0], ["Were called", reach.leads_attempted || 0]]} />}
        <p className="ld-muted rp-foot">A lead can be called when it has a phone number and is not marked do-not-call or junk. Calling hours, retry limits and the voice agent still apply.</p></section>
      <section className="fu-card" aria-label="Calling funnel and outcomes"><div className="rp-card-head"><h2>Calling funnel &amp; outcomes</h2></div>
        <p className="ld-muted rp-line">What happened to the AI calls placed in this period.</p>
        {!data ? <Waiting rows={4} /> : <Bars rows={[["Calls placed", calls.calls_attempted || 0], ["Answered", calls.connected || 0], ["Full conversations", calls.completed_conversations || 0],
          ["No answer", calls.no_answer || 0, "muted"], ["Busy", calls.busy || 0, "muted"], ["Failed", calls.failed || 0, "warn"]]} />}
        <p className="ld-muted rp-foot">{calls.calls_attempted ? "A retry counts as a separate call. Full conversations are answered calls that ran to the end." : "No AI calls in this period."}</p></section>
    </div>
    <div className="rp-two rp-even">
      {!agent && <section className="fu-card" aria-label="By agent role"><div className="rp-card-head"><h2>By agent role</h2><Link to={`${base}/agents`}>AI crew</Link></div>
        {!roles ? <Waiting rows={5} height={30} /> : !roles.length ? <p className="ld-muted">The AI planned no work and placed no calls in this period.</p>
          : <div className="rp-chart-scroll"><table className="rp-table rp-sources rp-roles"><thead><tr><th scope="col">Role</th><th scope="col">Planned</th><th scope="col">Done</th><th scope="col">Skipped</th><th scope="col">Calls answered</th><th scope="col">Emails sent</th></tr></thead>
            <tbody>{roles.map((row) => <tr key={row.role}><th scope="row">{roleName(row.role)}</th><td>{row.planned}</td><td>{row.done}</td><td>{row.skipped}</td>
              <td>{row.calls_placed ? `${row.calls_answered} of ${row.calls_placed}` : "–"}</td><td>{row.emails_sent || "–"}</td></tr>)}</tbody></table></div>}
        <p className="ld-muted rp-foot">Counted by the day the work was planned or the call was placed. All calls are placed by the one calling agent; a role is the stage it is working and the instructions it follows. Calls placed outside a plan, such as the automatic first call to a new lead, are counted under First call.</p></section>}
      <section className="fu-card" aria-label="Qualification and calls"><div className="rp-card-head"><h2>Qualification and calls</h2><Link to={`${base}/agents/qualification`}>Qualification</Link></div>
        {!data ? <Waiting rows={4} height={64} /> : <>
          <div className="rp-tiles">
            <div><p>CALLS PLACED</p><p>{calls.calls_attempted || 0}</p><p>{calls.calls_attempted ? `${calls.connected || 0} answered · ${answered}%` : "No AI calls in this period"}</p></div>
            <div><p>AVG CALL</p><p>{calls.average_duration_seconds == null ? "—" : duration(calls.average_duration_seconds)}</p><p>{calls.completed_conversations || 0} full conversation{calls.completed_conversations === 1 ? "" : "s"}</p></div>
            <div><p>AI DECISIONS</p><p>{decided.ai_results ? `${decided.completion_rate ?? percent(decided.completed || 0, decided.ai_results)}%` : "—"}</p><p>{decided.ai_results ? `${decided.completed || 0} of ${decided.ai_results} assessed lead${decided.ai_results === 1 ? "" : "s"} decided` : "No AI results in this period"}</p></div>
            <div><p>AI ACCURACY</p><p>{enough && reviews.accuracy != null ? `${reviews.accuracy}%` : "—"}</p><p>{!reviews.reviewed ? "No results reviewed yet" : enough ? `${reviews.correct || 0} correct of ${reviews.reviewed} you reviewed` : `Not enough reviewed yet (${reviews.reviewed})`}</p></div>
          </div>
          {leads > 0 && <table className="rp-table rp-sources"><thead><tr><th scope="col">Outcome</th><th scope="col">Leads</th><th scope="col">Share</th></tr></thead>
            <tbody>{outcomes.map((row) => <tr key={row.key}><th scope="row">{row.text}</th><td>{row.count}</td><td>{percent(row.count, leads)}%</td></tr>)}</tbody></table>}
        </>}
        {byProfile?.length > 0 && <><h3 className="rp-sub">By qualification profile</h3>
          <div className="rp-chart-scroll"><table className="rp-table rp-sources rp-profiles"><thead><tr><th scope="col">Profile</th><th scope="col">Leads</th><th scope="col">AI calls</th><th scope="col">Qualified</th><th scope="col">Not a fit</th></tr></thead>
            <tbody>{byProfile.map((row) => <tr key={row.id}><th scope="row">{row.name}</th><td>{row.leads}</td><td>{row.calls}</td><td>{row.qualified}</td><td>{row.disqualified}</td></tr>)}</tbody></table></div></>}
        <p className="ld-muted rp-foot">Each lead created in this period is counted once, by its latest saved result. A retry counts as a separate call. Test leads and deleted leads are left out.</p></section>
    </div>
    <section className="fu-card rp-quality" aria-label="AI qualification quality"><div className="rp-card-head"><h2>AI qualification quality</h2></div>
      <p className="ld-muted rp-line">Results you reviewed in a lead’s Qualification tab.</p>
      {!data ? <Waiting rows={3} /> : <div className="rp-quality-body">
        <div className="rp-quality-score"><p>ACCURACY</p><p>{enough && reviews.accuracy != null ? `${reviews.accuracy}%` : "—"}</p><p>{enough ? "correct ÷ (correct + incorrect)" : reviews.reviewed ? "Not enough reviewed yet" : "No results reviewed yet"}</p></div>
        <div className="rp-quality-rows">{[["correct", "Correct"], ["incorrect", "Incorrect"], ["not_reviewed", "Not reviewed"]].map(([key, text]) => {
          const total = (reviews.correct || 0) + (reviews.incorrect || 0) + (reviews.not_reviewed || 0);
          return <div key={key} data-kind={key}><span><i />{text}</span><span className="rp-bar"><span style={{ width: `${percent(reviews[key] || 0, total)}%` }} /></span><b>{reviews[key] || 0}</b></div>; })}</div>
      </div>}
      <p className="ld-muted rp-foot">Not reviewed results are left out of accuracy. When the AI changes a result after your review, it counts as not reviewed again. With fewer than {ENOUGH_REVIEWED} reviewed results the accuracy reads “Not enough reviewed yet”.</p></section>
    <section className="fu-card" aria-label="Trend"><div className="rp-card-head"><h2>{{ month: "Monthly", week: "Weekly", day: "Daily" }[grouping]} trend</h2>
      <div role="tablist" aria-label="Chart grouping" className="ld-tabs">{[["month", "Month"], ["week", "Week"], ["day", "Day"]].map(([key, text]) => <button key={key} role="tab" type="button" aria-selected={grouping === key} onClick={() => setGrouping(key)}>{text}</button>)}</div></div>
      <p className="rp-legend"><span><i data-kind="leads" />New leads</span><span><i data-kind="pay" />Of those, won so far (own scale)</span><span>{TREND[grouping]}</span></p>
      {!trend ? <Waiting chart={230} /> : quiet ? <p className="ld-muted rp-empty">No new leads in the {TREND[grouping].toLowerCase()}.</p>
        : <div className="rp-chart-scroll"><div className="rp-chart" data-dense={grouping === "day" || undefined} role="img" aria-label={`New leads and how many of them were won, ${TREND[grouping].toLowerCase()}: ${bars.map((bar) => `${bar.label} ${bar.leads} leads ${bar.won} won`).join(", ")}`}>
          {bars.map((bar) => <div key={bar.id} title={`${bar.id}: ${bar.leads} new lead${bar.leads === 1 ? "" : "s"}, ${bar.won} won`}><span>{grouping === "day" ? bar.leads || "" : `${bar.leads} · ${bar.won}`}</span>
            <div><i data-kind="leads" style={{ height: `${Math.round((bar.leads / topLeads) * 170)}px` }} /><i data-kind="pay" style={{ height: `${Math.round((bar.won / topWon) * 110)}px` }} /></div></div>)}</div>
          <div className="rp-chart-x" data-dense={grouping === "day" || undefined} aria-hidden="true">{bars.map((bar) => <span key={bar.id}>{bar.label}</span>)}</div></div>}
      <p className="ld-muted rp-foot">Leads are placed on the day they arrived. “Won” counts the leads from that {grouping} that have been won since, not the deals closed in it.</p>
    </section>
  </div>;
}
