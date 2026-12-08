import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { inputToUtc } from "../../lib/timezone";
import { dayLabel } from "./Leads";
import "../../styles/salesmars.css";
import "./Leads.css";
import "./FollowUps.css";

const clock = (value) => new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** Pill colour of a person's follow-up: won and onboarding work is green, the rest are tasks. */
export const taskKind = (title = "") => (/\b(won|onboard|welcome|kick-?off|handover)/i.test(title) ? "won" : "task");
const startOfDay = (offset = 0) => { const date = new Date(); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() + offset); return date; };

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

// How the owner set each kind of AI work on Autonomy and daily run.
const HOW = { auto: "go out on their own", approval: "wait for your approval", off: "are off" };

export default function FollowUps() {
  const { ws, shell } = useOutletContext();
  const base = `/workspaces/${ws.id}/crm`;
  const [tab, setTab] = useState("today");
  const [who, setWho] = useState("everyone");
  const [mine, setMine] = useState(null); // { week, overdue, done }
  const [ai, setAi] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [agent, setAgent] = useState("");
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
    const asked = Promise.all([page("week", { status: "pending", start: today, end: startOfDay(7).toISOString() }), page("overdue", { status: "pending", end: today }),
      page("done", { status: "done", start: startOfDay(-14).toISOString() })]);
    if (held.week && held.overdue && held.done) setMine(held);
    asked.then(([week, overdue, done]) => { setMine({ week, overdue, done }); setError(""); })
      .catch((e) => setError(formatError(e.response?.data?.detail || e.message)));
    cachedGet(`/workspaces/${ws.id}/ai-ops/today`, undefined, (data) => {
      setDaily(data.settings || null);
      setAi((data.actions || []).filter((action) => ["call", "email"].includes(action.kind) && ["scheduled", "awaiting_approval", "running", "in_progress"].includes(action.status) && action.scheduled_for));
      setMeetings((Array.isArray(data.meetings) ? data.meetings : []).filter((meeting) => meeting.start && ["proposed", "confirmed", "link_sent"].includes(meeting.status)));
      const callers = (Array.isArray(data.agents) ? data.agents : []).filter((item) => item.enabled !== false);
      setAgent((callers.find((item) => (item.actions || []).includes("call")) || callers[0])?.name || "");
    }).catch(() => {});
  }, [base, ws.id]);
  useEffect(() => { load(); }, [load, revision]);
  useEffect(() => {
    const changed = () => setRevision((value) => value + 1);
    window.addEventListener("arevei:follow-up-changed", changed); window.addEventListener("arevei:manager-changed", changed);
    return () => { window.removeEventListener("arevei:follow-up-changed", changed); window.removeEventListener("arevei:manager-changed", changed); };
  }, []);

  const rows = useMemo(() => {
    const human = (item, done) => ({ key: `r-${item.id}`, id: item.id, at: item.scheduled_time, leadId: item.lead_id, lead: item.lead_name, text: done && item.outcome ? `${item.title} — ${item.outcome}` : item.title, by: "you", pill: "You", kind: taskKind(item.title), open: item.lead_available !== false });
    const meet = (meeting) => ({ key: `m-${meeting.id}`, at: meeting.start, leadId: meeting.lead_id, lead: meeting.lead_name || meeting.name || "Meeting", by: "you", pill: "You", kind: "meeting", meeting: true, open: Boolean(meeting.lead_id),
      text: `Meeting${meeting.title ? `: ${meeting.title}` : ""}${meeting.status === "proposed" ? " · time proposed, not confirmed yet" : ""}` });
    const robot = (action) => ({ key: `a-${action.id}`, at: action.scheduled_for, leadId: action.lead_id, lead: action.lead_name, by: "ai", open: true,
      text: `${action.kind === "call" ? "AI call" : "Email"}: ${action.reason || action.purpose_label || "planned by your AI Manager"}`, pill: `AI · ${action.agent_name || "Manager"}`, waiting: action.status === "awaiting_approval" });
    const tomorrow = startOfDay(1).toISOString();
    const weekEnd = startOfDay(7).toISOString();
    const week = [...(mine?.week.items || []).map((item) => human(item)), ...meetings.map(meet).filter((row) => row.at >= startOfDay().toISOString() && row.at < weekEnd)];
    const aiToday = ai.map(robot).filter((row) => row.at < tomorrow);
    const sort = (list) => [...list].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return {
      today: sort([...week.filter((row) => row.at < tomorrow), ...aiToday]),
      overdue: sort((mine?.overdue.items || []).map((item) => human(item))),
      week: sort([...week, ...aiToday]),
      done: [...(mine?.done.items || [])].sort((a, b) => String(b.scheduled_time).localeCompare(String(a.scheduled_time))).map((item) => human(item, true)),
    };
  }, [mine, ai, meetings]);
  const shown = rows[tab].filter((row) => who === "everyone" || (who === "mine" ? row.by === "you" : row.by === "ai"));
  const firstOverdue = rows.overdue[0];
  const finish = async (event) => {
    event.preventDefault();
    try { await api.patch(`${base}/reminders/${closing.id}`, { status: "done", outcome: outcome.trim() }); toast.success("Outcome recorded"); setClosing(null); setOutcome(""); setRevision((value) => value + 1); shell?.reloadCounts?.(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
  };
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
  const silent = (row) => { const days = Math.floor((Date.now() - new Date(row.at).getTime()) / 86400000); return days >= 1 ? `${days} day${days === 1 ? "" : "s"} overdue` : `due ${dayLabel(row.at).toLowerCase()}`; };
  const leadLink = (id) => `/app/w/${ws.id}/leads/${id}`;
  const TABS = [["today", "Today", rows.today.length], ["overdue", "Overdue", mine?.overdue.total ?? rows.overdue.length], ["week", "This week", rows.week.length], ["done", "Done", null]];

  return <div className="sm ld fu">
    <header className="ld-head"><div><h1>Follow-ups</h1><p>Calls, meetings and tasks due — yours and the AI’s.</p></div>
      <div className="ld-head-actions"><button type="button" className="ld-btn" data-kind="primary" data-size="lg" onClick={() => setAdding(true)}>+ Add follow-up</button></div></header>
    <div className="fu-bar">
      <div role="tablist" aria-label="When" className="ld-tabs">{TABS.map(([key, label, count]) => <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)}>{label}{count != null ? ` ${count}` : ""}</button>)}</div>
      <div role="tablist" aria-label="Whose" className="ld-tabs">{[["everyone", "Everyone"], ["mine", "Mine"], ["ai", "AI"]].map(([key, label]) => <button key={key} role="tab" type="button" aria-selected={who === key} onClick={() => setWho(key)}>{label}</button>)}</div>
    </div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="fu-split">
      <section className="fu-list" aria-label={{ today: "Due today", overdue: "Overdue", week: "Due this week", done: "Done" }[tab]}>
        {!mine && !error ? <p className="fu-empty"><Loader2 size={16} className="sm-spin" /> Loading follow-ups…</p> : shown.length === 0 ? <p className="fu-empty">{tab === "done" ? "Nothing has been marked done in the last two weeks." : tab === "overdue" ? "Nothing is overdue." : "Nothing is due. New follow-ups appear here when you or your AI Manager plan them."}</p> : <ol>
          {shown.map((row) => <li key={row.key}>
            <span className="fu-time" data-late={tab === "overdue" || undefined}>{tab === "today" ? clock(row.at) : dayLabel(row.at, true)}</span>
            <span>{row.open ? <Link to={leadLink(row.leadId)}>{row.lead}</Link> : <b>{row.lead}</b>}<span>{row.text}</span></span>
            <span className="fu-end">{row.waiting && <span className="ld-pill" data-tone="proposal">Needs approval</span>}<span className="fu-pill" data-by={row.by} data-kind={row.kind}>{row.pill}</span>
              {row.by === "you" && !row.meeting && tab !== "done" && <button type="button" className="ld-mini" onClick={() => { setClosing(row); setOutcome(""); }}>Done</button>}</span>
          </li>)}
        </ol>}
        {tab === "week" && mine && <p className="fu-note">AI calls and emails are shown for today only. The AI plans one day at a time, so the rest of the week fills in day by day.</p>}
      </section>
      <div className="fu-side">
        <section className="fu-card"><h2>Overdue</h2>
          {firstOverdue ? <><p><b>{firstOverdue.lead}</b>: {firstOverdue.text} — {silent(firstOverdue)}.{rows.overdue.length > 1 ? ` ${rows.overdue.length - 1} more overdue.` : ""}</p>
            <div className="fu-card-actions">{firstOverdue.open && <button type="button" className="ld-btn" data-kind="primary" disabled={calling === firstOverdue.key} onClick={() => letAiCall(firstOverdue)}>{calling === firstOverdue.key ? "Starting the call…" : `Let ${agent || "the AI"} call them`}</button>}
              <button type="button" className="ld-btn" data-kind={firstOverdue.open ? undefined : "primary"} onClick={() => { setClosing(firstOverdue); setOutcome(""); }}>Record outcome</button>{firstOverdue.open && <Link className="ld-btn" to={leadLink(firstOverdue.leadId)}>Open lead</Link>}</div></>
            : <p className="ld-muted">Nothing is overdue.</p>}</section>
        {daily && <section className="fu-card" data-testid="fu-how"><h2>How follow-ups work</h2>
          {daily.enabled ? <p className="ld-muted">The AI prepares a plan every day{daily.run_time ? ` at ${daily.run_time}` : ""}. {daily.plan_approval === "auto" ? "The plan starts without waiting for you." : "Nothing in it starts until you approve the plan."} AI calls {HOW[daily.calls] || HOW.auto}; AI emails {HOW[daily.lead_emails] || HOW.auto}. Follow-ups you add here stay yours to do. <Link to={`/app/w/${ws.id}/daily-plan`}>Open today’s plan</Link></p>
            : <p className="ld-muted">The daily run is off, so the AI is not planning calls or emails. Follow-ups you add here are reminders for you. <Link to={`/app/w/${ws.id}/agents/autonomy`}>Turn on the daily run</Link></p>}</section>}
      </div>
    </div>
    {adding && <AddFollowUp base={base} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setRevision((value) => value + 1); shell?.reloadCounts?.(); }} />}
    {closing && <div className="sm ld-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) setClosing(null); }}>
      <form className="ld-dialog" role="dialog" aria-modal="true" aria-labelledby="fu-done" onSubmit={finish}>
        <h2 id="fu-done">{closing.lead}: {closing.text}</h2>
        <label className="sm-field">What happened?<input className="sm-input" autoFocus value={outcome} onChange={(event) => setOutcome(event.target.value)} placeholder="For example: spoke to her, wants the proposal by Friday" maxLength={1000} /></label>
        <div className="ld-dialog-actions"><button type="button" className="ld-btn" onClick={() => setClosing(null)}>Cancel</button><button type="submit" className="ld-btn" data-kind="primary">Mark done</button></div>
      </form></div>}
  </div>;
}
