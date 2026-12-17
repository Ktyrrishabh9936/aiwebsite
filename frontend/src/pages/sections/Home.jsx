import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { inputToUtc } from "../../lib/timezone";
import { useAuth } from "../../context/AuthContext";
import useLiveRefresh from "../../hooks/useLiveRefresh";
import Modal from "../../components/Modal";
import { shortMoney } from "./Customers";
import { HomeAlerts, HomeBusiness, HomeCatalog, HomeChartsWaiting, HomeHero, HomeInsights, HomeSetup, MONTHS } from "./home/HomeParts";
import { Bone } from "../../components/Skeleton";
import "../../styles/salesmars.css";
import "./Home.css";

// The chart library loads after the page shows; the waiting cards hold its place.
const HomeCharts = lazy(() => import("./home/HomeCharts"));

// The add-lead form lives with Leads; it is fetched only when the button is pressed.
const AddLead = lazy(() => import("./Leads").then((module) => ({ default: module.AddLead })));

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const number = (value) => Number(String(value ?? "0").replace(/,/g, "")) || 0;
const dayKey = (value, zone) => new Date(value).toLocaleDateString("en-CA", { timeZone: zone });
const title = (text) => String(text || "").replace(/[_-]+/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());
/** "6 Dec" for a payment date; a date-only value is a calendar day, so it is not shifted by the timezone. */
const payDay = (value) => { const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value); return `${date.getDate()} ${MONTHS[date.getMonth()]}`; };
// The pipeline card shows the five design stages when the workspace has them, whatever else it added.
const PIPELINE = [/^new$/i, /qualified/i, /meeting/i, /proposal/i, /^won$|customer/i];
const ROLE = { first_call: "First call", follow_up: "Follow-up", proposal: "Proposal", customer_care: "Customer care", custom: "Custom role" };
const CHANNEL = { call: "Call", email: "Email", task: "Task for you" };
const LEAD_PLAN_MODE = { review: "Lead plans wait for your approval", auto: "Lead plans run on their own", off: "Lead plans are off" };

export function pipelineStages(states) {
  const open = states.filter((state) => state.key !== "lost");
  const found = PIPELINE.map((pattern) => open.find((state) => pattern.test(state.key))).filter(Boolean);
  return found.length >= 3 ? [...new Set(found)] : open.slice(0, 5);
}

/** "Email in 1 h, then call in 28 h": a lead plan's steps in one line. */
export function planSteps(plan) {
  return (plan.steps || []).map((step) => {
    const hours = Number(step.after_hours || 0);
    const when = hours <= 0 ? "now" : hours < 48 ? `in ${Math.round(hours)} h` : `in ${Math.round(hours / 24)} days`;
    return `${CHANNEL[step.channel] || "Step"} ${when}`;
  }).join(" → ");
}

function Row({ kind, tone, name, text, children }) {
  return <li className="hm-need" data-tone={tone}>
    <span className="hm-tag">{kind}</span>
    <div className="hm-need-body"><p>{name}</p>{text && <p>{text}</p>}</div>
    <div className="hm-need-actions">{children}</div>
  </li>;
}

