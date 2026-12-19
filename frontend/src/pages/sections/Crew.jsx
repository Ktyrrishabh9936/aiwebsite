import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { MessageSquare } from "lucide-react";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { Bone } from "../../components/Skeleton";
import { Face, fail } from "./CrewChat";
import CrewFlow, { Feed, FeedChangeModal, OpenAgent, clock } from "./CrewFlow";
import CrewTimeline from "./CrewTimeline";
import "../../styles/salesmars.css";
import "./Crew.css";
import "./CrewFlow.css";
import "./CrewPage.css";

// Where each lead source is set up (Settings → Lead sources).
const SOURCE_SETUP = { meta: "sheet", sheet: "sheet", website_chat: "chat", booking: "booking", landing_form: "forms", inbound: "forms" };
const SECTIONS = [["crew-team", "Team"], ["crew-flow", "Flow"], ["crew-timeline", "Timeline"], ["crew-activity", "Activity"]];

/** What one agent is doing right now, from the live feed: on a call, waiting steps, or the next one. */
export function agentStatus(agent, feed) {
  if (!agent.enabled) return { text: "Switched off", tone: "off" };
  if (agent.setup_needed) return { text: "Tell it what to do", tone: "warn" };
  const mine = (feed?.items || []).filter((row) => row.agent?.id === agent.id);
  const running = mine.find((row) => row.state === "running");
  if (running) return { text: `${running.title} · ${running.lead_name}`, tone: "live" };
  const waiting = mine.filter((row) => row.state === "upcoming");
  if (waiting.length) return { text: `${waiting.length} waiting · next ${clock(waiting[0].at)}`, tone: undefined };
  const done = mine.filter((row) => row.state === "done").length;
  return { text: done ? `${done} done today` : "Nothing waiting", tone: "muted" };
}

/** Numbers for one agent's card: its last 7 days from the team data, and what waits for it from the live feed. */
function cardNumbers(agent, team, feed) {
  const mine = (feed?.items || []).filter((row) => row.agent?.id === agent.id);
  const waiting = mine.filter((row) => row.state === "upcoming" || row.state === "needs_you").length;
  const today = mine.filter((row) => row.state === "done").length;
  const activity = agent.activity || {};
  if (agent.role === "first_call") {
    const calling = team?.performance?.calling || {};
    return [["Calls · 7 days", calling.first_calls_placed ?? activity.calls_placed ?? 0], ["Answered", calling.first_calls_answered ?? activity.calls_answered ?? 0], ["Waiting", waiting]];
  }
  if (agent.role === "strategist") {
    const strategist = team?.performance?.strategist || {};
    return [["Plans · 7 days", strategist.plans_written ?? 0], ["Approved", strategist.approved ?? 0], ["Insights", strategist.insights ?? 0]];
  }
  return [["Done · 7 days", activity.done || 0], ["Today", today], ["Waiting", waiting]];
}

