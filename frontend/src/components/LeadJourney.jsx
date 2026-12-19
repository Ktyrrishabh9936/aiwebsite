import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Bell, CalendarDays, CheckSquare, Flag, HelpCircle, Mail, MessageCircle, Phone, StickyNote, Zap } from "lucide-react";
import api from "../lib/api";
import { Bone } from "./Skeleton";
import { FeedChangeModal, clock, failToast } from "./StepChange";
import "./LeadJourney.css";

const ICON = { start: Zap, call: Phone, email: Mail, whatsapp: MessageCircle, note: StickyNote, stage: Flag, qualify: HelpCircle, meeting: CalendarDays, notify: Bell, task: CheckSquare };
const STATE_TEXT = { running: "Now", needs_you: "Needs you", upcoming: "Planned", done: "Done", failed: "Didn’t work", skipped: "Skipped" };
const LANES = [["call", "Calls", ["call"]], ["message", "Messages", ["email", "whatsapp", "note", "notify"]], ["stage", "Stage", ["start", "stage", "qualify"]],
  ["meeting", "Meetings", ["meeting"]], ["plan", "AI plan", ["task"]]];
const laneOf = (row) => (row.source === "action" && !["call", "email", "whatsapp"].includes(row.kind) ? "plan" : (LANES.find(([, , kinds]) => kinds.includes(row.kind)) || LANES[4])[0]);
const OPEN = new Set(["upcoming", "needs_you", "running"]);
/** Each stage move: from and to, when, who moved it and why. */
function StageStory({ rows }) {
  if (!rows?.length) return null;
  return <div className="lj-stages" data-testid="lead-stage-story"><h3>How the stage changed</h3>
    <ol>{rows.map((row, index) => <li key={`${row.at}-${index}`}>
      <time dateTime={row.at}>{dayText(row.at)}, {new Date(row.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase()}</time>
      <div><p><b>{row.from_label ? `${row.from_label} → ${row.to_label}` : `Moved to ${row.to_label}`}</b><span className="lj-agent">{row.by}{row.how ? ` · ${row.how}` : ""}</span></p>
        <p className="lj-text">{row.why ? `Why: ${row.why}` : "No reason was recorded."}</p></div>
    </li>)}</ol></div>;
}

const dayText = (value) => new Date(value).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });

/** The lead's path as milestones: arrived, calls, qualified?, messages, stage moves, meeting, and the next planned step. */
function milestones(events) {
  const done = events.filter((row) => !OPEN.has(row.state));
  const out = [];
  const first = done.find((row) => row.kind === "start");
  if (first) out.push({ key: "start", title: "Arrived", text: first.text, state: "done" });
  const calls = done.filter((row) => row.kind === "call");
  if (calls.length) out.push({ key: "calls", title: calls.length === 1 ? "1 call" : `${calls.length} calls`, text: calls[calls.length - 1].title.replace(/^AI call · ?/, "") || "Called", state: "done" });
  const verdict = done.filter((row) => row.kind === "qualify").pop();
  if (verdict) out.push({ key: "qualify", title: verdict.title, text: verdict.text.split(" · ")[0], state: "done", tone: verdict.tone });
  const messages = done.filter((row) => ["email", "whatsapp"].includes(row.kind));
  if (messages.length) out.push({ key: "messages", title: messages.length === 1 ? "1 message" : `${messages.length} messages`, text: messages[messages.length - 1].title, state: "done" });
  const stage = done.filter((row) => row.kind === "stage").pop();
  if (stage) out.push({ key: "stage", title: stage.title, text: clock(stage.at), state: "done" });
  const meeting = events.filter((row) => row.kind === "meeting").pop();
  if (meeting) out.push({ key: "meeting", title: "Meeting", text: meeting.text, state: OPEN.has(meeting.state) ? meeting.state : "done" });
  if (out.length) out[out.length - 1] = { ...out[out.length - 1], current: true };
  const next = events.find((row) => OPEN.has(row.state) && row.kind !== "meeting");
  if (next) out.push({ key: "next", title: `Next: ${next.title}`, text: `${clock(next.at)}${next.agent ? ` · ${next.agent}` : ""}`, state: next.state, next, isNext: true });
  return out;
}

