import { useState } from "react";
import { toast } from "sonner";
import { CalendarDays, Mail, MessageSquare, Phone, Sparkles } from "lucide-react";
import api from "../../lib/api";
import Modal from "../../components/Modal";
import { Bone } from "../../components/Skeleton";
import { clock, failToast } from "../../components/StepChange";
import { Face } from "./CrewChat";

/* The Team view of AI crew: one card per agent with what it can do, the questions it is waiting on, and a dialog that
   shows the agent's job as a short flow with the work it did. Everything comes from GET /ai-agents, the live feed and
   GET /ai-crew/questions. */

const ACTION_TEXT = { call: ["Calls", Phone], email: ["Emails", Mail], meeting: ["Meetings", CalendarDays] };
// What the specialists do (they are never handed a lead, so they have no call/email/meeting switches).
const SPECIALIST_ABILITIES = {
  strategist: ["Daily plan", "Plan per lead", "12-month strategy", "Gives each agent its work"],
  website_chat: ["Answers visitors", "Saves contacts as leads", "Books meetings", "Asks a call back"],
};
// The job of each standard agent, step by step (what the code really does for that role).
const ROLE_FLOW = {
  first_call: ["A new lead comes in", "Calls it at the time you set", "No answer? Calls again on the retry ladder", "Answered: scores the lead and books a meeting if they want one", "Contacted and qualified leads go on to the follow-up agent"],
  follow_up: ["Picks up contacted and qualified leads, and customers", "Uses what it may do: a call, an email or a meeting link", "Runs the automations for its stages", "Customers get a check-in", "Stops when the lead answers, asks not to be contacted or moves on"],
  proposal: ["Picks up qualified leads that need a price", "Proposal call or proposal email", "Books a meeting to decide", "Hands the result back to the sales strategist"],
  strategist: ["Every morning reads all leads, calls, answers you gave and results", "Writes the daily plan and gives each agent its work", "After a call writes the plan for that lead", "Asks you when facts are missing"],
  website_chat: ["A visitor writes on your website", "Answers from your business details", "Saves their contact as a lead (the calling agent calls them)", "Books a meeting or asks you when it does not know"],
};
const FEED_KIND = { call: "Calls", email: "Emails", whatsapp: "WhatsApp", meeting: "Meetings", task: "Tasks for you", notify: "Notes for you", lead_request: "Lead questions" };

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

/** Ability chips: call / email / meeting with whether each works right now; specialists show what they do. */
export function Abilities({ agent }) {
  if (SPECIALIST_ABILITIES[agent.role]) return <p className="ct-abilities">{SPECIALIST_ABILITIES[agent.role].map((text) => <span key={text}>{text}</span>)}</p>;
  const items = agent.capabilities || [];
  if (!items.length) return <p className="ct-abilities"><span data-ok="false">No actions switched on</span></p>;
  return <p className="ct-abilities">{items.map((item) => { const [text, Icon] = ACTION_TEXT[item.action] || [item.action, Sparkles];
    return <span key={item.action} data-ok={item.available ? "true" : "false"} title={item.note}><Icon size={12} aria-hidden="true" />{text}{item.available ? "" : " · set up"}</span>; })}</p>;
}