function AgentCard({ agent, team, feed, onOpen, onChat }) {
  const status = agentStatus(agent, feed);
  const mine = (feed?.items || []).filter((row) => row.agent?.id === agent.id && (row.state === "upcoming" || row.state === "needs_you"));
  const next = mine[0];
  return <article className="ct-card" data-off={!agent.enabled || undefined} data-tone={status.tone} data-testid={`agent-${agent.role}`}>
    <button type="button" className="ct-card-hit" onClick={() => onOpen(agent.id)} aria-label={`Open ${agent.name}`} />
    <header><Face agent={agent} size={48} /><div><b className="cr-name">{agent.name}</b><small>{agent.setup_needed ? "New agent" : agent.title || agent.role_label || agent.description}</small></div>
      <span className="ct-state" data-tone={status.tone}>{status.tone === "live" ? "Working" : !agent.enabled ? "Off" : status.tone === "warn" ? "Set up" : mine.length ? "Planned" : "Ready"}</span></header>
    <p className="ct-now">{feed ? status.text : <Bone w="70%" h={12} />}</p>
    <p className="ct-next">{next ? <>Next: <b>{next.title}</b> · {next.lead_name} · {clock(next.at)}</> : agent.description || "Nothing planned yet"}</p>
    <dl className="ct-nums">{cardNumbers(agent, team, feed).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {agent.stages?.length > 0 && <p className="ct-stages">{agent.stages.slice(0, 4).map((stage) => <span key={stage.key}>{stage.label}</span>)}{agent.stages.length > 4 && <span>+{agent.stages.length - 4}</span>}</p>}
    <footer><button type="button" className="cw-btn" data-size="sm" onClick={() => onOpen(agent.id)}>Open</button>
      <button type="button" className="cw-btn" data-size="sm" onClick={() => onChat(agent.id)}><MessageSquare size={14} aria-hidden="true" /> Chat</button></footer>
  </article>;
}

function TeamGrid({ team, feed, onOpen, onChat, onNew, creating }) {
  if (!team) return <div className="ct-grid" aria-busy="true" aria-label="Your AI crew">
    {Array.from({ length: 6 }, (_, i) => <span key={i} className="ct-card ct-skel"><span className="ct-skel-head"><Bone w={48} h={48} r={14} /><span><Bone w={110} h={14} /><Bone w={150} h={11} /></span></span><Bone w="80%" h={12} /><Bone w="60%" h={12} /><Bone w="100%" h={44} r={10} /></span>)}
  </div>;
  return <div className="ct-grid" aria-label="Your AI crew">
    {team.agents.map((agent) => <AgentCard key={agent.id} agent={agent} team={team} feed={feed} onOpen={onOpen} onChat={onChat} />)}
    <button type="button" className="ct-card ct-new" onClick={onNew} disabled={creating}><span className="ct-plus" aria-hidden="true">+</span><b>{creating ? "Creating…" : "New agent"}</b><small>For any job you describe in a chat</small></button>
  </div>;
}

function Kpis({ flow, feed }) {
  const counts = feed?.counts || {};
  if (!flow) return <div className="ct-kpis" aria-busy="true">{Array.from({ length: 5 }, (_, i) => <span key={i} className="ct-kpi"><Bone w={50} h={26} /><Bone w={110} h={12} /></span>)}</div>;
  const calls = flow.calling?.today || {};
  const tiles = [["New leads today", flow.leads_today || 0], ["Calls today", calls.placed || 0, `${calls.answered || 0} answered`],
    ["Happening now", counts.running || 0, null, counts.running ? "live" : undefined], ["Coming up · 7 days", counts.upcoming || 0],
    ["Need you", counts.needs_you || 0, null, counts.needs_you ? "warn" : undefined]];
  return <div className="ct-kpis" aria-live="polite">{tiles.map(([label, value, sub, tone]) => <div key={label} className="ct-kpi" data-tone={tone}><b>{value}</b><span>{label}</span>{sub && <small>{sub}</small>}</div>)}</div>;
}

/** AI crew: one scrolling page. The numbers, the team as cards, the flow canvas, the timeline of planned work, and the activity. */
export default function Crew() {
  const { ws } = useOutletContext();
  const base = `/app/w/${ws.id}`;
  const navigate = useNavigate();
  const [team, setTeam] = useState(null);
  const [flow, setFlow] = useState(null);
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [change, setChange] = useState(null);
  const [who, setWho] = useState("");

  const loadTeam = useCallback(() => cachedGet(`/workspaces/${ws.id}/ai-agents`, undefined, (data) => setTeam(data)).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  const loadFlow = useCallback(() => api.get(`/workspaces/${ws.id}/ai-crew/flow`).then(({ data }) => { setFlow(data); setError(""); }).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  const loadFeed = useCallback(() => api.get(`/workspaces/${ws.id}/ai-crew/feed`, { params: { days: 7 } }).then(({ data }) => setFeed(data)).catch(() => setFeed((current) => current || { items: [], counts: {} })), [ws.id]);
  const reload = useCallback(() => { loadFlow(); loadFeed(); }, [loadFlow, loadFeed]);
  useEffect(() => {
    loadTeam(); reload();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") reload(); }, 30000);
    return () => window.clearInterval(timer);
  }, [loadTeam, reload]);

  const openAgent = useCallback((id) => navigate(`${base}/agents/team/${id}`), [navigate, base]);
  const chatWith = useCallback((id) => navigate(`${base}/agents/team/${id}?tab=chat`), [navigate, base]);
  const newAgent = async () => {
    setCreating(true);
    try { const { data } = await api.post(`/workspaces/${ws.id}/ai-agents/new`); setTeam(data); if (data.created_id) openAgent(data.created_id); }
    catch (e) { fail(e); } finally { setCreating(false); }
  };
  const shown = useMemo(() => (feed && who ? { ...feed, items: feed.items.filter((row) => row.agent?.id === who) } : feed), [feed, who]);
  const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return <OpenAgent.Provider value={openAgent}>
    <div className="sm cw ct-page">
      <header className="ct-head">
        <div><h1>AI crew</h1><p>Your agents, how every lead is handled, and everything they will do next. Click any box or bar to see and change it.</p></div>
        <nav className="ct-jump" aria-label="On this page">{SECTIONS.map(([id, label]) => <button key={id} type="button" onClick={() => jump(id)}>{label}</button>)}</nav>
      </header>
      {error && <p role="alert" className="sm-alert">{error}</p>}
      <Kpis flow={flow} feed={feed} />

      <section id="crew-team" className="ct-section" aria-labelledby="crew-team-h">
        <div className="ct-section-head"><div><h2 id="crew-team-h">Your team</h2><p>Each agent does its own job. Open one to teach it, see its playbook and its work.</p></div></div>
        <TeamGrid team={team} feed={feed} onOpen={openAgent} onChat={chatWith} onNew={newAgent} creating={creating} />
      </section>

      <section id="crew-flow" className="ct-section" aria-labelledby="crew-flow-h">
        <div className="ct-section-head"><div><h2 id="crew-flow-h">How every lead is handled</h2><p>The real flow your crew runs. Click a box for its settings, links, rule and the leads that went through it. Drag boxes to arrange them.</p></div></div>
        <CrewFlow ws={ws} base={base} flow={flow} feed={feed} error="" reload={reload} onConnect={(key) => navigate(`${base}/settings?source=${SOURCE_SETUP[key] || "sheet"}`)} />
      </section>

      <section id="crew-timeline" className="ct-section" aria-labelledby="crew-timeline-h">
        <div className="ct-section-head"><div><h2 id="crew-timeline-h">Timeline</h2><p>Everything the crew has done today and plans for the next days, one row per agent. Drag a bar to move it, drop it on another row to hand it over, click it to change or skip.</p></div></div>
        <CrewTimeline ws={ws} base={base} flow={flow} feed={feed} onChangeRow={setChange} onSaved={reload} />
      </section>

      <section id="crew-activity" className="ct-section" aria-labelledby="crew-activity-h">
        <div className="ct-section-head"><div><h2 id="crew-activity-h">Activity</h2><p>Now, waiting for you, coming up and done today.</p></div>
          <label className="ct-filter">Show<select className="cw-input" data-size="sm" value={who} onChange={(event) => setWho(event.target.value)}>
            <option value="">Everyone</option>{(team?.agents || []).map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label></div>
        <div className="ct-activity"><Feed feed={shown} agents={flow?.agents} onChange={setChange} /></div>
      </section>
      {change && <FeedChangeModal ws={ws} flow={flow || { agents: [] }} row={change} onClose={() => setChange(null)} onSaved={reload} />}
    </div>
  </OpenAgent.Provider>;
}
