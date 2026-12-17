import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";

import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { inputToUtc } from "../../lib/timezone";
import Modal from "../../components/Modal";
import { dayLabel } from "./Leads";
import { ActionEditor } from "./DailyPlan";
import "../../styles/salesmars.css";
import "./Leads.css";
import "./FollowUps.css";
import { Rows } from "../../components/Skeleton";

const clock = (value) => new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** Pill colour of a person's follow-up: won and onboarding work is green, the rest are tasks. */
export const taskKind = (title = "") => (/\b(won|onboard|welcome|kick-?off|handover)/i.test(title) ? "won" : "task");
const startOfDay = (offset = 0) => { const date = new Date(); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() + offset); return date; };
const pad = (value) => String(value).padStart(2, "0");
/** Local calendar day of a time, "YYYY-MM-DD". */
export const dayKey = (value) => { const date = new Date(value); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; };
/** Cells of a month calendar, weeks starting Monday: blanks before the 1st, then one cell per day. */
export function monthCells(month) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const blanks = (first.getDay() + 6) % 7;
  return [...Array.from({ length: blanks }, (_, index) => ({ key: `blank-${index}` })),
    ...Array.from({ length: days }, (_, index) => ({ key: `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(index + 1)}`, day: index + 1 }))];
}
const monthName = (month) => month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/** Pick a lead and plan a follow-up for it. */
function AddFollowUp({ base, onClose, onSaved }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [lead, setLead] = useState(null);
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return undefined; }
    let live = true;
    const timer = setTimeout(() => api.get(`${base}/leads`, { params: { search: query.trim(), page: 1, limit: 6 } })
      .then(({ data }) => { if (live) setResults(data.items || []); }).catch(() => {}), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [base, query]);
  const name = (item) => item.field_values?.full_name || item.field_values?.phone || "Unnamed lead";
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    try { await api.post(`${base}/leads/${lead.id}/reminders`, { title: title.trim(), note: "", due_at: inputToUtc(when) }); toast.success("Follow-up saved"); onSaved(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); setBusy(false); }
  };
  return <div className="sm ld-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="ld-dialog" role="dialog" aria-modal="true" aria-labelledby="fu-add" onSubmit={save}>
      <h2 id="fu-add">Add follow-up</h2>
      {!lead ? <><label className="sm-field">Which lead?<input className="sm-input" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, phone or email" /></label>
        {results.length > 0 && <ul className="fu-results">{results.map((item) => <li key={item.id}><button type="button" onClick={() => setLead(item)}>{name(item)}</button></li>)}</ul>}
        {query.trim().length >= 2 && results.length === 0 && <p className="ld-muted">No leads match.</p>}</>
        : <><p className="fu-picked"><b>{name(lead)}</b><button type="button" className="sm-link" onClick={() => setLead(null)}>Choose another</button></p>
          <label className="sm-field">What to do<input className="sm-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Call to confirm the meeting" maxLength={200} required /></label>
          <label className="sm-field">When<input className="sm-input" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} required /></label></>}
      <div className="ld-dialog-actions"><button type="button" className="ld-btn" onClick={onClose}>Cancel</button>{lead && <button type="submit" className="ld-btn" data-kind="primary" disabled={busy}>Save follow-up</button>}</div>
    </form>
  </div>;
}

// How the owner set each kind of planned AI work on Autonomy and daily run.
const HOW = { auto: "go out on their own", approval: "wait for your approval", off: "are off" };
// The plan editor picks agents by what they do and which stages they handle.
const asAgent = (item) => ({ ...item, enabled: item.enabled !== false, actions: item.actions || [], stages: item.stages || [], categories: item.categories || [] });