function AgentCard({ agent, team, feed, asks, onOpen, onChat, onAbout, onQuestions }) {
  const status = agentStatus(agent, feed);
  const mine = (feed?.items || []).filter((row) => row.agent?.id === agent.id && (row.state === "upcoming" || row.state === "needs_you"));
  const next = mine[0];
  return <article className="ct-card" data-off={!agent.enabled || undefined} data-tone={status.tone} data-testid={`agent-${agent.role}`}>
    <button type="button" className="ct-card-hit" onClick={() => onAbout(agent)} aria-label={`What ${agent.name} does`} />
    <header><Face agent={agent} size={48} /><div><b className="cr-name">{agent.name}</b><small>{agent.setup_needed ? "New agent" : agent.description || agent.title}</small></div>
      <span className="ct-state" data-tone={status.tone}>{status.tone === "live" ? "Working" : !agent.enabled ? "Off" : status.tone === "warn" ? "Set up" : mine.length ? "Planned" : "Ready"}</span></header>
    {asks > 0 && <button type="button" className="ct-asks" onClick={() => onQuestions(agent.id)}>{asks} question{asks === 1 ? "" : "s"} for you</button>}
    <p className="ct-now">{feed ? status.text : <Bone w="70%" h={12} />}</p>
    <p className="ct-next">{next ? <>Next: <b>{next.title}</b> · {next.lead_name} · {clock(next.at)}</> : "Nothing planned yet"}</p>
    <Abilities agent={agent} />
    <dl className="ct-nums">{cardNumbers(agent, team, feed).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <footer><button type="button" className="cw-btn" data-size="sm" onClick={() => onAbout(agent)}>What it does</button>
      <button type="button" className="cw-btn" data-size="sm" onClick={() => onChat(agent.id)}><MessageSquare size={14} aria-hidden="true" /> Chat</button>
      <button type="button" className="cw-text" onClick={() => onOpen(agent.id)}>Open</button></footer>
  </article>;
}

/** One agent's job as a short flow, what it may do (switchable for agents that work leads) and its work this week by type. */
function AboutAgent({ ws, agent, feed, onClose, onOpen, onChat, onSaved }) {
  const [actions, setActions] = useState(agent.actions || []);
  const [busy, setBusy] = useState(false);
  const steps = ROLE_FLOW[agent.role] || [agent.description || "Does the job you describe in its chat", "Uses what it may do below", "Asks you when it is not sure"];
  const mine = (feed?.items || []).filter((row) => row.agent?.id === agent.id);
  const byKind = {};
  mine.forEach((row) => {
    const key = FEED_KIND[row.kind] || "Other";
    byKind[key] = byKind[key] || { done: 0, planned: 0 };
    if (row.state === "done") byKind[key].done += 1;
    else if (["upcoming", "needs_you", "running"].includes(row.state)) byKind[key].planned += 1;
  });
  const worksLeads = !SPECIALIST_ABILITIES[agent.role];
  const changed = worksLeads && [...actions].sort().join() !== [...(agent.actions || [])].sort().join();
  const save = async () => {
    setBusy(true);
    try { await api.patch(`/workspaces/${ws.id}/ai-agents/${agent.id}`, { actions }); toast.success(`${agent.name} saved`); onSaved(); onClose(); }
    catch (e) { failToast(e); } finally { setBusy(false); }
  };
  const toggle = (key) => setActions((current) => (current.includes(key) ? current.filter((value) => value !== key) : [...current, key]));
  return <Modal size="lg" title={agent.name} subtitle={agent.description} onClose={onClose} locked={busy}
    footer={<><button type="button" className="cw-text" onClick={() => onOpen(agent.id)}>Open its page</button><span className="cf-grow" />
      <button type="button" className="cw-btn" onClick={() => onChat(agent.id)}><MessageSquare size={14} aria-hidden="true" /> Teach it</button>
      {worksLeads && <button type="button" className="cw-btn" data-kind="primary" disabled={!changed || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>}</>}>
    <section className="ct-about">
      <h3>How it works</h3>
      <ol className="ct-jobflow">{steps.map((text, index) => <li key={index}><span>{index + 1}</span>{text}</li>)}</ol>
    </section>
    {agent.stages?.length > 0 && <section className="ct-about"><h3>Leads it looks after</h3><p className="ct-stages">{agent.stages.map((stage) => <span key={stage.key}>{stage.label}</span>)}</p></section>}
    <section className="ct-about">
      <h3>What it may do</h3>
      {worksLeads ? <div className="ct-switches">{Object.entries(ACTION_TEXT).map(([key, [text, Icon]]) => {
        const ability = (agent.capabilities || []).find((item) => item.action === key);
        return <label key={key} className="cf-choice" data-on={actions.includes(key) || undefined}><input type="checkbox" checked={actions.includes(key)} onChange={() => toggle(key)} />
          <span><b><Icon size={14} aria-hidden="true" /> {text}</b><small>{ability ? ability.note : key === "call" ? "Switch on to let it phone leads" : key === "email" ? "Switch on to let it email leads" : "Switch on to let it arrange meetings"}</small></span></label>;
      })}<p className="cf-note">It only does what is switched on: with calls off, its follow-ups go out as emails or meeting links instead.</p></div>
        : <Abilities agent={agent} />}
      <p className="cf-note">Every agent can also build or change automations and answer questions about your leads when you chat with it.</p>
    </section>
    <section className="ct-about">
      <h3>Its work · today and the next 7 days</h3>
      {Object.keys(byKind).length ? <ul className="ct-kindlist">{Object.entries(byKind).map(([kind, value]) => <li key={kind}><b>{kind}</b><span>{value.done} done · {value.planned} planned</span></li>)}</ul>
        : <p className="cf-note">Nothing yet. Each call, email and meeting it does shows up here.</p>}
    </section>
  </Modal>;
}

/** Questions agents could not answer themselves. The answer becomes part of what that agent knows. */
export function Questions({ ws, questions, agents, only, onClear, onSaved }) {
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState("");
  if (!questions) return null;
  const byId = Object.fromEntries((agents || []).map((agent) => [agent.id, agent]));
  const rows = questions.items.filter((row) => !only || row.agent_id === only);
  if (!questions.items.length) return null;
  const send = async (row, dismiss = false) => {
    const text = String(drafts[row.id] || "").trim();
    if (!dismiss && !text) { toast.error("Write the answer first"); return; }
    setBusy(row.id);
    try {
      await api.post(`/workspaces/${ws.id}/ai-crew/questions/${row.id}/${dismiss ? "dismiss" : "answer"}`, dismiss ? {} : { answer: text });
      toast.success(dismiss ? "Removed" : `${row.agent_name || "The agent"} will use this from now on`);
      onSaved();
    } catch (e) { failToast(e); } finally { setBusy(""); }
  };
  return <section className="ct-questions" id="crew-questions" aria-labelledby="crew-q-h">
    <div className="ct-section-head"><div><h2 id="crew-q-h">Questions from your crew <span className="ct-badge">{questions.open}</span></h2>
      <p>Your agents ask when they could not answer someone. Each answer is kept in that agent’s memory and the sales strategist plans with it.</p></div>
      {only && <button type="button" className="cw-text" onClick={onClear}>Show every agent</button>}</div>
    <ul>{rows.map((row) => <li key={row.id}>
      <div className="ct-q-who">{byId[row.agent_id] ? <Face agent={byId[row.agent_id]} size={32} /> : null}<span><b>{row.agent_name || "Agent"}</b><small>{row.source_label} · {clock(row.created_at)}{row.asked_count > 1 ? ` · asked ${row.asked_count} times` : ""}</small></span></div>
      <p className="ct-q-text">{row.question}</p>
      {row.context && <p className="cf-note">{row.context}</p>}
      <div className="ct-q-answer"><textarea className="cw-input" rows={2} maxLength={1500} aria-label={`Answer: ${row.question}`} placeholder="Your answer…" value={drafts[row.id] || ""} onChange={(event) => setDrafts((current) => ({ ...current, [row.id]: event.target.value }))} />
        <span><button type="button" className="cw-btn" data-size="sm" data-kind="primary" disabled={busy === row.id} onClick={() => send(row)}>{busy === row.id ? "Saving…" : "Answer"}</button>
          <button type="button" className="cw-text" disabled={busy === row.id} onClick={() => send(row, true)}>Not needed</button></span></div>
    </li>)}</ul>
  </section>;
}

export default function CrewTeam({ ws, team, feed, questions, onOpen, onChat, onNew, creating, onSaved }) {
  const [about, setAbout] = useState(null);
  const [only, setOnly] = useState("");
  const asks = questions?.open_by_agent || {};
  const showQuestions = (id) => { setOnly(id); window.setTimeout(() => document.getElementById("crew-questions")?.scrollIntoView({ behavior: "smooth", block: "start" }), 20); };
  return <>
    {!team ? <div className="ct-grid" aria-busy="true" aria-label="Your AI crew">
      {Array.from({ length: 5 }, (_, i) => <span key={i} className="ct-card ct-skel"><span className="ct-skel-head"><Bone w={48} h={48} r={14} /><span><Bone w={110} h={14} /><Bone w={150} h={11} /></span></span><Bone w="80%" h={12} /><Bone w="60%" h={12} /><Bone w="100%" h={44} r={10} /></span>)}
    </div> : <div className="ct-grid" aria-label="Your AI crew">
      {team.agents.map((agent) => <AgentCard key={agent.id} agent={agent} team={team} feed={feed} asks={asks[agent.id] || 0} onOpen={onOpen} onChat={onChat} onAbout={setAbout} onQuestions={showQuestions} />)}
      <button type="button" className="ct-card ct-new" onClick={onNew} disabled={creating}><span className="ct-plus" aria-hidden="true">+</span><b>{creating ? "Creating…" : "New agent"}</b><small>For any job you describe in a chat</small></button>
    </div>}
    <Questions ws={ws} questions={questions} agents={team?.agents} only={only} onClear={() => setOnly("")} onSaved={onSaved} />
    {about && <AboutAgent ws={ws} agent={about} feed={feed} onClose={() => setAbout(null)} onOpen={onOpen} onChat={onChat} onSaved={onSaved} />}
  </>;
}
