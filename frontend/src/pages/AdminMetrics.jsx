import { useState } from "react";
import { Loader2 } from "lucide-react";
import AdminLayout, { useAdminData } from "../components/AdminLayout";
import "../styles/salesmars.css";
import "./AdminPricing.css";
import "./AdminMetrics.css";

const PERIODS = [[7, "7 days"], [30, "30 days"], [90, "90 days"], [0, "Since launch"]];
const pct = (value) => (value == null ? "—" : `${value}%`);
const minutes = (value) => (value == null ? "—" : value >= 2880 ? `${Math.round(value / 1440)} days` : value >= 120 ? `${Math.round(value / 60)} h` : `${value} min`);
const REGION_NAMES = typeof Intl !== "undefined" && Intl.DisplayNames ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
const countryName = (code) => { if (code === "UNKNOWN") return "Not known"; try { return REGION_NAMES?.of(code) || code; } catch { return code; } };
const dayLabel = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Change against the period before, e.g. "↑ 9 pts vs the 30 days before". lowerIsBetter flips the colour. */
function Delta({ now, before, unit, days, lowerIsBetter }) {
  if (!days) return <span className="ax-delta" data-tone="none">All time, nothing to compare with</span>;
  if (now == null || before == null) return <span className="ax-delta" data-tone="none">No earlier figure to compare with</span>;
  const change = unit === "%" ? (before ? Math.round(((now - before) / before) * 100) : null) : Math.round((now - before) * 10) / 10;
  if (change == null) return <span className="ax-delta" data-tone="none">No earlier figure to compare with</span>;
  const good = change === 0 || (lowerIsBetter ? change < 0 : change > 0);
  return <span className="ax-delta" data-tone={good ? "up" : "down"}>{change > 0 ? "↑" : change < 0 ? "↓" : "→"} {Math.abs(change)}{unit === "%" ? "%" : ` ${unit}`} <span>vs the {days} days before</span></span>;
}

function Kpi({ label, value, unit, what, foot, star, children }) {
  return <div className="ax-kpi" data-star={star || undefined}><p>{label}</p><div><b>{value}</b><span>{unit}</span></div>{children}<p className="ax-what">{what}</p><p className="ax-foot">{foot}</p></div>;
}

function Chart({ series }) {
  const top = Math.max(4, ...series.map((point) => point.active));
  const x = (index) => 20 + (720 * index) / Math.max(1, series.length - 1);
  const y = (value) => 180 - (160 * value) / top;
  const line = (key) => series.map((point, index) => `${Math.round(x(index))},${Math.round(y(point[key]))}`).join(" ");
  const last = series[series.length - 1];
  const marks = [0, Math.floor((series.length - 1) / 4), Math.floor((series.length - 1) / 2), Math.floor((3 * (series.length - 1)) / 4), series.length - 1];
  return <svg viewBox="0 0 760 204" width="100%" role="img" aria-label={`Daily active teams over ${series.length} days: ${series[0].active} at the start, ${last.active} today`}>
    {[0, top / 2, top].map((value) => <g key={value}><line x1="20" x2="740" y1={y(value)} y2={y(value)} stroke="#2C1B15" /><text x="0" y={y(value) + 4} fill="#817268" fontSize="10">{Math.round(value)}</text></g>)}
    {[...new Set(marks)].map((index) => <text key={index} x={x(index)} y="200" fill="#817268" fontSize="10" textAnchor="middle">{dayLabel(series[index].day)}</text>)}
    <path d={`M20,180 L${line("active").replace(/ /g, " L")} L740,180 Z`} fill="rgba(255,90,31,0.12)" />
    <polyline points={line("active")} fill="none" stroke="#FF5A1F" strokeWidth="2.5" strokeLinejoin="round" />
    <polyline points={line("average")} fill="none" stroke="#FF9A30" strokeWidth="2" strokeDasharray="5 4" />
    <circle cx="740" cy={y(last.active)} r="5" fill="#FF5A1F" stroke="#100806" strokeWidth="2" />
    <text x="732" y={Math.max(14, y(last.active) - 10)} fill="#F5F0E8" fontSize="12" fontWeight="600" textAnchor="end">{last.active} today</text>
  </svg>;
}