function Chart({ events, now, onPick, picked }) {
  const times = events.map((row) => new Date(row.at).getTime());
  const nowAt = new Date(now).getTime();
  const lo = Math.min(...times, nowAt);
  const hi = Math.max(...times, nowAt);
  const pad = Math.max((hi - lo) * 0.04, 30 * 60000);
  const from = lo - pad;
  const to = hi + pad;
  const pct = (value) => `${((new Date(value).getTime() - from) / (to - from)) * 100}%`;
  const span = to - from;
  const step = span > 20 * 86400000 ? 7 * 86400000 : span > 3 * 86400000 ? 86400000 : span > 18 * 3600000 ? 6 * 3600000 : span > 4 * 3600000 ? 3600000 : 15 * 60000;
  const ticks = [];
  for (let at = Math.ceil(from / step) * step; at <= to && ticks.length < 14; at += step) ticks.push(at);
  const label = (at) => (step >= 86400000 ? new Date(at).toLocaleDateString([], { day: "numeric", month: "short" }) : new Date(at).toLocaleTimeString([], { hour: "numeric", minute: step < 3600000 ? "2-digit" : undefined }).toLowerCase());
  const lanes = LANES.filter(([key]) => events.some((row) => laneOf(row) === key));
  return <div className="lj-chart" role="img" aria-label="Chart of this lead's events over time">
    <div className="lj-axis">{ticks.map((at) => <span key={at} style={{ left: pct(at) }}>{label(at)}</span>)}</div>
    {lanes.map(([key, title]) => <div key={key} className="lj-lane"><span className="lj-lane-name">{title}</span>
      <div className="lj-track">
        {ticks.map((at) => <i key={at} className="lj-grid" style={{ left: pct(at) }} />)}
        {events.filter((row) => laneOf(row) === key).map((row) => {
          const Icon = ICON[row.kind] || CheckSquare;
          return <button key={row.n} type="button" className="lj-dot" data-state={row.state} data-tone={row.tone || undefined} data-picked={picked === row.n || undefined} style={{ left: pct(row.at) }}
            onClick={() => onPick(row.n)} title={`${row.title} · ${clock(row.at)}${row.agent ? ` · ${row.agent}` : ""}`} aria-label={`${row.title}, ${STATE_TEXT[row.state]}, ${clock(row.at)}`}><Icon size={12} aria-hidden="true" /></button>;
        })}
      </div></div>)}
    <i className="lj-now" style={{ left: `calc(96px + (100% - 96px) * ${(nowAt - from) / (to - from)})` }}><span>Now</span></i>
  </div>;
}

