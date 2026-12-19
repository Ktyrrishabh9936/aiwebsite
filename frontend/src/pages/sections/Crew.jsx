import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { Bone } from "../../components/Skeleton";
import { Face, fail } from "./CrewChat";
import CrewFlow, { Feed, FeedChangeModal, OpenAgent, clock } from "./CrewFlow";
import "../../styles/salesmars.css";
import "./Crew.css";
import "./CrewFlow.css";

const TABS = [["flows", "Flows"], ["activity", "Activity"]];
// Where each lead source is set up (Settings → Lead sources).
const SOURCE_SETUP = { meta: "sheet", sheet: "sheet", website_chat: "chat", booking: "booking", landing_form: "forms", inbound: "forms" };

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

function TeamStrip({ team, feed, onOpen, onNew, creating }) {
  if (!team) return <div className="ct-team" aria-busy="true" aria-label="Your AI crew">
    {Array.from({ length: 7 }, (_, i) => <span key={i} className="ct-agent ct-skel"><Bone w={40} h={40} r={12} /><span><Bone w="60%" h={13} /><Bone w="80%" h={11} /><Bone w="70%" h={11} /></span></span>)}
  </div>;
  return <nav className="ct-team" aria-label="Your AI crew">
    {team.agents.map((agent) => {
      const status = agentStatus(agent, feed);
      return <button key={agent.id} type="button" className="ct-agent" data-off={!agent.enabled || undefined} data-tone={status.tone} data-testid={`agent-${agent.role}`} onClick={() => onOpen(agent.id)}>
        <Face agent={agent} size={40} />
        <span><b className="cr-name">{agent.name}</b><small>{agent.setup_needed ? "New agent" : agent.builtin ? agent.title : agent.description || agent.title}</small>
          <i>{feed ? status.text : <Bone w="70%" h={11} />}</i></span>
      </button>;
    })}
    <button type="button" className="ct-agent ct-new" onClick={onNew} disabled={creating}><span className="ct-plus" aria-hidden="true">+</span><span><b>{creating ? "Creating…" : "New agent"}</b><small>For any job you describe</small></span></button>
  </nav>;
}

/** AI crew: the whole team on top (each opens its own page), then the flows and the activity. */
export default function Crew() {
  const { ws } = useOutletContext();
  const base = `/app/w/${ws.id}`;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([key]) => key === params.get("tab")) ? params.get("tab") : "flows";
  const [team, setTeam] = useState(null);
  const [flow, setFlow] = useState(null);
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [change, setChange] = useState(null);
  const [who, setWho] = useState("");

  const loadTeam = useCallback(() => cachedGet(`/workspaces/${ws.id}/ai-agents`, undefined, (data) => setTeam(data)).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  const loadFlow = useCallback(() => api.get(`/workspaces/${ws.id}/ai-crew/flow`).then(({ data }) => { setFlow(data); setError(""); }).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  const loadFeed = useCallback(() => api.get(`/workspaces/${ws.id}/ai-crew/feed`).then(({ data }) => setFeed(data)).catch(() => setFeed((current) => current || { items: [], counts: {} })), [ws.id]);
  const reload = useCallback(() => { loadFlow(); loadFeed(); }, [loadFlow, loadFeed]);
  useEffect(() => {
    loadTeam(); reload();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") reload(); }, 30000);
    return () => window.clearInterval(timer);
  }, [loadTeam, reload]);

  const openAgent = useCallback((id) => navigate(`${base}/agents/team/${id}`), [navigate, base]);
  const newAgent = async () => {
    setCreating(true);
    try { const { data } = await api.post(`/workspaces/${ws.id}/ai-agents/new`); setTeam(data); if (data.created_id) openAgent(data.created_id); }
    catch (e) { fail(e); } finally { setCreating(false); }
  };
  const shown = useMemo(() => (feed && who ? { ...feed, items: feed.items.filter((row) => row.agent?.id === who) } : feed), [feed, who]);

  return <OpenAgent.Provider value={openAgent}>
    <div className="sm cw cr-page cf-wrap">
      <header className="cf-top">
        <div><h1>AI crew</h1><p>Your agents and how every lead is handled. Open an agent to see what it knows and teach it.</p></div>
      </header>
      <TeamStrip team={team} feed={feed} onOpen={openAgent} onNew={newAgent} creating={creating} />
      <div className="ct-tabs" role="tablist" aria-label="AI crew">
        {TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setParams(key === "flows" ? {} : { tab: key }, { replace: true })}>
          {label}{key === "activity" && feed?.counts?.needs_you ? <span className="ct-badge">{feed.counts.needs_you}</span> : null}</button>)}
      </div>
      {tab === "flows" ? <CrewFlow ws={ws} base={base} flow={flow} feed={feed} error={error} reload={reload} onConnect={(key) => navigate(`${base}/settings?source=${SOURCE_SETUP[key] || "sheet"}`)} />
        : <div className="ct-activity">
          {error && <p role="alert" className="sm-alert">{error}</p>}
          <label className="ct-filter">Show<select className="cw-input" data-size="sm" value={who} onChange={(event) => setWho(event.target.value)}>
            <option value="">Everyone</option>{(team?.agents || []).map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>
          <Feed feed={shown} agents={flow?.agents} onChange={setChange} />
        </div>}
      {change && <FeedChangeModal ws={ws} flow={flow || { agents: [] }} row={change} onClose={() => setChange(null)} onSaved={reload} />}
    </div>
  </OpenAgent.Provider>;
}