export default function Home() {
  const { ws, shell } = useOutletContext();
  const { user } = useAuth();
  const base = `/app/w/${ws.id}`;
  const owner = !ws.access_role || ws.access_role === "owner";
  const currency = ws.currency || "INR";
  const money = useCallback((value) => shortMoney(value, currency), [currency]);
  const full = (value) => new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(number(value));
  const [plan, setPlan] = useState(null);
  const [summary, setSummary] = useState(null);
  const [settings, setSettings] = useState({ states: [], fields: [] });
  const [busy, setBusy] = useState("");
  const [dialog, setDialog] = useState(null);   // { kind: "time" | "decline" | "answer" | "add", item }
  const [form, setForm] = useState({});
  const [openSteps, setOpenSteps] = useState([]);
  // First-time view: a required set-up step is open, so only the set-up card is live and the rest is dimmed.
  const [focus, setFocus] = useState(false);
  const zone = plan?.settings?.timezone || shell?.zone || "UTC";
  const analytics = shell?.analytics || null;

  const load = useCallback(() => {
    cachedGet(`/workspaces/${ws.id}/home-summary`, undefined, (data) => setSummary(data)).catch(() => {});
    return cachedGet(`/workspaces/${ws.id}/ai-ops/today`, undefined, (data) => setPlan(data)).catch(() => setPlan((current) => current || { actions: [], meetings: [], lead_plans: [] }));
  }, [ws.id]);
  useEffect(() => { load(); }, [load]);
  // While the AI is writing the plan or a call is under way, look again soon (3s, 5s, 10s, 30s, then each minute).
  // Otherwise every 5 minutes at most, and at once when a follow-up or an AI Manager save changes something.
  const homeBusy = ["strategy", "ready"].includes(plan?.run?.status) || (plan?.actions || []).some((action) => action.status === "in_progress");
  useLiveRefresh(load, { busy: homeBusy, idleMs: 300000, events: ["arevei:manager-changed", "arevei:follow-up-changed"] });
  useEffect(() => { cachedGet(`/workspaces/${ws.id}/crm/settings`, undefined, (data) => setSettings({ states: data.states || [], fields: data.fields || [] })).catch(() => {}); }, [ws.id]);

  const time = useCallback((value) => (value ? new Date(value).toLocaleTimeString("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }) : ""), [zone]);
  const today = dayKey(new Date(), zone);
  const when = useCallback((value) => (dayKey(value, zone) === today ? time(value) : `${new Date(value).toLocaleDateString("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short" })}, ${time(value)}`), [zone, today, time]);

  const view = useMemo(() => {
    const now = Date.now();
    const actions = (plan?.actions || []).filter((action) => action.status !== "superseded");
    const meetings = (plan?.meetings || []).filter((meeting) => meeting.status !== "cancelled");
    const meetingsToday = meetings.filter((meeting) => meeting.start && dayKey(meeting.start, zone) === today && ["confirmed", "proposed"].includes(meeting.status));
    const upcoming = [
      ...meetingsToday.filter((meeting) => new Date(meeting.start).getTime() > now).map((meeting) => ({ key: `m-${meeting.id}`, at: meeting.start, name: `Meeting · ${meeting.lead_name}`,
        text: [meeting.topic, meeting.status === "confirmed" ? "confirmed" : "waiting for you to confirm"].filter(Boolean).join(" · "), to: `${base}/leads/${meeting.lead_id}` })),
      ...actions.filter((action) => ["call", "email"].includes(action.kind) && action.status === "scheduled" && action.scheduled_for && new Date(action.scheduled_for).getTime() > now)
        .map((action) => ({ key: `a-${action.id}`, at: action.scheduled_for, name: `${action.kind === "call" ? "AI call" : "AI email"} · ${action.lead_name}`,
          text: [action.agent_name, action.purpose_label || action.reason].filter(Boolean).join(" · "), to: `${base}/leads/${action.lead_id}` })),
      ...(summary?.followups?.next || []).map((item) => ({ key: `r-${item.id}`, at: item.due_at, name: `Follow-up · ${item.lead_name}`, text: [item.title, "yours"].filter(Boolean).join(" · "), to: `${base}/leads/${item.lead_id}` })),
    ].sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(0, 3);
    return {
      plans: plan?.lead_plans || [],
      approvals: actions.filter((action) => action.status === "awaiting_approval" && ["call", "email"].includes(action.kind)),
      meetingRequests: meetings.filter((meeting) => ["proposed", "needs_time"].includes(meeting.status)),
      questions: actions.filter((action) => action.status === "awaiting_admin" && action.kind === "lead_request"),
      otherRequests: actions.filter((action) => action.status === "awaiting_admin" && action.kind !== "lead_request"),
      meetingsToday, upcoming,
      nextMeeting: meetingsToday.find((meeting) => new Date(meeting.start).getTime() > now),
      caller: (plan?.agents || []).find((agent) => agent.enabled && (agent.actions || []).includes("call")),
    };
  }, [plan, summary, zone, today, base]);
  const needs = view.plans.length + (view.approvals.length ? 1 : 0) + view.meetingRequests.length + view.questions.length + view.otherRequests.length;

  const counts = analytics?.status_counts || {};
  const stateLabels = useMemo(() => Object.fromEntries(settings.states.map((state) => [state.key, state.label])), [settings.states]);
  const stageLabel = useCallback((key) => stateLabels[key] || title(key), [stateLabels]);
  const stages = pipelineStages(settings.states.length ? settings.states : [{ key: "new", label: "New" }]).map((state) => ({ ...state, count: counts[state.key] || 0 }));
  const top = Math.max(1, ...stages.map((stage) => stage.count));
  const totals = analytics?.totals || {};
  const outstanding = number(totals.due_amount);
  const receipts = [...(analytics?.recent_receipts || [])].sort((a, b) => String(b.payment_date).localeCompare(String(a.payment_date))).slice(0, 3);
  const value = (text) => (analytics ? text : "…");
  // The set-up list already shows these steps while it is open; the alerts keep connections and limits.
  const alertSkip = openSteps.filter((key) => ["brain", "daily_run"].includes(key));

  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: zone, hour: "2-digit", hour12: false }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = (user?.name || "").trim().split(" ")[0];
  const calls = summary?.calls;
  const callsPlanned = calls ? calls.placed + calls.to_place : 0;
  const headline = [plan ? (needs > 0 ? `${plural(needs, "thing")} ${needs === 1 ? "needs" : "need"} you` : "Nothing needs you right now") : "",
    calls && callsPlanned > 0 ? `the AI has placed ${calls.placed} of today’s ${plural(callsPlanned, "call")}` : ""].filter(Boolean).join(" · ");

  const act = async (key, request, success) => {
    setBusy(key);
    try { await request(); if (success) toast.success(success); setDialog(null); await load(); shell?.reloadCounts?.(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(""); }
  };
  const open = (kind, item, values = {}) => { setForm(values); setDialog({ kind, item }); };
  const approveToday = () => act("approvals", async () => { for (const row of view.approvals) await api.post(`/workspaces/${ws.id}/ai-ops/actions/${row.id}/approve`); },
    `Approved. ${plural(view.approvals.length, "action")} will run at the planned time.`);
  const callCount = view.approvals.filter((item) => item.kind === "call").length;
  const emailCount = view.approvals.length - callCount;

  const stoppedText = (item) => item.text || `${item.kind === "call" ? "Call" : item.kind === "email" ? "Email" : "Step"} ${item.status === "failed" ? "failed" : "was not carried out"}: ${title(item.skip_reason || "no reason recorded").toLowerCase()}.`;

  return <div className="sm hm">
    <div className="hm-page">
      {owner && focus && <HomeSetup wsId={ws.id} name={user?.name} onOpenSteps={setOpenSteps} onFocus={setFocus} />}
      <div className="hm-rest" data-dim={(owner && focus) || undefined} inert={(owner && focus) || undefined}>
      {/* While set-up is unfinished the alerts would only repeat the card's steps, so they wait. */}
      {owner && !focus && <HomeAlerts wsId={ws.id} skip={alertSkip} />}
      {owner && !focus && <HomeSetup wsId={ws.id} onOpenSteps={setOpenSteps} onFocus={setFocus} />}
      {/* The AI Manager invitation sits under the set-up card. */}
      <HomeHero onOpenAi={shell?.openAi} />
      {owner && <HomeInsights wsId={ws.id} stageLabel={stageLabel} money={money} />}
      <HomeBusiness base={base} analytics={analytics} money={money} />
      <HomeCatalog wsId={ws.id} base={base} />
      {analytics ? <Suspense fallback={<HomeChartsWaiting />}><HomeCharts analytics={analytics} money={money} /></Suspense> : <HomeChartsWaiting />}

      <header className="hm-head hm-today-head">
        <div><h2 className="hm-hello">{greeting}{firstName ? `, ${firstName}` : ""}.</h2>{headline && <p className="hm-sub">{headline[0].toUpperCase() + headline.slice(1)}.</p>}</div>
        <div className="hm-head-actions"><Link className="hm-btn" to={`${base}/daily-plan`}>Today’s plan</Link>
          <button type="button" className="hm-btn" data-kind="primary" onClick={() => open("add")}>Add lead</button></div>
      </header>

      <section className="hm-card hm-needs" aria-labelledby="hm-needs-title">
        <div className="hm-card-head"><h2 id="hm-needs-title">Needs you{needs > 0 && <span className="hm-count">{needs}</span>}</h2><Link to={`${base}/daily-plan`}>Open today’s plan</Link></div>
        {!plan ? <div className="hm-held-rows" role="status" aria-label="Reading today’s work">{[0, 1].map((i) => <div key={i}><Bone w={`${50 - i * 10}%`} h={13} /><Bone w="80%" h={11} /></div>)}</div> : needs === 0 ? <p className="hm-empty">Nothing needs you. {plan.settings?.lead_plans === "auto" ? "The AI is working from its own plans." : "The AI is working from the approved plans."}</p>
          : <><p className="hm-sub">Nothing below reaches a lead until you decide.</p>
            <ul className="hm-need-list">
              {view.plans.map((item) => <Row key={item.id} kind="Plan" tone="plan" name={`${item.lead_name}${item.situation === "no_answer" ? " · not reached yet" : ""}${item.source === "rules" ? " · template plan, AI was unavailable" : ""}`}
                text={[item.goal, planSteps(item)].filter(Boolean).join(" ")}>
                <button type="button" className="hm-btn" data-kind="primary" disabled={Boolean(busy)} onClick={() => act(`plan-${item.id}`, () => api.post(`/workspaces/${ws.id}/lead-plans/${item.id}/approve`, {}), `Approved. The plan for ${item.lead_name} is running.`)}>Approve</button>
                <Link className="hm-btn" to={`${base}/leads/${item.lead_id}`}>Change</Link>
                <button type="button" className="hm-btn" data-kind="ghost" disabled={Boolean(busy)} onClick={() => act(`plan-${item.id}`, () => api.post(`/workspaces/${ws.id}/lead-plans/${item.id}/reject`, {}), "Skipped. Nothing from that plan will run.")}>Skip</button>
              </Row>)}
              {view.approvals.length > 0 && <Row kind="Today’s plan" tone="plan" name={[callCount && plural(callCount, "AI call"), emailCount && plural(emailCount, "email")].filter(Boolean).join(" and ") + ` wait${view.approvals.length === 1 ? "s" : ""} for your approval`}
                text={`${view.approvals.slice(0, 4).map((item) => item.lead_name).join(", ")}${view.approvals.length > 4 ? ` and ${view.approvals.length - 4} more` : ""}`}>
                <button type="button" className="hm-btn" data-kind="primary" disabled={Boolean(busy)} onClick={approveToday}>Approve all</button>
                <Link className="hm-btn" to={`${base}/daily-plan`}>Review</Link>
              </Row>}
              {view.meetingRequests.map((item) => <Row key={item.id} kind="Meeting" tone="meeting" name={`${item.lead_name} wants a meeting`}
                text={[item.topic, item.requested_text && `Asked for: ${item.requested_text}`, item.slot_note].filter(Boolean).join(" · ")}>
                {item.status === "proposed" && item.start && <button type="button" className="hm-btn" data-kind="primary" disabled={Boolean(busy)}
                  onClick={() => act(`meeting-${item.id}`, () => api.post(`/workspaces/${ws.id}/ai-ops/meetings/${item.id}/confirm`, {}), `Confirmed for ${when(item.start)}. ${item.lead_name} is told.`)}>Confirm {when(item.start)}</button>}
                <button type="button" className="hm-btn" data-kind={item.status === "proposed" && item.start ? undefined : "primary"} disabled={Boolean(busy)} onClick={() => open("time", item, { start: "", note: "" })}>{item.status === "proposed" && item.start ? "Other time" : "Choose a time"}</button>
                <button type="button" className="hm-btn" data-kind="ghost" disabled={Boolean(busy)} onClick={() => open("decline", item, { notify: true })}>Decline</button>
              </Row>)}
              {view.questions.map((item) => <Row key={item.id} kind="Question" tone="question" name={`${item.lead_name} asked for something the AI could not settle`}
                text={(item.payload?.requests || []).map((request) => (typeof request === "string" ? request : request?.text || request?.request || "")).filter(Boolean).join(" · ") || item.reason}>
                <button type="button" className="hm-btn" data-kind="primary" disabled={Boolean(busy)} onClick={() => open("answer", item, { subject: "", message: "" })}>Answer</button>
                <Link className="hm-btn" to={`${base}/leads/${item.lead_id}`}>Open lead</Link>
              </Row>)}
              {view.otherRequests.length > 0 && <Row kind="Task" tone="question" name={`${plural(view.otherRequests.length, "task")} the AI handed to you`} text={view.otherRequests.slice(0, 3).map((item) => item.lead_name).filter(Boolean).join(", ")}>
                <Link className="hm-btn" to={`${base}/daily-plan`}>Open today’s plan</Link></Row>}
            </ul></>}
      </section>

      <div className="hm-two">
        <section className="hm-card" aria-labelledby="hm-today-title">
          <div className="hm-card-head"><h2 id="hm-today-title">Today</h2><Link to={`${base}/follow-ups`}>Follow-ups</Link></div>
          <ul className="hm-figures" data-cols="3">
            <li><p>AI CALLS</p><p>{calls ? (callsPlanned > 0 ? `${calls.placed} of ${callsPlanned}` : "0") : "…"}</p><p>{calls ? (callsPlanned > 0 ? `${calls.answered} answered · ${calls.to_place} still to place` : "None placed or planned") : ""}</p></li>
            <li><p>MEETINGS</p><p>{plan ? view.meetingsToday.length : "…"}</p><p>{view.nextMeeting ? `next at ${time(view.nextMeeting.start)}` : plan && view.meetingsToday.length ? "all done for today" : ""}</p></li>
            <li><p>FOLLOW-UPS DUE</p><p>{summary ? summary.followups.due_today + summary.followups.overdue : "…"}</p><p>{summary ? (summary.followups.overdue > 0 ? `${summary.followups.overdue} overdue` : "none overdue") : ""}</p></li>
          </ul>
          <p className="hm-label">NEXT UP</p>
          {view.upcoming.length === 0 ? <p className="hm-empty">{plan && summary ? "Nothing else is scheduled." : "…"}</p>
            : <ul className="hm-next">{view.upcoming.map((item) => <li key={item.key}><span>{when(item.at)}</span><div><Link to={item.to}>{item.name}</Link>{item.text && <p>{item.text}</p>}</div></li>)}</ul>}
        </section>

        <section className="hm-card" aria-labelledby="hm-ai-title">
          <div className="hm-card-head"><h2 id="hm-ai-title">AI at work</h2><Link to={`${base}/agents`}>AI crew</Link></div>
          <div className="hm-agent">
            <span className="hm-avatar" aria-hidden="true">O</span>
            <div><p><b>Orbit · Strategist</b>{plan?.settings && <span className="hm-pill" data-on={plan.settings.enabled || undefined}>Daily run {plan.settings.enabled ? "on" : "off"}</span>}</p>
              <p>{summary ? `Today: ${plural(summary.strategist.plans_written, "plan")} written · ${summary.strategist.approved} approved · ${summary.strategist.waiting} waiting for you` : "…"}</p>
              {summary?.strategist.from_template > 0 && <p className="hm-sub">{plural(summary.strategist.from_template, "plan")} today came from the template because the AI model did not answer.</p>}
              <p className="hm-sub">{[summary?.strategist.last && `Last: plan for ${summary.strategist.last.lead_name || "a lead"} at ${time(summary.strategist.last.at)}`, LEAD_PLAN_MODE[plan?.settings?.lead_plans]].filter(Boolean).join(" · ")}</p></div>
          </div>
          <div className="hm-agent">
            <span className="hm-avatar" aria-hidden="true">{(view.caller?.name || "C")[0].toUpperCase()}</span>
            <div><p><b>{view.caller?.name ? `${view.caller.name} · Calling agent` : "Calling agent"}</b></p>
              <p>{calls ? `Today: ${plural(calls.placed, "call")} placed · ${calls.answered} answered · ${calls.placed - calls.answered} not answered` : "…"}</p>
              <p className="hm-sub">{calls?.last_at ? `Last call at ${time(calls.last_at)}` : calls ? "No calls yet today" : ""}{calls?.to_place > 0 ? ` · ${calls.to_place} still to place today` : ""}</p></div>
          </div>
          {summary?.roles?.length > 0 && <ul className="hm-roles">{summary.roles.map((role) => <li key={role.role}><span>{ROLE[role.role] || role.label}</span>
            <span>{[role.calls_placed > 0 && `${role.calls_placed} placed · ${role.calls_answered} answered`, role.emails_sent > 0 && plural(role.emails_sent, "email"), role.planned > 0 && `${role.planned} planned`,
              role.failed > 0 && `${role.failed} failed`, role.skipped > 0 && `${role.skipped} not run`].filter(Boolean).join(" · ") || "Nothing yet"}</span></li>)}</ul>}
          {summary?.stopped_total > 0 && <div className="hm-stopped"><p className="hm-label" data-tone="warn">STOPPED TODAY · {summary.stopped_total}</p>
            <ul>{summary.stopped.map((item) => <li key={item.id}><p>{item.lead_name ? `${item.lead_name}: ` : ""}{stoppedText(item)}</p>{item.lead_id && <Link to={`${base}/leads/${item.lead_id}`}>Open lead</Link>}</li>)}</ul></div>}
        </section>
      </div>

      <div className="hm-three">
        <section className="hm-card" aria-labelledby="hm-pipe-title">
          <div className="hm-card-head"><h2 id="hm-pipe-title">Pipeline</h2><Link to={`${base}/leads?view=pipeline`}>Open board</Link></div>
          <div className="hm-pipe">{stages.map((stage) => <div key={stage.key}><span>{stage.label}</span><span className="hm-bar"><span style={{ width: `${Math.round((stage.count / top) * 100)}%` }} /></span><span>{stage.count}</span></div>)}</div>
          {view.plans.length > 0 && <p className="hm-sub hm-foot">{plural(view.plans.length, "plan")} waiting on you.</p>}
        </section>

        <section className="hm-card" aria-labelledby="hm-money-title">
          <div className="hm-card-head"><h2 id="hm-money-title">Money</h2><Link to={`${base}/customers`}>Customers</Link></div>
          <ul className="hm-figures" data-cols="2">
            <li><p>COLLECTED · THIS MONTH</p><p>{value(money(number(analytics?.this_month_totals?.payments_collected)))}</p><p>{analytics ? plural(analytics.this_month_totals?.receipts || 0, "payment") : ""}</p></li>
            <li><p>OUTSTANDING</p><p>{value(money(outstanding))}</p><p>{analytics ? (outstanding > 0 ? "across all customers" : "nothing due") : ""}</p></li>
          </ul>
          <p className="hm-label">LAST PAYMENTS</p>
          {!analytics ? <p className="hm-empty">…</p> : receipts.length === 0 ? <p className="hm-empty">No payments recorded yet. Record one from a lead’s Payments tab.</p>
            : <ul className="hm-pay">{receipts.map((row) => <li key={row.id || `${row.lead_id}-${row.receipt_number}`}><div><Link to={`${base}/leads/${row.lead_id}`}>{row.lead_name || "Customer"}</Link>
              <p>{[row.payment_date && payDay(row.payment_date), row.payment_method && title(row.payment_method), row.receipt_number].filter(Boolean).join(" · ")}</p></div>
              <span>{full(row.amount)}</span></li>)}</ul>}
        </section>

        <section className="hm-card" aria-labelledby="hm-new-title">
          <div className="hm-card-head"><h2 id="hm-new-title">New leads</h2><Link to={`${base}/leads`}>Leads</Link></div>
          <ul className="hm-figures" data-cols="2">
            <li><p>TODAY</p><p>{summary ? summary.new_leads.today : "…"}</p><p>{summary ? (summary.new_leads.today > 0 ? `${summary.new_leads.called_today} already called` : "none yet") : ""}</p></li>
            <li><p>LAST 7 DAYS</p><p>{summary ? summary.new_leads.week : "…"}</p><p>{summary ? "including today" : ""}</p></li>
          </ul>
          {summary?.new_leads.sources.length > 0 && <table className="hm-sources"><thead><tr><th scope="col">Source</th><th scope="col">Today</th><th scope="col">7 days</th></tr></thead>
            <tbody>{summary.new_leads.sources.slice(0, 5).map((row) => <tr key={row.source}><th scope="row">{row.source === "manual" ? "Added by hand" : title(row.source)}</th><td>{row.today}</td><td>{row.week}</td></tr>)}</tbody></table>}
          {summary && summary.new_leads.week === 0 && <p className="hm-empty">No new leads in the last 7 days. <Link to={`${base}/settings`}>Check your lead sources</Link></p>}
        </section>
      </div>
      </div>
    </div>

    {dialog?.kind === "time" && <Modal as="form" title={`Meeting time for ${dialog.item.lead_name}`} subtitle={dialog.item.requested_text ? `They asked for: ${dialog.item.requested_text}` : undefined} locked={Boolean(busy)} onClose={() => setDialog(null)}
      onSubmit={(event) => { event.preventDefault(); act(`meeting-${dialog.item.id}`, () => api.post(`/workspaces/${ws.id}/ai-ops/meetings/${dialog.item.id}/confirm`, { start: inputToUtc(form.start), note: form.note || "" }), `Meeting set. ${dialog.item.lead_name} is told the time.`); }}
      footer={<><button type="button" className="hm-btn" onClick={() => setDialog(null)} disabled={Boolean(busy)}>Cancel</button><button type="submit" className="hm-btn" data-kind="primary" disabled={Boolean(busy) || !form.start}>{busy ? "Saving…" : "Set this time"}</button></>}>
      <label className="hm-field"><span>Date and time</span><input className="sm-input" type="datetime-local" required value={form.start || ""} onChange={(event) => setForm({ ...form, start: event.target.value })} /></label>
      <label className="hm-field"><span>Note for the lead (optional)</span><textarea className="sm-input" rows={3} maxLength={500} value={form.note || ""} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
      <p className="hm-sub">The lead gets an email with the time. If it is not the time they asked for, the AI also calls them to agree it.</p>
    </Modal>}
    {dialog?.kind === "decline" && <Modal title={`Decline the meeting with ${dialog.item.lead_name}?`} locked={Boolean(busy)} onClose={() => setDialog(null)}
      footer={<><button type="button" className="hm-btn" onClick={() => setDialog(null)} disabled={Boolean(busy)}>Keep it</button>
        <button type="button" className="hm-btn" data-kind="primary" disabled={Boolean(busy)} onClick={() => act(`meeting-${dialog.item.id}`, () => api.post(`/workspaces/${ws.id}/ai-ops/meetings/${dialog.item.id}/cancel`, { notify_lead: Boolean(form.notify) }), "Meeting declined.")}>{busy ? "Declining…" : "Decline meeting"}</button></>}>
      <label className="hm-check"><input type="checkbox" checked={Boolean(form.notify)} onChange={(event) => setForm({ ...form, notify: event.target.checked })} /><span>Email {dialog.item.lead_name} that the meeting will not happen</span></label>
    </Modal>}
    {dialog?.kind === "answer" && <Modal as="form" size="lg" title={`Answer ${dialog.item.lead_name}`} subtitle="Your answer is emailed to the lead from your connected mailbox." locked={Boolean(busy)} onClose={() => setDialog(null)}
      onSubmit={(event) => { event.preventDefault(); act(`answer-${dialog.item.id}`, () => api.post(`/workspaces/${ws.id}/ai-ops/actions/${dialog.item.id}/reply`, { subject: form.subject || "", message: form.message }), `Sent to ${dialog.item.lead_name}.`); }}
      footer={<><button type="button" className="hm-btn" onClick={() => setDialog(null)} disabled={Boolean(busy)}>Cancel</button><button type="submit" className="hm-btn" data-kind="primary" disabled={Boolean(busy) || (form.message || "").trim().length < 2}>{busy ? "Sending…" : "Send answer"}</button></>}>
      <label className="hm-field"><span>Subject (optional)</span><input className="sm-input" type="text" maxLength={150} value={form.subject || ""} onChange={(event) => setForm({ ...form, subject: event.target.value })} /></label>
      <label className="hm-field"><span>Your answer</span><textarea className="sm-input" rows={6} maxLength={3000} required value={form.message || ""} onChange={(event) => setForm({ ...form, message: event.target.value })} /></label>
    </Modal>}
    {dialog?.kind === "add" && <Suspense fallback={null}><AddLead base={`/workspaces/${ws.id}/crm`} fields={settings.fields} onClose={() => setDialog(null)}
      onSaved={() => { setDialog(null); toast.success("Lead added"); load(); shell?.reloadCounts?.(); }} /></Suspense>}
  </div>;
}