/** A lead's whole story: the path it took, a chart of every event, and the full list with the agent who did each step. Owner only. */
export default function LeadJourney({ wsId, leadId, revision = 0 }) {
  const [data, setData] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [picked, setPicked] = useState(null);
  const [change, setChange] = useState(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => api.get(`/workspaces/${wsId}/ai-crew/leads/${leadId}/journey`).then(({ data: result }) => setData({ counts: {}, now: new Date().toISOString(), ...result, events: Array.isArray(result?.events) ? result.events : [] }))
    .catch((e) => { if ([401, 403, 404].includes(e.response?.status)) setHidden(true); else setData({ events: [], counts: {}, now: new Date().toISOString() }); }), [wsId, leadId]);
  useEffect(() => { setData(null); setHidden(false); load(); }, [load, revision]);
  useEffect(() => {
    const onChange = () => load();
    window.addEventListener("arevei:follow-up-changed", onChange);
    return () => window.removeEventListener("arevei:follow-up-changed", onChange);
  }, [load]);
  const path = useMemo(() => (data ? milestones(data.events) : []), [data]);
  const days = useMemo(() => {
    if (!data) return [];
    const groups = [];
    data.events.forEach((row) => {
      const key = OPEN.has(row.state) && row.state !== "running" ? "Planned" : dayText(row.at);
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.rows.push(row); else groups.push({ key, rows: [row] });
    });
    return groups;
  }, [data]);
  if (hidden) return null;
  const pick = (n) => { setPicked(n); document.getElementById(`lj-ev-${n}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }); };
  const rowFor = (row) => ({ id: `${row.source}:${row.id}`, source: row.source, at: row.at, title: row.title, lead_name: data.lead_name, detail: row.text, agent: { name: row.agent } });
  const approve = async (row) => {
    setBusy(row.id);
    try { await api.post(`/workspaces/${wsId}/ai-ops/actions/${row.id}/approve`, {}); toast.success("Approved. Your crew does it now."); load(); }
    catch (e) { failToast(e); } finally { setBusy(""); }
  };
  const counts = data?.counts || {};
  return <section className="ld-box lj" aria-labelledby="lj-title">
    <div className="lj-head"><div><h2 id="lj-title">Journey</h2><p>Everything your crew did for this lead and what it will do next.</p></div>
      {data && <p className="lj-counts"><span>{counts.done || 0} done</span>{counts.running ? <span data-state="running">{counts.running} now</span> : null}
        <span data-state="upcoming">{(counts.upcoming || 0)} planned</span>{counts.needs_you ? <span data-state="needs_you">{counts.needs_you} need you</span> : null}</p>}</div>
    {!data ? <div className="lj-wait" aria-busy="true"><Bone w="100%" h={56} r={12} /><Bone w="100%" h={120} r={12} /><Bone w="70%" h={14} /><Bone w="60%" h={14} /></div> : !data.events.length ? <p className="ld-muted">Nothing recorded yet.</p> : <>
      <ol className="lj-path" aria-label="The lead's path">{path.map((step) => <li key={step.key} data-state={step.state} data-current={step.current || undefined} data-next={step.isNext || undefined} data-tone={step.tone || undefined}>
        <b>{step.title}</b><small>{step.text}</small>
        {step.isNext && step.next.editable && <button type="button" className="ld-btn" data-size="sm" onClick={() => setChange(rowFor(step.next))}>Change</button>}</li>)}</ol>
      <StageStory rows={data.stages} />
      <Chart events={data.events} now={data.now} onPick={pick} picked={picked} />
      <div className="lj-list">{days.map((group) => <div key={group.key} className="lj-day"><h3 data-planned={group.key === "Planned" || undefined}>{group.key}</h3>
        <ol>{group.rows.map((row) => {
          const Icon = ICON[row.kind] || CheckSquare;
          return <li key={row.n} id={`lj-ev-${row.n}`} data-state={row.state} data-tone={row.tone || undefined} data-picked={picked === row.n || undefined}>
            <time dateTime={row.at}>{new Date(row.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase()}{group.key === "Planned" ? <small>{dayText(row.at)}</small> : null}</time>
            <span className="lj-icon" aria-hidden="true"><Icon size={15} /></span>
            <div><p><b>{row.title}</b>{row.agent ? <span className="lj-agent">{row.agent}</span> : null}{row.state !== "done" ? <span className="lj-state" data-state={row.state}>{STATE_TEXT[row.state]}</span> : null}</p>
              {row.text && <p className="lj-text">{row.text}</p>}
              {(row.recording || row.join) && <p className="lj-links">{row.recording && <a href={row.recording} target="_blank" rel="noreferrer">Listen to the call</a>}{row.join && <a href={row.join} target="_blank" rel="noreferrer">Join link</a>}</p>}</div>
            <span className="lj-actions">{row.approvable && <button type="button" className="ld-btn" data-size="sm" data-kind="primary" disabled={busy === row.id} onClick={() => approve(row)}>{busy === row.id ? "…" : "Approve"}</button>}
              {row.editable && <button type="button" className="ld-btn" data-size="sm" onClick={() => setChange(rowFor(row))}>Change</button>}</span>
          </li>;
        })}</ol></div>)}</div>
    </>}
    {change && <FeedChangeModal ws={{ id: wsId }} flow={{ agents: [] }} row={change} onClose={() => setChange(null)} onSaved={load} />}
  </section>;
}