export default function FollowUps() {
  const { ws, shell } = useOutletContext();
  const base = `/workspaces/${ws.id}/crm`;
  const [tab, setTab] = useState("today");
  // Calendar first; List is kept in the address (?view=list) so the choice survives a reload or a shared link.
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "list" ? "list" : "calendar";
  const setView = (next) => { const query = new URLSearchParams(params); if (next === "list") query.set("view", "list"); else query.delete("view"); setParams(query, { replace: true }); };
  const [who, setWho] = useState("everyone");
  const [mine, setMine] = useState(null); // { week, overdue }
  const [month, setMonth] = useState(() => { const date = startOfDay(); date.setDate(1); return date; });
  const [monthItems, setMonthItems] = useState(null); // every follow-up due in the chosen month, any status
  const [picked, setPicked] = useState(() => dayKey(new Date()));
  const [finished, setFinished] = useState("done"); // Done tab: done or cancelled
  const [reopening, setReopening] = useState("");
  const [ai, setAi] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [agents, setAgents] = useState([]);
  const [working, setWorking] = useState(""); // AI action being approved, edited or skipped
  const [editing, setEditing] = useState(""); // id of the AI action open in the editor
  const [daily, setDaily] = useState(null);
  const [calling, setCalling] = useState("");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState(null); // reminder being marked done
  const [outcome, setOutcome] = useState("");
  const [revision, setRevision] = useState(0);

  const load = useCallback(() => {
    const today = startOfDay().toISOString();
    // The three lists show what they last held at once, then the fresh answers replace them together.
    const held = {};
    const page = (name, params) => cachedGet(`${base}/reminders`, { params: { offset: 0, limit: 100, ...params } }, (data, remembered) => { if (remembered) held[name] = data; });
    const asked = Promise.all([page("week", { status: "pending", start: today, end: startOfDay(7).toISOString() }), page("overdue", { status: "pending", end: today })]);
    if (held.week && held.overdue) setMine(held);
    asked.then(([week, overdue]) => { setMine({ week, overdue }); setError(""); })
      .catch((e) => setError(formatError(e.response?.data?.detail || e.message)));
    cachedGet(`/workspaces/${ws.id}/ai-ops/today`, undefined, (data) => {
      setDaily(data.settings || null);
      setAi((data.actions || []).filter((action) => ["call", "email"].includes(action.kind) && ["scheduled", "awaiting_approval", "running", "in_progress"].includes(action.status) && action.scheduled_for));
      setMeetings((Array.isArray(data.meetings) ? data.meetings : []).filter((meeting) => meeting.start && ["proposed", "confirmed", "link_sent"].includes(meeting.status)));
      setAgents((Array.isArray(data.agents) ? data.agents : []).map(asAgent));
    }).catch(() => {});
  }, [base, ws.id]);
  useEffect(() => { load(); }, [load, revision]);
  // The calendar and the Done tab read one month at a time, every status, page by page.
  const monthly = view === "calendar" || tab === "done";
  useEffect(() => {
    if (!monthly) return undefined;
    let live = true; setMonthItems(null);
    const start = new Date(month.getFullYear(), month.getMonth(), 1), end = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    (async () => {
      const items = [];
      for (let offset = 0; offset < 1000; offset += 100) {
        const { data } = await api.get(`${base}/reminders`, { params: { status: "all", start: start.toISOString(), end: end.toISOString(), offset, limit: 100 } });
        items.push(...(data.items || []));
        if (items.length >= (data.total || 0) || !(data.items || []).length) break;
      }
      if (live) setMonthItems(items);
    })().catch((e) => { if (live) { setMonthItems([]); setError(formatError(e.response?.data?.detail || e.message)); } });
    return () => { live = false; };
  }, [base, month, monthly, revision]);
  useEffect(() => {
    const changed = () => setRevision((value) => value + 1);
    window.addEventListener("arevei:follow-up-changed", changed); window.addEventListener("arevei:manager-changed", changed);
    return () => { window.removeEventListener("arevei:follow-up-changed", changed); window.removeEventListener("arevei:manager-changed", changed); };
  }, []);

  const rows = useMemo(() => {
    const human = (item, done) => ({ key: `r-${item.id}`, id: item.id, at: item.scheduled_time, leadId: item.lead_id, lead: item.lead_name, text: done && item.outcome ? `${item.title} — ${item.outcome}` : item.title, by: "you", pill: "You", kind: taskKind(item.title), open: item.lead_available !== false, status: item.status || "pending" });
    const meet = (meeting) => ({ key: `m-${meeting.id}`, at: meeting.start, leadId: meeting.lead_id, lead: meeting.lead_name || meeting.name || "Meeting", by: "you", pill: "You", kind: "meeting", meeting: true, open: Boolean(meeting.lead_id),
      text: `Meeting${meeting.title ? `: ${meeting.title}` : ""}${meeting.status === "proposed" ? " · time proposed, not confirmed yet" : ""}` });
    const robot = (action) => ({ key: `a-${action.id}`, at: action.scheduled_for, leadId: action.lead_id, lead: action.lead_name, by: "ai", open: true,
      text: `${action.kind === "call" ? "AI call" : "Email"}: ${action.reason || action.purpose_label || "planned by your AI Manager"}`, pill: `AI · ${action.agent_name || "Manager"}`, waiting: action.status === "awaiting_approval", action });
    const tomorrow = startOfDay(1).toISOString();
    const weekEnd = startOfDay(7).toISOString();
    const week = [...(mine?.week.items || []).map((item) => human(item)), ...meetings.map(meet).filter((row) => row.at >= startOfDay().toISOString() && row.at < weekEnd)];
    const aiToday = ai.map(robot).filter((row) => row.at < tomorrow);
    const sort = (list) => [...list].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const ofMonth = monthItems || [];
    const newest = (list) => [...list].sort((a, b) => String(b.scheduled_time).localeCompare(String(a.scheduled_time)));
    return {
      today: sort([...week.filter((row) => row.at < tomorrow), ...aiToday]),
      overdue: sort((mine?.overdue.items || []).map((item) => human(item))),
      week: sort([...week, ...aiToday]),
      done: newest(ofMonth.filter((item) => item.status === "done")).map((item) => human(item, true)),
      cancelled: newest(ofMonth.filter((item) => item.status === "cancelled")).map((item) => human(item, true)),
      // The calendar counts what was due on each day: your follow-ups still open or done, meetings, and today's AI work (the AI plans one day at a time).
      calendar: sort([...ofMonth.filter((item) => item.status !== "cancelled").map((item) => human(item, item.status === "done")), ...meetings.map(meet), ...aiToday]),
    };
  }, [mine, ai, meetings, monthItems]);
  const mineOnly = (row) => who === "everyone" || (who === "mine" ? row.by === "you" : row.by === "ai");
  const shown = (view === "calendar" ? rows.calendar.filter((row) => dayKey(row.at) === picked) : tab === "done" ? rows[finished] : rows[tab]).filter(mineOnly);
  const waitingShown = shown.filter((row) => row.waiting);
  const perDay = rows.calendar.filter(mineOnly).reduce((counts, row) => { const key = dayKey(row.at); counts[key] = (counts[key] || 0) + 1; return counts; }, {});
  const moveMonth = (step) => { const next = new Date(month.getFullYear(), month.getMonth() + step, 1); setMonth(next); setPicked(dayKey(next.getMonth() === new Date().getMonth() && next.getFullYear() === new Date().getFullYear() ? new Date() : next)); };
  const reopen = async (row) => {
    setReopening(row.key);
    try { await api.patch(`${base}/reminders/${row.id}`, { status: "pending" }); toast.success("Follow-up reopened"); setRevision((value) => value + 1); shell?.reloadCounts?.(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setReopening(""); }
  };
  const firstOverdue = rows.overdue[0];
  const finish = async (event) => {
    event.preventDefault();
    try { await api.patch(`${base}/reminders/${closing.id}`, { status: "done", outcome: outcome.trim() }); toast.success("Outcome recorded"); setClosing(null); setOutcome(""); setRevision((value) => value + 1); shell?.reloadCounts?.(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
  };
  // AI work waiting for approval is approved, changed or skipped right here; the row changes at once, then the page reloads.
  const changed = () => { setRevision((value) => value + 1); shell?.reloadCounts?.(); };
  const approve = async (row) => {
    setWorking(row.key);
    setAi((list) => list.map((item) => (item.id === row.action.id ? { ...item, status: "scheduled" } : item)));
    try { await api.post(`/workspaces/${ws.id}/ai-ops/actions/${row.action.id}/approve`); toast.success("Approved"); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setWorking(""); changed(); }
  };
  const skip = async (row) => {
    setWorking(row.key);
    setAi((list) => list.filter((item) => item.id !== row.action.id));
    try { await api.post(`/workspaces/${ws.id}/ai-ops/actions/${row.action.id}/cancel`); toast.success("Skipped"); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setWorking(""); changed(); }
  };
  const approveAll = async () => {
    const list = waitingShown.map((row) => row.action);
    setWorking("all");
    setAi((items) => items.map((item) => (list.some((one) => one.id === item.id) ? { ...item, status: "scheduled" } : item)));
    let failed = 0;
    for (const item of list) { try { await api.post(`/workspaces/${ws.id}/ai-ops/actions/${item.id}/approve`); } catch { failed += 1; } }
    if (failed) toast.error(`${failed} of ${list.length} could not be approved`); else toast.success(list.length === 1 ? "Approved" : `${list.length} approved`);
    setWorking(""); changed();
  };
  // The plan editor's save: one request, a toast, then the rows reload.
  const act = async (key, request, success) => {
    setWorking(key);
    try { const result = await request(); toast.success(success); changed(); return result || true; }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); return null; }
    finally { setWorking(""); }
  };
  const editingItem = editing ? ai.find((item) => item.id === editing) : null;
  const callers = agents.filter((item) => item.enabled);
  const agent = (callers.find((item) => item.actions.includes("call")) || callers[0])?.name || "";
  const letAiCall = async (row) => {
    const name = agent || "the AI";
    if (!window.confirm(`Let ${name} call ${row.lead} now? This places a real phone call and uses your AI calls.`)) return;
    setCalling(row.key);
    try {
      const { data } = await api.post(`${base}/leads/${row.leadId}/calls/outbound`, {});
      if (data?.status === "already_active") toast.message(data.reason || "An AI call to this lead is already in progress.");
      else toast.success(`AI call started${data?.agent_display_name ? ` with ${data.agent_display_name}` : ""}.`);
    } catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setCalling(""); }
  };
  // Days overdue are counted in calendar days, not 24-hour blocks.
  const silent = (row) => { const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(row.at).setHours(0, 0, 0, 0)) / 86400000);  return days >= 1 ? `${days} day${days === 1 ? "" : "s"} overdue` : `due ${dayLabel(row.at).toLowerCase()}`; };
  const leadLink = (id) => `/app/w/${ws.id}/leads/${id}`;
  const TABS = [["today", "Today", rows.today.length], ["overdue", "Overdue", mine?.overdue.total ?? rows.overdue.length], ["week", "This week", rows.week.length], ["done", "Done", null]];
  const monthBar = <div className="fu-month"><button type="button" className="ld-mini" aria-label="Previous month" onClick={() => moveMonth(-1)}>‹</button><b>{monthName(month)}</b><button type="button" className="ld-mini" aria-label="Next month" onClick={() => moveMonth(1)}>›</button></div>;
  const loadingList = monthly ? !monthItems : !mine && !error;
  const emptyText = view === "calendar" ? "Nothing is due on this day." : tab === "done" ? `Nothing was ${finished === "done" ? "marked done" : "cancelled"} in ${monthName(month)}.`
    : tab === "overdue" ? "Nothing is overdue." : "Nothing is due. New follow-ups appear here when you or your AI Manager plan them.";

  return <div className="sm ld fu">
    <header className="ld-head"><div><h1>Follow-ups</h1><p>Calls, meetings and tasks due — yours and the AI’s.</p></div>
      <div className="ld-head-actions"><button type="button" className="ld-btn" data-kind="primary" data-size="lg" onClick={() => setAdding(true)}>+ Add follow-up</button></div></header>
    <div className="fu-bar">
      {view === "list" ? <div role="tablist" aria-label="When" className="ld-tabs">{TABS.map(([key, label, count]) => <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)}>{label}{count != null ? ` ${count}` : ""}</button>)}</div> : <span />}
      <div className="fu-bar-end">
        <div role="tablist" aria-label="Whose" className="ld-tabs">{[["everyone", "Everyone"], ["mine", "Mine"], ["ai", "AI"]].map(([key, label]) => <button key={key} role="tab" type="button" aria-selected={who === key} onClick={() => setWho(key)}>{label}</button>)}</div>
        <div role="group" aria-label="View" className="fu-view">{[["list", "List"], ["calendar", "Calendar"]].map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>)}</div>
      </div>
    </div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="fu-split">
      <section className="fu-list" aria-label={view === "calendar" ? "Calendar" : { today: "Due today", overdue: "Overdue", week: "Due this week", done: finished === "done" ? "Done" : "Cancelled" }[tab]}>
        {view === "calendar" && <div className="fu-cal">{monthBar}
          <div className="fu-cal-grid" role="grid" aria-label={monthName(month)}>{["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((day) => <span key={day} className="fu-cal-head">{day}</span>)}
            {monthCells(month).map((cell) => !cell.day ? <span key={cell.key} /> : <button key={cell.key} type="button" aria-pressed={picked === cell.key} data-today={cell.key === dayKey(new Date()) || undefined}
              aria-label={`${cell.day} ${monthName(month)}: ${perDay[cell.key] || 0} due`} onClick={() => setPicked(cell.key)}><span>{cell.day}</span><b>{perDay[cell.key] || ""}</b></button>)}</div>
          <p className="fu-note">The number under a day is how many follow-ups are due. AI calls and emails show for today only: the AI plans one day at a time.</p>
          <h2 className="fu-day">{new Date(`${picked}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}{monthItems ? ` · ${shown.length} due` : ""}</h2></div>}
        {view === "list" && tab === "done" && <div className="fu-done-bar"><div role="tablist" aria-label="Finished" className="ld-tabs">{[["done", "Done"], ["cancelled", "Cancelled"]].map(([key, label]) => <button key={key} role="tab" type="button" aria-selected={finished === key} onClick={() => setFinished(key)}>{label}</button>)}</div>{monthBar}</div>}
        {!loadingList && waitingShown.length > 0 && <div className="fu-waiting"><span>{waitingShown.length === 1 ? "1 AI action is" : `${waitingShown.length} AI actions are`} waiting for your approval.</span>
          <button type="button" className="ld-btn" data-kind="primary" disabled={Boolean(working)} onClick={approveAll}>{working === "all" ? "Approving…" : "Approve all waiting"}</button></div>}
        {loadingList ? <div role="status" aria-label="Loading follow-ups"><Rows count={5} rowHeight={64} pill={false} /></div> : shown.length === 0 ? <p className="fu-empty">{emptyText}</p> : <ol>
          {shown.map((row) => <li key={row.key}>
            <span className="fu-time" data-late={(view === "list" && tab === "overdue") || undefined}>{view === "calendar" || tab === "today" ? clock(row.at) : dayLabel(row.at, true)}</span>
            <span>{row.open ? <Link to={leadLink(row.leadId)}>{row.lead}</Link> : <b>{row.lead}</b>}<span>{row.status === "cancelled" ? `${row.text} · Cancelled` : row.text}</span></span>
            <span className="fu-end">{row.waiting && <span className="ld-pill" data-tone="proposal">Needs approval</span>}<span className="fu-pill" data-by={row.by} data-kind={row.kind}>{row.pill}</span>
              {row.by === "you" && !row.meeting && row.status === "pending" && <button type="button" className="ld-mini" onClick={() => { setClosing(row); setOutcome(""); }}>Done</button>}
              {row.by === "you" && !row.meeting && (row.status === "done" || row.status === "cancelled") && <button type="button" className="ld-mini" disabled={reopening === row.key} onClick={() => reopen(row)}>{reopening === row.key ? "Reopening…" : "Reopen"}</button>}
              {row.waiting && <button type="button" className="ld-mini" data-kind="primary" disabled={Boolean(working)} onClick={() => approve(row)}>{working === row.key ? "Approving…" : "Approve"}</button>}
              {row.action && ["awaiting_approval", "scheduled"].includes(row.action.status) && <button type="button" className="ld-mini" disabled={Boolean(working)} onClick={() => setEditing(row.action.id)}>Edit</button>}
              {row.waiting && <button type="button" className="ld-mini" disabled={Boolean(working)} onClick={() => skip(row)}>Skip</button>}</span>
          </li>)}
        </ol>}
        {view === "list" && tab === "week" && mine && <p className="fu-note">AI calls and emails are shown for today only. The AI plans one day at a time, so the rest of the week fills in day by day.</p>}
      </section>
      <div className="fu-side">
        <section className="fu-card"><h2>Overdue</h2>
          {firstOverdue ? <><p><b>{firstOverdue.lead}</b>: {firstOverdue.text} — {silent(firstOverdue)}.{rows.overdue.length > 1 ? ` ${rows.overdue.length - 1} more overdue.` : ""}</p>
            <div className="fu-card-actions">{firstOverdue.open && <button type="button" className="ld-btn" data-kind="primary" disabled={calling === firstOverdue.key} onClick={() => letAiCall(firstOverdue)}>{calling === firstOverdue.key ? "Starting the call…" : `Let ${agent || "the AI"} call them`}</button>}
              <button type="button" className="ld-btn" data-kind={firstOverdue.open ? undefined : "primary"} onClick={() => { setClosing(firstOverdue); setOutcome(""); }}>Record outcome</button>{firstOverdue.open && <Link className="ld-btn" to={leadLink(firstOverdue.leadId)}>Open lead</Link>}</div></>
            : <p className="ld-muted">Nothing is overdue.</p>}</section>
        {daily && <section className="fu-card" data-testid="fu-how"><h2>How follow-ups work</h2>
          <p className="ld-muted">Necessary work never waits for approval: the first call when a lead arrives, retries after no answer, callbacks a lead asked for and booking or reminding about meetings all run on their own.</p>
          {daily.enabled ? <p className="ld-muted">On top of that the AI plans extra follow-up calls and emails every day{daily.run_time ? ` at ${daily.run_time}` : ""}. {daily.plan_approval === "auto" ? "That plan starts without waiting for you." : "Those planned calls and emails wait for your approval — approve, change or skip them here or on today’s plan."} Planned AI calls {HOW[daily.calls] || HOW.auto}; planned AI emails {HOW[daily.lead_emails] || HOW.auto}. Follow-ups you add here stay yours to do. <Link to={`/app/w/${ws.id}/daily-plan`}>Open today’s plan</Link></p>
            : <p className="ld-muted">The daily run is off, so the AI is not planning extra follow-up calls or emails. Follow-ups you add here are reminders for you. <Link to={`/app/w/${ws.id}/agents/autonomy`}>Turn on the daily run</Link></p>}</section>}
      </div>
    </div>
    {editingItem && <Modal size="lg" title={`Edit action for ${editingItem.lead_name}`} onClose={() => setEditing("")}>
      <ActionEditor key={editingItem.updated_at || editingItem.id} item={editingItem} agents={agents} wsId={ws.id} zone={daily?.timezone || "UTC"} act={act} busy={working} onClose={() => setEditing("")}
        quick={editingItem.status === "awaiting_approval" ? [{ label: "Approve", primary: true, run: () => { setEditing(""); approve({ key: `a-${editingItem.id}`, action: editingItem }); } }] : []}
        onRemove={() => { setEditing(""); skip({ key: `a-${editingItem.id}`, action: editingItem }); }} /></Modal>}
    {adding && <AddFollowUp base={base} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setRevision((value) => value + 1); shell?.reloadCounts?.(); }} />}
    {closing && <div className="sm ld-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) setClosing(null); }}>
      <form className="ld-dialog" role="dialog" aria-modal="true" aria-labelledby="fu-done" onSubmit={finish}>
        <h2 id="fu-done">{closing.lead}: {closing.text}</h2>
        <label className="sm-field">What happened?<input className="sm-input" autoFocus value={outcome} onChange={(event) => setOutcome(event.target.value)} placeholder="For example: spoke to her, wants the proposal by Friday" maxLength={1000} /></label>
        <div className="ld-dialog-actions"><button type="button" className="ld-btn" onClick={() => setClosing(null)}>Cancel</button><button type="submit" className="ld-btn" data-kind="primary">Mark done</button></div>
      </form></div>}
  </div>;
}
