import { useCallback, useEffect, useState } from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { Bone } from "../../components/Skeleton";
import { fail } from "./CrewChat";
import CrewFlow, { FeedChangeModal, OpenAgent } from "./CrewFlow";
import CrewTimeline from "./CrewTimeline";
import CrewTeam from "./CrewTeam";
import CrewActivity from "./CrewActivity";
import "../../styles/salesmars.css";
import "./Crew.css";
import "./CrewFlow.css";
import "./CrewPage.css";

export { agentStatus } from "./CrewTeam";

// Where each lead source is set up (Settings → Lead sources).
const SOURCE_SETUP = { meta: "sheet", sheet: "sheet", website_chat: "chat", booking: "booking", landing_form: "forms", inbound: "forms" };
const VIEWS = [["team", "Team"], ["flow", "Flow"], ["timeline", "Timeline"], ["activity", "Activity"]];
const INTRO = {
  team: "Each agent does its own job. Open one to see how it works, what it may do, and to teach it.",
  flow: "The real flow your crew runs. Green parts work, red parts need setting up. Click a box for its settings, links, rule and leads; press + to plan a path with AI.",
  timeline: "Everything the crew has done today and plans next, one row per agent. One pill can hold many leads: open it to see them, move or skip them.",
  activity: "The sales strategist’s plans, newest first, then the work: now, waiting for you, coming up and done.",
};

function Kpis({ flow, feed, questions }) {
  const counts = feed?.counts || {};
  if (!flow) return <div className="ct-kpis" aria-busy="true">{Array.from({ length: 5 }, (_, i) => <span key={i} className="ct-kpi"><Bone w={50} h={26} /><Bone w={110} h={12} /></span>)}</div>;
  const calls = flow.calling?.today || {};
  const tiles = [["New leads today", flow.leads_today || 0], ["Calls today", calls.placed || 0, `${calls.answered || 0} answered`],
    ["Happening now", counts.running || 0, null, counts.running ? "live" : undefined], ["Coming up · 7 days", counts.upcoming || 0],
    ["Need you", counts.needs_you || 0, questions?.open ? `${questions.open} question${questions.open === 1 ? "" : "s"} from your crew` : null, counts.needs_you ? "warn" : undefined]];
  return <div className="ct-kpis" aria-live="polite">{tiles.map(([label, value, sub, tone]) => <div key={label} className="ct-kpi" data-tone={tone}><b>{value}</b><span>{label}</span>{sub && <small>{sub}</small>}</div>)}</div>;
}

/** AI crew: the numbers on top, then four views — Team, Flow, Timeline, Activity — chosen with ?view=. */
export default function Crew() {
  const { ws } = useOutletContext();
  const base = `/app/w/${ws.id}`;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some(([key]) => key === params.get("view")) ? params.get("view") : "team";
  const [team, setTeam] = useState(null);
  const [flow, setFlow] = useState(null);
  const [feed, setFeed] = useState(null);
  const [questions, setQuestions] = useState(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [change, setChange] = useState(null);

  const loadTeam = useCallback(() => cachedGet(`/workspaces/${ws.id}/ai-agents`, undefined, (data) => setTeam(data)).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  const loadFlow = useCallback(() => api.get(`/workspaces/${ws.id}/ai-crew/flow`).then(({ data }) => { setFlow(data); setError(""); }).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  const loadFeed = useCallback(() => api.get(`/workspaces/${ws.id}/ai-crew/feed`, { params: { days: 7 } }).then(({ data }) => setFeed(data)).catch(() => setFeed((current) => current || { items: [], counts: {} })), [ws.id]);
  const loadQuestions = useCallback(() => api.get(`/workspaces/${ws.id}/ai-crew/questions`).then(({ data }) => setQuestions(Array.isArray(data?.items) ? data : { items: [], open_by_agent: {}, open: 0 })).catch(() => setQuestions((current) => current || { items: [], open_by_agent: {}, open: 0 })), [ws.id]);
  const reload = useCallback(() => { loadFlow(); loadFeed(); loadQuestions(); }, [loadFlow, loadFeed, loadQuestions]);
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
  const strategist = (team?.agents || []).find((agent) => agent.role === "strategist");
  const choose = (key) => { const next = new URLSearchParams(params); next.set("view", key); setParams(next, { replace: true }); };
  const badge = { team: questions?.open || 0, activity: feed?.counts?.needs_you || 0 };

  return <OpenAgent.Provider value={openAgent}>
    <div className="sm cw ct-page">
      <header className="ct-head">
        <div><h1>AI crew</h1><p>{INTRO[view]}</p></div>
      </header>
      {error && <p role="alert" className="sm-alert">{error}</p>}
      <Kpis flow={flow} feed={feed} questions={questions} />
      <nav className="ct-views" role="tablist" aria-label="AI crew views">
        {VIEWS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => choose(key)}>{label}{badge[key] ? <span className="ct-badge">{badge[key]}</span> : null}</button>)}
      </nav>

      <section className="ct-section" role="tabpanel" aria-label={VIEWS.find(([key]) => key === view)[1]}>
        {view === "team" && <CrewTeam ws={ws} team={team} feed={feed} questions={questions} onOpen={openAgent} onChat={chatWith} onNew={newAgent} creating={creating}
          onSaved={() => { loadTeam(); reload(); }} />}
        {view === "flow" && <CrewFlow ws={ws} base={base} flow={flow} feed={feed} error="" reload={reload} strategist={strategist}
          onAskStrategist={strategist ? () => chatWith(strategist.id) : undefined}
          onConnect={(key) => navigate(`${base}/settings?source=${SOURCE_SETUP[key] || "sheet"}`)} />}
        {view === "timeline" && <CrewTimeline ws={ws} base={base} flow={flow} feed={feed} onChangeRow={setChange} onSaved={reload} />}
        {view === "activity" && <CrewActivity ws={ws} team={team} feed={feed} flow={flow} onChange={setChange} onSaved={reload} />}
      </section>
      {change && <FeedChangeModal ws={ws} flow={flow || { agents: [] }} row={change} onClose={() => setChange(null)} onSaved={reload} />}
    </div>
  </OpenAgent.Provider>;
}
