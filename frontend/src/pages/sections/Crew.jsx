import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import CrewCharacter from "../../components/CrewCharacters";
import { useAiStatus } from "../../components/AiStatus";
import "../../styles/salesmars.css";
import "./Crew.css";

const fail = (e) => toast.error(formatError(e.response?.data?.detail || e.message));
// "limited" and "blocked" both mean something the agent needs is not connected; its settings say what.
const STATUS = { ready: ["Ready", "good"], limited: ["Not connected", "warn"], blocked: ["Not connected", "warn"], off: ["Off", ""] };
const statusOf = (agent) => (agent.enabled ? STATUS[agent.status] || STATUS.off : STATUS.off);
const FACE = { first_call: "rova", follow_up: "ping", proposal: "ping", customer_care: "ping" };
const ABILITY = { call: "AI call", email: "email", meeting: "meetings" };
const CAN_DO = [["call,email", "AI call + email"], ["call", "AI call"], ["email", "Email"], ["email,meeting", "Email + meetings"], ["call,email,meeting", "AI call + email + meetings"]];
const DELAYS = [[30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"], [900, "15 minutes"], [3600, "1 hour"]];
const same = (a, b) => JSON.stringify(Array.isArray(a) ? [...a].sort() : a) === JSON.stringify(Array.isArray(b) ? [...b].sort() : b);
const formOf = (agent) => ({ name: agent.name, description: agent.description, stages: agent.stages.map((stage) => stage.key), actions: agent.actions, instructions: agent.instructions });
const stageNames = (agent) => agent.stages.map((stage) => stage.label).join(", ");
const modeOf = (settings) => (settings.call_mode === "automatic" ? (Number(settings.initial_delay_seconds) > 0 ? "delay" : "instant") : settings.call_mode === "scheduled" ? "daily" : "manual");

function Chip({ tone, children }) { return <span className="cw-chip" data-tone={tone || undefined}>{children}</span>; }

/** Everything about one agent: where it works, what it may do and how. */
function AgentDialog({ agent, stages, busy, onSave, onDelete, onClose }) {
  const [draft, setDraft] = useState(() => formOf(agent));
  const saved = formOf(agent);
  const set = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const flip = (key, value) => set(key, draft[key].includes(value) ? draft[key].filter((item) => item !== value) : [...draft[key], value]);
  const changes = Object.fromEntries(Object.entries(draft).filter(([key, value]) => !same(value, saved[key])));
  const blocked = Object.keys(ABILITY).map((key) => agent.capabilities.find((entry) => entry.action === key && !entry.available && draft.actions.includes(key))).filter(Boolean);
  const { activity } = agent;
  return <div className="sm cw-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="cw-dialog" role="dialog" aria-modal="true" aria-label={`${agent.name} settings`} onSubmit={(event) => { event.preventDefault(); onSave(changes); }}>
      <h2>{agent.name}</h2>
      <label className="cw-label">Agent name<input className="cw-input" data-size="sm" required maxLength={60} value={draft.name} onChange={(event) => set("name", event.target.value)} /></label>
      {agent.builtin ? <p className="cw-muted">{agent.description}</p>
        : <label className="cw-label">What it is responsible for<textarea className="cw-input" rows={2} maxLength={400} value={draft.description} onChange={(event) => set("description", event.target.value)} /></label>}
      <div className="cw-label">Works on leads in<div className="cw-picks">{stages.map((stage) => <button key={stage.key} type="button" aria-pressed={draft.stages.includes(stage.key)} onClick={() => flip("stages", stage.key)}>{stage.label}</button>)}</div></div>
      <div className="cw-label">Can do<div className="cw-picks">{Object.entries(ABILITY).map(([key, label]) => <button key={key} type="button" aria-pressed={draft.actions.includes(key)} onClick={() => flip("actions", key)}>{label}</button>)}</div></div>
      {blocked.map((entry) => <p key={entry.action} role="note" className="cw-note">{ABILITY[entry.action]} cannot run yet: {entry.note}</p>)}
      <label className="cw-label">Instructions<textarea className="cw-input" rows={5} maxLength={2000} value={draft.instructions} onChange={(event) => set("instructions", event.target.value)} placeholder="Tell this agent how to work in your own words. For example: always offer a site visit this week." /></label>
      <p className="cw-small">Last 7 days: {activity.planned} planned · {activity.done} done · {activity.failed} failed</p>
      <div className="cw-actions">
        <button type="submit" className="cw-btn" data-kind="primary" disabled={busy || !Object.keys(changes).length || !draft.name.trim() || !draft.actions.length || (!agent.builtin && !draft.stages.length)}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="cw-btn" onClick={onClose}>Cancel</button>
        {!agent.builtin && <button type="button" className="cw-btn" data-kind="danger" disabled={busy} onClick={onDelete}>Delete agent</button>}
      </div>
    </form>
  </div>;
}

function Questions({ wsId }) {
  const [list, setList] = useState(null);
  const [editing, setEditing] = useState(-1);
  const [text, setText] = useState("");
  useEffect(() => { api.get(`/workspaces/${wsId}/onboarding/quick-start`).then(({ data }) => setList(data.questions || [])).catch(() => setList([])); }, [wsId]);
  const store = async (next) => {
    try { const { data } = await api.put(`/workspaces/${wsId}/onboarding/quick-start`, { questions: next }); setList(data.questions || []); }
    catch (e) { fail(e); }
  };
  const close = () => {
    const value = text.trim();
    const next = editing < list.length ? list.map((item, i) => (i === editing ? value : item)).filter(Boolean) : value ? [...list, value] : list;
    setEditing(-1); setText("");
    if (!same(next, list)) store(next);
  };
  const open = (index) => { setEditing(index); setText(list[index] || ""); };
  const field = <input className="cw-input" data-size="sm" aria-label={`Question ${editing + 1}`} autoFocus maxLength={200} value={text} onChange={(event) => setText(event.target.value)} onBlur={close}
    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); close(); } }} />;
  return <>
    <div className="cw-card-head"><h2>Qualification questions</h2>{list && list.length < 8 && editing < 0 && <button type="button" className="cw-add" onClick={() => open(list.length)}>+ Add question</button>}</div>
    {!list ? <p className="cw-muted">Loading questions…</p> : <ol className="cw-questions">
      {list.map((question, index) => <li key={index}><span>{index + 1}</span>{editing === index ? field : <><span>{question}</span><button type="button" className="cw-text" onClick={() => open(index)}>Edit</button></>}</li>)}
      {editing === list.length && <li><span>{list.length + 1}</span>{field}</li>}
      {list.length === 0 && editing < 0 && <li><span>1</span><span>No questions saved yet.</span></li>}
    </ol>}
  </>;
}