function download(data) {
  const now = data.current;
  const lines = [["Metric", "Value"], ["As of", data.as_of], ["Period (days, 0 = since launch)", data.days], ["Workspaces counted", data.workspaces], ["New workspaces", now.new_workspaces],
    ["Time to first value (median minutes)", now.time_to_value], ["Activation rate %", now.activation], ["Daily active teams (average)", now.daily_active], ["Monthly active teams", now.monthly_active],
    ["Members active per team (average per day)", now.members_per_team], ["Use from a phone %", now.phone_share], ["Activity log started", data.log_since], ["AI action acceptance %", now.acceptance], ["Follow-ups done by due date %", now.tasks_done], ["Week 1 retention %", now.week1], ["Week 4 retention %", now.week4], ["Qualified leads by AI", now.qualified],
    [], ["Funnel step", "People"], ...data.funnel.map((step) => [step.label, step.count]),
    [], ["Cohort (week of)", "Sign-ups", "Week 0", "Week 1", "Week 2", "Week 3", "Week 4"], ...data.cohorts.map((row) => [row.week, row.signups, ...row.weeks]),
    [], ["Day", "Active teams", "7-day average"], ...data.series.map((point) => [point.day, point.active, point.average])];
  const text = lines.map((line) => line.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); link.download = `salesmars-metrics-${data.as_of.slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(link.href);
}

export default function AdminMetrics() {
  const [days, setDays] = useState(30);
  const [plan, setPlan] = useState("");
  const [company, setCompany] = useState("");
  const [excludeTest, setExcludeTest] = useState(true);
  const [country, setCountry] = useState("");
  const [cohort, setCohort] = useState("workspaces");
  const [data, error] = useAdminData("/admin/metrics", { days, plan, company, country, cohort, exclude_test: excludeTest });
  const now = data?.current;
  const before = data?.previous;
  const cmp = (key, unit, lowerIsBetter) => <Delta now={now[key]} before={before?.[key]} unit={unit} days={data.days} lowerIsBetter={lowerIsBetter} />;
  const period = data?.days ? `last ${data.days} days` : "since launch";
  const drop = data ? data.funnel.slice(1).map((step, index) => ({ step, lost: data.funnel[index].count - step.count })).sort((a, b) => b.lost - a.lost)[0] : null;

  return <AdminLayout current="Product metrics" title={<span className="ax-title">Product metrics<span className="ax-live">Live data</span></span>}
    subtitle={data ? `How teams use SalesMars and whether they come back. Counted from the database just now · ${new Date(data.as_of).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "How teams use SalesMars and whether they come back."}
    actions={<><button type="button" className="al-btn" disabled={!data} onClick={() => download(data)}>Download CSV</button><button type="button" className="al-btn" data-kind="primary" disabled={!data} onClick={() => window.print()}>Export investor snapshot (PDF)</button></>}>
    <div className="ax-bar">
      <div role="group" aria-label="Period">{PERIODS.map(([value, label]) => <button key={value} type="button" className="ax-tab" aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>)}</div>
      <div>
        <select className="ax-tab" aria-label="Plan" value={plan} onChange={(event) => setPlan(event.target.value)}><option value="">Plan: All</option><option value="free">Plan: Free</option><option value="growth">Plan: Growth</option><option value="growth_pro">Plan: Growth Pro</option></select>
        <select className="ax-tab" aria-label="Company type" value={company} onChange={(event) => setCompany(event.target.value)}><option value="">Company type: All</option><option value="agency">Company type: Agency</option><option value="real_estate">Company type: Real estate</option><option value="other">Company type: Other</option></select>
        <select className="ax-tab" aria-label="Country" value={country} onChange={(event) => setCountry(event.target.value)}><option value="">Country: All</option>
          {(data?.countries || []).map((row) => <option key={row.code} value={row.code}>{`Country: ${countryName(row.code)} (${row.workspaces})`}</option>)}
          {country && !(data?.countries || []).some((row) => row.code === country) && <option value={country}>{`Country: ${countryName(country)}`}</option>}</select>
        <button type="button" className="ax-tab" aria-pressed={excludeTest} onClick={() => setExcludeTest(!excludeTest)}>Exclude Arevei test workspaces{excludeTest ? " ✓" : ""}</button>
      </div>
    </div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!data && !error && <p className="ad-info"><Loader2 size={16} className="sm-spin" /> Counting…</p>}
    {data && <>
      <div className="ax-kpis">
        <Kpi label="TIME TO FIRST VALUE" value={minutes(now.time_to_value)} unit="median" what="Sign-up → first AI call that was answered (the trial agent counts)." foot={`From ${now.time_to_value_sample} new workspace${now.time_to_value_sample === 1 ? "" : "s"} · Goal: under 30 min`}>{cmp("time_to_value", "min", true)}</Kpi>
        <Kpi label="ACTIVATION RATE" value={pct(now.activation)} unit="of new workspaces" what="Workspaces with an answered AI call and 5+ leads within 7 days of being created." foot={`${now.new_workspaces} new workspace${now.new_workspaces === 1 ? "" : "s"} · Goal: 50%`}>{cmp("activation", "pts")}</Kpi>
        <Kpi label="DAILY ACTIVE TEAMS" value={now.daily_active} unit={`avg. per day · ${pct(now.stickiness)} of monthly`} what="Workspaces where someone did a key action that day (approve, finish a follow-up, chat with AI Manager)." foot={`DAU/MAU: ${pct(now.stickiness)}`}>{cmp("daily_active", "%")}</Kpi>
        <Kpi label="AI ACTION ACCEPTANCE" value={pct(now.acceptance)} unit="of AI suggestions" what="Plan actions the owner approved ÷ actions approved or removed from the plan." foot={`${now.decided.toLocaleString()} decided`}>{cmp("acceptance", "pts")}</Kpi>
        <Kpi label="TASK COMPLETION RATE" value={pct(now.tasks_done)} unit="done by due date" what="Follow-ups marked done by their due date ÷ follow-ups due in the period." foot={`${now.tasks_due.toLocaleString()} follow-ups due`}>{cmp("tasks_done", "pts")}</Kpi>
        <Kpi label="WEEK 1 RETENTION" value={pct(now.week1)} unit="of new workspaces active in week 1" what="Share of new workspaces with a key action 7–13 days after they were created." foot={`Paid: ${pct(now.week1_paid)} · Free: ${pct(now.week1_free)}`}>{cmp("week1", "pts")}</Kpi>
        <Kpi label="WEEK 4 RETENTION" value={pct(now.week4)} unit="of new workspaces active in week 4" what="Share of new workspaces with a key action 28–34 days after they were created." foot={`Paid: ${pct(now.week4_paid)} · Free: ${pct(now.week4_free)}`}>{cmp("week4", "pts")}</Kpi>
        <Kpi star label="NORTH STAR · QUALIFIED LEADS BY AI" value={now.qualified.toLocaleString()} unit={period} what="Leads an AI call qualified, across all workspaces. The one number that says customers get value." foot={now.qualified_per_active == null ? "No active workspace yet" : `≈ ${now.qualified_per_active} per active workspace`}>{cmp("qualified", "%")}</Kpi>
      </div>

      <div className="ax-two">
        <section className="ax-card"><div className="ax-card-head"><div><h2>Daily active teams</h2><p>Last {data.series.length} days</p></div>
          <div className="ax-legend"><span><i />Active teams</span><span><i data-dash />7-day average</span></div></div>
          <Chart series={data.series} />
          <div className="ax-three"><div><span>Monthly active teams</span><b>{now.monthly_active}</b></div><div><span>Workspaces counted</span><b>{data.workspaces}</b></div><div><span>Arevei test workspaces hidden</span><b>{data.hidden_team_workspaces}</b></div>
            <div><span>Members active per team</span><b>{now.members_per_team ?? "—"}</b></div><div><span>Use from a phone</span><b>{pct(now.phone_share)}</b></div><div><span>Activity log started</span><b>{data.log_since ? dayLabel(data.log_since) : "Not yet"}</b></div></div>
          <p className="ax-what" style={{ margin: 0, fontSize: 12, color: "var(--sm-text-secondary)" }}>{data.log_since ? `Since ${dayLabel(data.log_since)} every signed-in visit is logged once an hour per person, so active teams, members per team and phone share are exact from that day on. Earlier days still count key actions only.` : "The activity log has no rows yet. Until it does, active teams count key actions only and the member and phone figures stay empty."}</p></section>
        <section className="ax-card"><div><h2>Activation funnel</h2><p>People who signed up {period} · quick start steps</p></div>
          {data.funnel.map((step, index) => { const first = data.funnel[0].count; const lost = index ? data.funnel[index - 1].count - step.count : 0; return <div key={step.label} className="ax-step">
            <span>{step.label}<span>{step.note}</span></span><div><div style={{ width: `${first ? Math.round((step.count / first) * 100) : 0}%` }} /></div>
            <span><b>{step.count}</b> <span>{first ? Math.round((step.count / first) * 100) : 0}%</span>{lost > 0 && <> <i>−{lost}</i></>}</span></div>; })}
          {drop && drop.lost > 0 ? <p className="ax-note"><b>Biggest drop: {drop.step.label.toLowerCase()} (−{drop.lost}).</b> This is the step to make easier first.</p> : <p className="ax-note">No drop between steps in this period.</p>}</section>
      </div>

      <div className="ax-two">
        <section className="ax-card"><div className="ax-card-head"><div><h2>Weekly retention by sign-up cohort</h2><p>{(data.cohort_unit || "workspaces") === "users" ? "% of the people who signed up each week that used the app in week N" : "% of the workspaces created each week that did a key action in week N"}</p></div>
          <div className="ax-seg" role="group" aria-label="Cohort unit">{[["workspaces", "Workspaces"], ["users", "Users"]].map(([value, label]) => <button key={value} type="button" className="ax-tab" aria-pressed={cohort === value} onClick={() => setCohort(value)}>{label}</button>)}</div></div>
          <div className="ax-scroll"><table className="ax-cohort"><thead><tr><th scope="col">Cohort (week of)</th><th scope="col">Sign-ups</th>{[0, 1, 2, 3, 4].map((week) => <th key={week} scope="col" data-key={week === 1 || week === 4 || undefined}>Week {week}</th>)}</tr></thead>
            <tbody>{data.cohorts.map((row) => <tr key={row.week}><th scope="row">{dayLabel(row.week)}</th><td>{row.signups}</td>
              {row.weeks.map((value, week) => <td key={week}><div className="ax-cell" style={value == null ? undefined : { background: `rgba(255,90,31,${(0.12 + 0.78 * (value / 100)).toFixed(2)})`, color: value >= 55 ? "#100806" : "#F5F0E8" }}>{value == null ? "" : `${value}%`}</div></td>)}</tr>)}</tbody></table></div>
          <p className="ax-what" style={{ margin: 0, fontSize: 13, color: "var(--sm-text-secondary)" }}>An empty cell means that week has not finished yet, or nobody signed up that week.{(data.cohort_unit || "workspaces") === "users" && ` A person’s use is counted from the activity log${data.log_since ? `, which started on ${dayLabel(data.log_since)}` : ", which has no rows yet"}; weeks before it stay empty.`}</p></section>
        <section className="ax-card"><div><h2>AI action acceptance by type</h2><p>Approved, of approved or removed · {period}</p></div>
          {now.by_kind.length === 0 ? <p className="ax-note">No plan action was approved or removed in this period.</p> : <div className="ax-bars">{now.by_kind.map((row) => { const value = Math.round((row.approved / row.decided) * 100); return <div key={row.kind}>
            <div><span>{row.label}</span><span><b>{value}%</b> <span>of {row.decided.toLocaleString()}</span></span></div><div><div style={{ width: `${value}%` }} /></div></div>; })}</div>}
          <div className="ax-three" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}><div><span>Approved</span><b>{pct(now.acceptance)}</b></div><div><span>Removed from the plan</span><b>{now.acceptance == null ? "—" : `${100 - now.acceptance}%`}</b></div></div></section>
      </div>

      <section className="ax-wide"><div><h2>By plan and company type</h2><p>“—” means there is nothing to count for that group in this period.</p></div>
        <div className="ax-scroll"><table><thead><tr><th scope="col">Segment</th><th scope="col">Active teams</th><th scope="col">Time to value</th><th scope="col">AI acceptance</th><th scope="col">Tasks done</th><th scope="col">Week 1</th><th scope="col">Week 4</th></tr></thead>
          <tbody>{data.segments.map((row) => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.active} <small style={{ display: "inline" }}>of {row.workspaces}</small></td><td>{minutes(row.time_to_value)}</td><td>{pct(row.acceptance)}</td><td>{pct(row.tasks_done)}</td><td>{pct(row.week1)}</td><td>{pct(row.week4)}</td></tr>)}</tbody></table></div>
        {data.segments.length === 0 && <p className="ax-empty">No workspace matches these filters.</p>}</section>

      <section className="ax-card"><div><h2>Where the numbers come from</h2><p>Every figure above is counted from rows the app stores today. Nothing is estimated.</p></div>
        <div className="ax-sources"><div><p>COUNTED TODAY</p><ul>
          <li><code>users, workspaces, account_plans</code><span>sign-ups, cohorts, plan and company type</span></li>
          <li><code>plivo_call_sessions</code><span>first answered AI call → time to first value, activation, qualified leads (north star)</span></li>
          <li><code>tasks (follow-ups: due date, done)</code><span>task completion rate</span></li>
          <li><code>ai_ops_actions (approved / removed)</code><span>AI action acceptance</span></li>
          <li><code>manager_runs, follow-up timeline, plan approvals</code><span>key actions → daily active teams and retention</span></li>
          <li><code>activity_events (one row per person, per hour)</code><span>signed-in use and device → active teams, retention, members per team, phone share. Only from the day the log started.</span></li>
          <li><code>billing country, visit country, timezone</code><span>country filter: the billing country given at checkout, else the country the owner’s visits come from (logged from now on), else India when the saved timezone is India’s. The rest show as “Not known”.</span></li>
          <li><code>onboarding_steps</code><span>when each quick start step was first reached → activation funnel. Sign-ups from before the log use the saved quick start position instead.</span></li></ul></div>
          <div><p>NOT STORED YET, SO NOT SHOWN</p><ul>
            <li><code>ai_ops_actions.edited</code><span>“edited, then approved” cannot be told apart from plain approved</span></li>
            <li><code>stage changes and bulk updates by AI</code><span>not recorded as proposals, so they are not in acceptance</span></li></ul></div></div>
        <p className="ax-what" style={{ margin: 0, fontSize: 12, color: "var(--sm-text-secondary)" }}>Key action = approve an AI action, create or finish a follow-up, or message AI Manager. Opening the app alone doesn’t count, so “active” means real work.</p></section>
    </>}
  </AdminLayout>;
}