export default function Crew() {
  const { ws } = useOutletContext();
  const ai = useAiStatus(ws);
  const base = `/app/w/${ws.id}`;
  const [team, setTeam] = useState(null);
  const [error, setError] = useState("");
  const [catalog, setCatalog] = useState(null);
  const [calling, setCalling] = useState(null);
  const [voice, setVoice] = useState(null);
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState({ name: "", stage: "", actions: CAN_DO[0][0], instructions: "" });

  const loadTeam = useCallback(() => cachedGet(`/workspaces/${ws.id}/ai-agents`, undefined, (data) => { setTeam(data); setError(""); }).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  useEffect(() => {
    loadTeam();
    cachedGet(`/workspaces/${ws.id}/crm/qualification/profiles`, undefined, (data) => { setCatalog(data); setCalling(data.calling_settings); }).catch(() => {});
    cachedGet(`/workspaces/${ws.id}/voice-agent`, undefined, (data) => setVoice(data)).catch(() => {});
  }, [loadTeam, ws.id]);

  const send = async (key, request, message) => {
    setBusy(key);
    try { const { data } = await request(); setTeam(data); if (message) toast.success(message); return data; }
    catch (e) { fail(e); return null; }
    finally { setBusy(""); }
  };
  const toggle = (agent) => send(agent.id, () => api.patch(`/workspaces/${ws.id}/ai-agents/${agent.id}`, { enabled: !agent.enabled }), `${agent.name} switched ${agent.enabled ? "off" : "on"}`);
  const create = async (event) => {
    event.preventDefault();
    const body = { name: draft.name, stages: [draft.stage || team.stages[0]?.key], actions: draft.actions.split(","), instructions: draft.instructions };
    if (await send("new", () => api.post(`/workspaces/${ws.id}/ai-agents`, body), "Agent created")) setDraft({ name: "", stage: "", actions: CAN_DO[0][0], instructions: "" });
  };
  const saveCalling = async (next, message) => {
    setBusy("calling");
    try {
      const { data } = await api.put(`/workspaces/${ws.id}/crm/qualification/calling-settings`, { call_mode: next.call_mode, initial_delay_seconds: Number(next.initial_delay_seconds) || 0,
        timezone: next.timezone || "Asia/Kolkata", calling_window: next.calling_window || { start: "09:30", end: "19:00" } });
      const kept = { ...next, ...Object.fromEntries(Object.keys(next).filter((key) => data?.[key] != null).map((key) => [key, data[key]])) };
      setCalling(kept); toast.success(message);
    } catch (e) { fail(e); }
    finally { setBusy(""); }
  };
  const pickMode = (mode) => {
    if (mode === modeOf(calling)) return;
    if (mode === "manual" && !window.confirm("Stop calling new leads automatically? Calls already waiting in the queue are taken off it.")) return;
    const next = mode === "instant" ? { call_mode: "automatic", initial_delay_seconds: 0 } : mode === "delay" ? { call_mode: "automatic", initial_delay_seconds: 300 } : { call_mode: mode === "daily" ? "scheduled" : "manual" };
    saveCalling({ ...calling, ...next }, "New lead calling updated");
  };

  const defaults = (team?.agents || []).filter((agent) => agent.builtin);
  const rova = defaults.filter((agent) => FACE[agent.role] === "rova");
  const pings = defaults.filter((agent) => FACE[agent.role] === "ping");
  const otherDefaults = defaults.filter((agent) => !FACE[agent.role]);
  const mine = (team?.agents || []).filter((agent) => !agent.builtin);
  const open = team?.agents.find((agent) => agent.id === editing);
  const trial = voice?.trial;
  const kind = voice?.active_type;
  const mode = calling ? modeOf(calling) : "";
  const foot = (label, children) => <div className="cw-agent-foot"><span>{label}</span>{children}</div>;
  // What the agent really did in the last 7 days, from the daily plan and lead plans. Shown only when there is something to show.
  const work = (agent) => {
    const { planned, done, failed, last_at: last } = agent.activity || {};
    const parts = [planned > 0 && `${planned} planned`, done > 0 && `${done} done`, failed > 0 && `${failed} failed`].filter(Boolean);
    if (!parts.length && !last) return null;
    return <p className="cw-small" data-testid={`work-${agent.role}`}>{parts.length ? `Last 7 days: ${parts.join(" · ")}` : ""}{last ? `${parts.length ? " · " : ""}last worked ${new Date(last).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}</p>;
  };
  const card = (agent, label) => {
    const [text, tone] = statusOf(agent);
    const who = FACE[agent.role] || "custom";
    return <article key={agent.id} className="cw-agent" data-testid={`agent-${agent.role}`}>
      <div className="cw-agent-top"><span className="cw-face"><CrewCharacter who={who} size={36} /></span>
        <div><h3>{who === "rova" ? "Rova · Qualification" : agent.name}</h3><p>{who === "rova" ? "Calls new leads" : agent.builtin ? (stageNames(agent) ? `Works on ${stageNames(agent)}` : "No stage yet") : `Custom · ${stageNames(agent) || "no stage"}`}</p></div>
        <Chip tone={tone}>{text}</Chip></div>
      <p>{agent.builtin ? agent.description : <>{agent.description ? `${agent.description} ` : ""}Can do: {agent.actions.map((key) => ABILITY[key]).join(", ")}.{agent.instructions ? ` “${agent.instructions}”` : ""}</>}</p>
      {work(agent)}
      {foot(label, <>
        {agent.role === "first_call" && <Link className="cw-btn" to={`${base}/agents/voice`}>Voice agent</Link>}
        <button type="button" className="cw-btn" onClick={() => setEditing(agent.id)}>Settings</button>
        <label className="cw-switch">On<input type="checkbox" aria-label={`${agent.name} is on`} checked={agent.enabled} disabled={busy === agent.id} onChange={() => toggle(agent)} /></label></>)}
    </article>;
  };

  return <div className="sm cw">
    <header className="cw-head"><div><h1>AI crew</h1><p>The AI agents working this campaign, what they know and what they ask.</p></div>
      <div className="cw-actions"><Link className="cw-btn" data-size="lg" to={`${base}/brain`}>Business brain</Link><Link className="cw-btn" data-size="lg" to={`${base}/brain/strategy`}>Sales strategy</Link>
        <Link className="cw-btn" data-size="lg" to={`${base}/agents/autonomy`}>Autonomy & daily run</Link><Link className="cw-btn" data-size="lg" to={`${base}/agents/automations`}>Automations</Link></div></header>
    {error && <p role="alert" className="sm-alert">{error}</p>}

    <section className="cw-group" aria-labelledby="cw-default"><div className="cw-group-head"><h2 id="cw-default">Default agents</h2><span>Come with every workspace · all read the <Link to={`${base}/brain`}>business brain</Link></span></div>
      {!team && !error ? <p className="cw-muted">Loading your AI crew…</p> : <div className="cw-g3">
        <article className="cw-agent" data-testid="agent-manager"><div className="cw-agent-top"><span className="cw-face"><CrewCharacter who="orbit" size={36} /></span><div><h3>Orbit · AI Manager</h3><p>Head of all agents</p></div>
          {team && <Chip tone={team.manager.enabled ? "good" : ""}>{team.manager.enabled ? "Daily run on" : "Daily run off"}</Chip>}</div>
          <p>Answers you in the AI Manager chat and writes a plan for a lead after each answered call. {team ? (team.manager.enabled ? `Prepares the daily plan at ${team.manager.run_time}.` : "The daily plan is not prepared while the daily run is off.") : ""}</p>
          {foot("DEFAULT", <Link className="cw-btn" to={`${base}/agents/autonomy`}>Settings</Link>)}</article>
        {rova.map((agent) => card(agent, "DEFAULT"))}
        {pings.map((agent) => card(agent, "DEFAULT"))}
        {otherDefaults.map((agent) => card(agent, "DEFAULT"))}
      </div>}
      {team?.unassigned_stages.length > 0 && <p role="note" className="cw-note">No agent works on <b>{team.unassigned_stages.map((stage) => stage.label).join(", ")}</b> leads, so those come to you as tasks.</p>}
    </section>

    {team && <section className="cw-group" aria-labelledby="cw-mine"><div className="cw-group-head"><h2 id="cw-mine">Your agents</h2><span>Add agents for a stage or a job; the AI Manager coordinates them</span></div>
      <div className="cw-g3">{mine.map((agent) => card(agent, "CREATED BY YOU"))}
        <form className="cw-agent" data-new onSubmit={create} aria-label="Create an agent"><h3>Create an agent</h3>
          <label className="cw-label">Agent name<input className="cw-input" data-size="sm" required maxLength={60} placeholder="e.g. Meeting Rescuer" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
          <div className="cw-g2" data-tight><label className="cw-label">Works on leads in<select className="cw-input" data-size="sm" value={draft.stage || team.stages[0]?.key || ""} onChange={(event) => setDraft({ ...draft, stage: event.target.value })}>{team.stages.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</select></label>
            <label className="cw-label">Can do<select className="cw-input" data-size="sm" value={draft.actions} onChange={(event) => setDraft({ ...draft, actions: event.target.value })}>{CAN_DO.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
          <label className="cw-label">Instructions<textarea className="cw-input" rows={2} maxLength={2000} placeholder="What is this agent responsible for?" value={draft.instructions} onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} /></label>
          <button type="submit" className="cw-btn" data-kind="primary" disabled={busy === "new" || !draft.name.trim() || !team.stages.length} style={{ alignSelf: "flex-start" }}>{busy === "new" ? "Creating…" : "Create agent"}</button></form>
      </div></section>}

    <div className="cw-split">
      <section className="cw-card"><Questions wsId={ws.id} />
        <p className="cw-small" style={{ margin: "14px 0 0" }}>Scoring rules are on <Link to={`${base}/qualification`}>Qualification</Link>. Calling hours are on <Link to={`${base}/agents/autonomy`}>Autonomy and daily run</Link>.</p></section>
      <div className="cw-col">
        <section className="cw-card"><div className="cw-card-head"><h2>Voice agent</h2><Link to={`${base}/agents/voice`} style={{ fontSize: 13 }}>Manage</Link></div>
          {!voice ? <p className="cw-muted">Loading…</p> : <>
            <p className="cw-voice-name">{kind === "master" ? "Arevei trial agent" : kind === "dedicated" ? voice.dedicated?.agent_name || "Your own agent" : "Not set up yet"}</p>
            <p className="cw-muted">{kind === "master" ? `Calls as ${voice.profile?.business_name || voice.defaults?.business_name || ws.name} · ${trial?.status === "active" ? (trial.calls_total ? `${trial.calls_left} of ${trial.calls_total} free calls left` : `${trial.days_left} days left`) : "trial ended"}`
              : kind === "dedicated" ? `${voice.dedicated?.calling_number ? `Calls from ${voice.dedicated.calling_number} · ` : ""}${voice.calling_enabled ? "calling is on" : "calling is paused"}` : "Set up a voice agent so new leads can be called."}</p>
            <p className="cw-small" style={{ margin: "10px 0 0" }}>Its name, language and tone are set on the <Link to={`${base}/agents/voice`}>voice agent page</Link>.</p></>}</section>
      </div>
    </div>

    <div className="cw-g2">
      <section className="cw-card"><div className="cw-card-head"><h2>Qualification profiles · advanced</h2><Link to={`${base}/qualification`} style={{ fontSize: 13 }}>+ New profile</Link></div>
        <p className="cw-muted" style={{ marginBottom: 6 }}>One per product or campaign: rules, scoring weights, required facts, service locations, retries and the action when qualified. Test rules without making a call.</p>
        {!catalog ? <p className="cw-muted">Loading…</p> : catalog.profiles.length === 0 ? <p className="cw-muted">No profile yet. Until one is the workspace default, connected calls wait for your review.</p>
          : <ul className="cw-rows">{catalog.profiles.map((profile) => <li key={profile.id}><span><b>{profile.product_name}</b><span>{profile.voice_provider === "sarvam" ? "Sarvam" : "Plivo"} · {profile.retry?.max_attempts} attempts · qualified at {profile.qualified_threshold}+</span></span>
            {profile.id === catalog.default_profile_id ? <Chip tone="warm">Workspace default</Chip> : <Chip tone="good">Active</Chip>}</li>)}</ul>}
        <p style={{ margin: "14px 0 0" }}><Link className="cw-link-strong" to={`${base}/qualification`}>Edit profiles and test rules →</Link></p></section>
      <section className="cw-card"><div className="cw-card-head"><h2>New lead calling</h2></div>
        <p className="cw-muted" style={{ marginBottom: 12 }}>What happens right after a lead is created.</p>
        {!calling ? <p className="cw-muted">Loading…</p> : <>
          <div className="cw-seg" role="group" aria-label="New lead calling">{[["instant", "Call instantly"], ["delay", "After a delay"], ["daily", "At a set time each day"], ["manual", "Don’t call"]].map(([key, label]) =>
            <button key={key} type="button" aria-pressed={mode === key} disabled={busy === "calling"} onClick={() => pickMode(key)}>{label}</button>)}</div>
          {mode === "delay" && <label className="cw-label" style={{ marginTop: 12, maxWidth: 220 }}>Call after<select className="cw-input" data-size="sm" aria-label="Call delay" value={calling.initial_delay_seconds} disabled={busy === "calling"}
            onChange={(event) => saveCalling({ ...calling, initial_delay_seconds: Number(event.target.value) }, "Call delay saved")}>{(DELAYS.some(([value]) => value === Number(calling.initial_delay_seconds)) ? DELAYS : [[Number(calling.initial_delay_seconds), `${calling.initial_delay_seconds} seconds`], ...DELAYS]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
          {mode === "daily" && <p className="cw-small" style={{ marginTop: 12 }}>New leads wait for the start of calling hours{calling.calling_window?.start ? ` (${calling.calling_window.start})` : ""}.</p>}
          {mode === "manual" && <p className="cw-small" style={{ marginTop: 12 }}>Leads are only called when someone presses the call button.</p>}</>}
        <p style={{ margin: "16px 0 0" }}><Link className="cw-link-strong" to={`${base}/agents/autonomy`}>Daily run, approvals and limits →</Link></p></section>
    </div>

    <section className="cw-card"><div className="cw-card-head"><h2>AI model</h2></div>
      <p className="cw-muted" style={{ marginBottom: 0 }}>{ai.model?.label ? <>This workspace uses <b>{ai.model.label}</b>. </> : ""}Change the model in the top bar. The voice agent has its own.</p>
      <div className="cw-actions" style={{ marginTop: 14, alignItems: "center" }}>
        <button type="button" className="cw-btn" disabled={["checking", "loading"].includes(ai.state)} onClick={() => ai.run("Reply with exactly AI connection working.", []).catch(() => {})}>{ai.state === "checking" ? "Testing…" : "Test connection"}</button>
        <p className="cw-small" role="status" aria-live="polite" style={{ margin: 0 }}>{{ loading: "Reading the saved model…", checking: "Sending a short request to the model (up to 60 seconds)…", working: `Working. ${ai.model?.label || "The model"} answered${ai.checkedAt ? ` at ${ai.checkedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}.`,
          failed: ai.detail || "The model did not answer. Choose another model or try again.", missing: "This model has no provider key on the server, so it cannot answer. Choose another model.", untested: "Not tested yet. Press Test connection to send one short request." }[ai.state]}</p></div></section>

    {open && <AgentDialog agent={open} stages={team.stages} busy={busy === "save"} onClose={() => setEditing("")}
      onSave={async (changes) => { if (await send("save", () => api.patch(`/workspaces/${ws.id}/ai-agents/${open.id}`, changes), "Saved")) setEditing(""); }}
      onDelete={async () => { if (window.confirm(`Delete ${open.name}?`) && await send("save", () => api.delete(`/workspaces/${ws.id}/ai-agents/${open.id}`), "Agent deleted")) setEditing(""); }} />}
  </div>;
}
