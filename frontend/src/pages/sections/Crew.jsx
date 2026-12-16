import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { streamAgentChat } from "../../lib/managerAgent";
import Modal from "../../components/Modal";
import { ProposalCard } from "../../components/ManagerProposal";
import { useAiStatus } from "../../components/AiStatus";
import "../../styles/salesmars.css";
import "./Crew.css";

const fail = (e) => toast.error(formatError(e.response?.data?.detail || e.message));
const ABILITY = { call: "Call", email: "Email", meeting: "Meeting" };
// The reasons the server stores on a step it did not carry out.
const SKIPPED = { daily_run_off: "daily run off", lead_plans_off: "lead plans off", lead_removed: "lead removed", stage_changed: "stage changed", agent_off: "agent switched off",
  calls_off: "AI calls off", emails_off: "AI emails off", no_phone: "no phone number", do_not_call: "do-not-call", already_called: "already called", call_limit: "daily call limit",
  email_limit: "daily email limit", calling_off: "calling switched off", outside_hours: "outside calling hours", call_active: "call already in progress", no_email: "no email address",
  recently_emailed: "emailed in the last day", call_refused: "call could not start", nothing_to_run: "nothing to run", not_recorded: "reason not recorded" };
// Ways to start a conversation with each kind of agent; the owner can type anything.
const EXAMPLES = {
  strategist: ["What should we focus on this week?", "From now on, always prioritise leads from referrals.", "Summarise today’s plan."],
  calling: ["How are first calls set up right now?", "Always ask about the budget before the timeline.", "Which qualification profile is the default?"],
  follow_up: ["Which follow-ups are overdue?", "Never chase a lead more than twice in one week.", "Wait two days after a missed call before trying again."],
  proposal: ["Which qualified leads have no product attached?", "Always offer a site visit before sending a price.", "Mention our 10-year warranty in every proposal."],
  customer_care: ["Which customers still have dues?", "Check in with every customer a month after the sale.", "Offer an annual service plan to repeat buyers."],
  automation: ["What automations do I have?", "Build an automation that emails new leads a brochure and calls them the next day.", "Stop every automation when a lead books a meeting."],
  website_chat: ["We reply within 2 hours on working days.", "Never quote a price; offer a call instead.", "Ask for the phone number when someone asks about prices."],
  custom: ["What do you do?", "From now on, keep answers under three lines.", "What have I taught you so far?"],
};
const when = (value) => (value ? new Date(value).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
const length = (seconds) => (seconds > 0 ? `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s` : "");
const delayText = (seconds) => (seconds >= 3600 ? `${Math.round(seconds / 3600)} hour${seconds >= 7200 ? "s" : ""}` : seconds >= 60 ? `${Math.round(seconds / 60)} minute${seconds >= 120 ? "s" : ""}` : `${seconds} seconds`);
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const initial = (name) => (name || "A").trim().charAt(0).toUpperCase();

function Chip({ tone, children }) { return <span className="cw-chip" data-tone={tone || undefined}>{children}</span>; }
function Tile({ label, value, note, tone }) { return <div className="cw-tile"><p>{label}</p><p>{value}</p><p data-tone={tone || undefined}>{note}</p></div>; }

function statusOf(agent) {
  if (agent.setup_needed) return ["Needs set-up", "warn"];
  if (!agent.enabled) return ["Off", ""];
  if (agent.status === "blocked") return ["Can’t act yet", "warn"];
  if (agent.status === "limited") return ["Limited", "warm"];
  return ["On", "good"];
}

/** The steps a lead goes through, each filled in from this workspace's saved settings. */
function journey(team) {
  const { manager, channels, agents } = team;
  const calling = channels.calling || {};
  const voice = channels.voice || {};
  const hours = calling.window?.start && calling.window?.end ? `${calling.window.start} to ${calling.window.end}` : "";
  const tries = calling.max_attempts ? `Up to ${calling.max_attempts} ${calling.max_attempts === 1 ? "try" : "tries"}` : "";
  const delay = Number(calling.initial_delay_seconds) || 0;
  const mode = manager.lead_plans;
  const waits = [];
  const caller = agents.find((agent) => agent.role === "first_call")?.name || "Calling agent";
  const strategist = agents.find((agent) => agent.role === "strategist")?.name || "Sales Strategist";
  const first = !voice.connected ? [`${caller} cannot call yet`, voice.reason || "Voice agent not connected", "warn"]
    : calling.enabled === false ? ["Calling is switched off", "No first call is placed", "warn"]
    : calling.call_mode === "automatic" ? [delay > 0 ? `${caller} · ${delayText(delay)} after the lead arrives` : `${caller} · as soon as the lead arrives`, ["Automatic", tries, hours && `inside ${hours}`].filter(Boolean).join(" · ")]
    : calling.call_mode === "scheduled" ? [`${caller} · at the start of calling hours${calling.window?.start ? ` (${calling.window.start})` : ""}`, ["Automatic", tries].filter(Boolean).join(" · ")]
    : ["Only when someone presses Call", "Waits for you", "wait"];
  const plan = mode === "off" ? ["Lead plans are off", "No plan is written", "warn"] : [`${strategist} · after an answered call or a meeting`, "Automatic"];
  const approval = mode === "off" ? ["Nothing to approve", "Lead plans are off"] : mode === "auto" ? ["Not needed", "Plans run on their own"] : ["You, on Home or from the approval email", "Waits for you", "wait"];
  const limits = `Up to ${manager.max_calls_per_day} calls and ${manager.max_emails_per_day} emails a day${hours ? `, calls inside ${hours}` : ""}`;
  const steps = mode === "off" ? ["No plan, so no planned steps", "Follow-ups you add yourself still show in Follow-ups"] : manager.calls === "off" ? ["Follow-up and proposal agents · emails only", `AI calls are off in Autonomy · ${limits}`, "warn"]
    : ["Follow-up and proposal agents", `${mode === "auto" ? "Automatic" : "Automatic once approved"} · ${limits}`];
  // Meetings never wait for the daily plan: the calling agent asks the lead's times on the call, then the meeting setting decides.
  const meeting = manager.meeting_mode === "auto" ? ["The lead’s times are asked on the call; the first free one is booked and emailed, with a reminder before", "Automatic"]
    : manager.meeting_mode === "app" ? ["The lead’s times are asked on the call", "You confirm in the app", "wait"]
    : ["The lead’s times are asked on the call, then you get a phone call", "Your yes on the call books it", "wait"];
  if (first.length === 2) first[1] += " · no answer: tries again later, at another time of day";
  const care = agents.find((agent) => agent.role === "customer_care");
  const won = care?.enabled ? ["Customer care takes over", "Automatic"] : ["Customer care is off", "Nothing is sent after a deal is won", "warn"];
  const list = [["New lead", "From your lead sources", "Automatic"], ["First call", ...first], ["Plan and insight", ...plan], ["Approval", ...approval], ["Follow-up and proposal steps", ...steps], ["Meeting", ...meeting], ["Won", ...won]];
  list.forEach(([, , , tone], index) => { if (tone === "wait") waits.push(index + 1); });
  return { list, waits, mode };
}

/* ------------------------------------------------------------------ chat */
function Steps({ steps }) {
  if (!steps?.length) return null;
  return <ul className="cr-steps" aria-label="What the agent did">{steps.map((step, index) => <li key={`${step.label}-${index}`} data-status={step.status}>
    <span>{step.status === "failed" ? "Failed" : step.status === "needs_confirmation" ? "Waiting" : "Done"}</span>
    {step.label}{step.delegated_to ? ` · ${step.delegated_to}` : ""}{step.summary && step.status !== "completed" ? ` · ${step.summary}` : ""}
    {step.link && step.status === "completed" && <> · <a href={step.link}>Open</a></>}</li>)}</ul>;
}

function Bubble({ entry, onReply, busy }) {
  if (entry.role === "user") return <li className="cr-msg" data-role="user"><p>{entry.content}</p></li>;
  return <li className="cr-msg" data-role="agent" data-failed={entry.failed || undefined}>
    <Steps steps={entry.steps} />
    {entry.learned?.map((text) => <p key={text} className="cr-learned"><b>Learned</b> {text}</p>)}
    {entry.proposal && <ProposalCard groups={entry.proposal} onReply={onReply} busy={busy} />}
    {entry.content ? <p>{entry.content}</p> : entry.working ? <p className="cw-small" role="status">{entry.status || "Thinking…"}</p> : null}
  </li>;
}

function AgentChat({ ws, agent, onChanged }) {
  const [log, setLog] = useState(null);
  const [live, setLive] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef(null);
  const url = `/workspaces/${ws.id}/ai-agents/${agent.id}/chat`;
  const load = useCallback(() => api.get(url).then(({ data }) => { setLog(data.log || []); setError(""); }).catch((e) => { setLog([]); setError(formatError(e.response?.data?.detail || e.message)); }), [url]);
  useEffect(() => { setLog(null); setLive(null); setText(""); load(); }, [load]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [log, live]);

  const send = async (message) => {
    const words = message.trim();
    if (!words || busy) return;
    setBusy(true); setError(""); setText("");
    setLog((current) => [...(current || []), { role: "user", content: words }]);
    setLive({ role: "assistant", working: true, steps: [], learned: [] });
    try {
      await streamAgentChat(ws.id, agent.id, words, (event) => setLive((turn) => {
        if (!turn) return turn;
        if (event.type === "tool_started") return { ...turn, status: event.label };
        if (event.type === "tool_finished" && event.tool !== "remember") return { ...turn, steps: [...turn.steps, event] };
        if (event.type === "learned") return { ...turn, learned: [...turn.learned, event.text] };
        if (event.type === "proposal") return { ...turn, proposal: event.groups };
        if (event.type === "answer") return { ...turn, content: event.content };
        return turn;
      }));
    } catch (e) { setError(e.message); }
    finally { await load(); setLive(null); setBusy(false); onChanged(); }
  };
  const fresh = async () => {
    if (!window.confirm(`Start a new conversation with ${agent.name}? What it learned stays in Memory.`)) return;
    try { await api.delete(url); setLog([]); } catch (e) { fail(e); }
  };

  const entries = [...(log || []), ...(live ? [live] : [])];
  const lastProposal = entries.map((entry, index) => (entry.proposal ? index : -1)).filter((index) => index >= 0).pop();
  const intro = agent.setup_needed ? `Tell this agent what it should do. It asks a few questions and then writes its own instructions.`
    : `Teach ${agent.name} how you want things done, or ask it to do something. What it learns is saved in Memory and used whenever it works.`;
  return <div className="cr-chat">
    {log === null ? <p className="cw-muted">Loading the conversation…</p> : <ol className="cr-log" aria-live="polite" aria-label={`Conversation with ${agent.name}`}>
      {!entries.length && <li className="cr-intro"><p>{intro}</p>
        <div className="cr-examples">{(agent.setup_needed ? ["Help me follow up with leads who went quiet.", "Answer questions about our products.", "Check which customers are due for a renewal."] : EXAMPLES[agent.kind] || EXAMPLES.custom)
          .map((example) => <button key={example} type="button" onClick={() => send(example)} disabled={busy}>{example}</button>)}</div></li>}
      {entries.map((entry, index) => <Bubble key={index} entry={entry} busy={busy} onReply={index === lastProposal && index === entries.length - 1 && !busy ? send : undefined} />)}
      <li ref={end} aria-hidden="true" className="cr-end" />
    </ol>}
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <form className="cr-compose" onSubmit={(event) => { event.preventDefault(); send(text); }}>
      <textarea className="cw-input" rows={2} maxLength={8000} value={text} placeholder={agent.setup_needed ? "What should this agent do?" : `Message ${agent.name}…`} aria-label={`Message ${agent.name}`}
        onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(text); } }} disabled={busy} />
      <div className="cr-compose-row"><button type="button" className="cw-text" onClick={fresh} disabled={busy || !(log || []).length}>Start a new conversation</button>
        <button type="submit" className="cw-btn" data-kind="primary" disabled={busy || !text.trim()}>{busy ? "Working…" : "Send"}</button></div>
    </form>
  </div>;
}

/* ------------------------------------------------------------------ settings modals */
const same = (a, b) => JSON.stringify(Array.isArray(a) ? [...a].sort() : a) === JSON.stringify(Array.isArray(b) ? [...b].sort() : b);

function EditAgent({ agent, stages, busy, onSave, onClose }) {
  const start = { name: agent.name, description: agent.description, instructions: agent.instructions, stages: agent.stages.map((stage) => stage.key), actions: agent.actions };
  const [draft, setDraft] = useState(start);
  const set = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const flip = (key, value) => set(key, draft[key].includes(value) ? draft[key].filter((item) => item !== value) : [...draft[key], value]);
  const changes = Object.fromEntries(Object.entries(draft).filter(([key, value]) => !same(value, start[key])));
  const works = agent.actions.length > 0 || !agent.builtin;   // calling roles and custom agents can own stages
  const blocked = Object.keys(ABILITY).map((key) => agent.capabilities.find((entry) => entry.action === key && !entry.available && draft.actions.includes(key))).filter(Boolean);
  return <Modal as="form" size="lg" title={`${agent.name} · instructions`} subtitle="The master command this agent always follows. You can also change it by talking to the agent in its chat." onClose={onClose} locked={busy}
    onSubmit={(event) => { event.preventDefault(); onSave(changes); }}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="submit" className="cw-btn" data-kind="primary" disabled={busy || !Object.keys(changes).length || !draft.name.trim() || (draft.actions.length > 0 && !draft.stages.length)}>{busy ? "Saving…" : "Save"}</button></>}>
    {!agent.builtin && <label className="cw-label">Name<input className="cw-input" data-size="sm" required maxLength={60} value={draft.name} onChange={(event) => set("name", event.target.value)} /></label>}
    {!agent.builtin && <label className="cw-label">What it is responsible for<textarea className="cw-input" rows={2} maxLength={400} value={draft.description} onChange={(event) => set("description", event.target.value)} /></label>}
    <label className="cw-label">Instructions<textarea className="cw-input" rows={9} maxLength={6000} value={draft.instructions} onChange={(event) => set("instructions", event.target.value)}
      placeholder="Write it as you would brief a new team member. For example: always offer a site visit this week; never discuss discounts." /><span className="cw-small">{draft.instructions.length} / 6000</span></label>
    {works && <div className="cw-label">Works on leads in<div className="cw-picks">{stages.map((stage) => <button key={stage.key} type="button" aria-pressed={draft.stages.includes(stage.key)} onClick={() => flip("stages", stage.key)}>{stage.label}</button>)}</div></div>}
    {works && <div className="cw-label">May do for those leads<div className="cw-picks">{Object.entries(ABILITY).map(([key, label]) => <button key={key} type="button" aria-pressed={draft.actions.includes(key)} onClick={() => flip("actions", key)}>{label}</button>)}</div>
      <span className="cw-small">With calls or emails, the daily plan and lead plans can hand this agent leads in those stages.</span></div>}
    {blocked.map((entry) => <p key={entry.action} role="note" className="cw-note">{ABILITY[entry.action]} cannot run yet: {entry.note}</p>)}
  </Modal>;
}

function EditTools({ agent, catalogue, servers, base, busy, onSave, onClose }) {
  const [tools, setTools] = useState(agent.tools);
  const [connectors, setConnectors] = useState(agent.connectors);
  const groups = useMemo(() => catalogue.reduce((all, row) => ({ ...all, [row.section]: [...(all[row.section] || []), row] }), {}), [catalogue]);
  const toggle = (list, setList, value) => setList(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  const changed = !same(tools, agent.tools) || !same(connectors, agent.connectors);
  return <Modal as="form" size="lg" title={`${agent.name} · tools`} subtitle="What this agent can read and change in SalesMars. Changes that matter still wait for your confirmation." onClose={onClose} locked={busy}
    onSubmit={(event) => { event.preventDefault(); onSave({ tools, connectors }); }}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="cw-btn" data-kind="primary" disabled={busy || !changed}>{busy ? "Saving…" : "Save"}</button></>}>
    {Object.entries(groups).map(([section, rows]) => <fieldset key={section} className="cr-tools"><legend>{section}</legend>
      {rows.map((row) => <label key={row.name}><input type="checkbox" className="cw-check" checked={tools.includes(row.name)} onChange={() => toggle(tools, setTools, row.name)} />{row.label}{row.writes && <span className="cw-small"> · changes data</span>}</label>)}</fieldset>)}
    <fieldset className="cr-tools"><legend>MCP connectors</legend>
      {servers.length ? servers.map((server) => <label key={server.id}><input type="checkbox" className="cw-check" checked={connectors.includes(server.id)} disabled={server.status !== "connected" && !connectors.includes(server.id)}
        onChange={() => toggle(connectors, setConnectors, server.id)} />{server.name}<span className="cw-small"> · {server.status === "connected" ? plural(server.tool_count, "tool") : "not reachable"}</span></label>)
        : <p className="cw-small">No MCP server is connected. Add one in <Link to={`${base}/settings/voice`}>Settings › Voice & channels</Link>.</p>}
    </fieldset>
  </Modal>;
}

function AddMemory({ agent, busy, onSave, onClose }) {
  const [text, setText] = useState("");
  return <Modal as="form" title={`Teach ${agent.name}`} subtitle="One rule, preference or fact, in a sentence." onClose={onClose} locked={busy} onSubmit={(event) => { event.preventDefault(); onSave(text); }}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="cw-btn" data-kind="primary" disabled={busy || text.trim().length < 3}>{busy ? "Saving…" : "Save"}</button></>}>
    <label className="cw-label">What it should remember<textarea className="cw-input" rows={3} maxLength={300} value={text} onChange={(event) => setText(event.target.value)} placeholder="e.g. Never call leads on Sundays." /></label>
  </Modal>;
}

/* ------------------------------------------------------------------ performance */
function Performance({ agent, team, base, ai }) {
  const perf = team.performance || {};
  const days = perf.days || 7;
  const { manager, channels } = team;
  if (agent.kind === "strategist") {
    const orbit = perf.strategist || {};
    const worked = orbit.plans_written > 0 || orbit.waiting > 0 || orbit.insights > 0;
    const counts = manager.last_plan?.action_counts;
    const planMode = { review: "wait for your approval", auto: "run on their own", off: "are switched off" }[manager.lead_plans];
    return <div data-testid="agent-manager">
      <p className="cr-chipline"><Chip tone={manager.enabled ? "good" : ""}>{manager.enabled ? "Daily run on" : "Daily run off"}</Chip></p>
      {worked ? <div className="cw-tiles">
        <Tile label="PLANS" value={orbit.plans_written || 0} note={`written in ${days} days`} />
        <Tile label="APPROVED" value={orbit.approved || 0} note={[orbit.approved_automatically > 0 && `${orbit.approved_automatically} automatically`, orbit.rejected > 0 && `${orbit.rejected} rejected by you`].filter(Boolean).join(" · ") || "none rejected"} />
        <Tile label="WAITING" value={orbit.waiting || 0} note={orbit.waiting > 0 ? <Link to={base}>on Home now</Link> : "nothing waits for you"} tone={orbit.waiting > 0 ? "wait" : undefined} />
        <Tile label="INSIGHTS" value={orbit.insights || 0} note="saved on leads" />
      </div> : <p className="cw-idle" data-testid="orbit-idle">No activity in the last {days} days.</p>}
      <p className="cw-line">Lead plans {planMode}.</p>
      <p className="cw-line">{manager.enabled
        ? <>{manager.last_plan ? <>Last morning plan: {manager.last_plan.day}{counts ? `, ${plural(counts.calls || 0, "call")} and ${plural(counts.emails || 0, "email")} planned` : ""}</> : "No morning plan prepared yet"}{manager.next_run_at ? ` · next run ${when(manager.next_run_at)}` : ` · runs at ${manager.run_time}`}</>
        : "The daily plan is not prepared while the daily run is off."}</p>
      {orbit.plans_from_template > 0 && <p className="cw-small">{plural(orbit.plans_from_template, "plan")} in these {days} days {orbit.plans_from_template === 1 ? "was a template" : "were templates"} because the AI model did not answer.</p>}
      <div className="cw-model"><p className="cw-small">{ai.model?.label ? <>Thinks with <b>{ai.model.label}</b>. </> : ""}Change the model in the top bar.</p>
        <button type="button" className="cw-btn" disabled={["checking", "loading"].includes(ai.state)} onClick={() => ai.run("Reply with exactly AI connection working.", []).catch(() => {})}>{ai.state === "checking" ? "Testing…" : "Test connection"}</button>
        <p className="cw-small" role="status" aria-live="polite">{{ loading: "Reading the saved model…", checking: "Sending a short request to the model (up to 60 seconds)…", working: `Working. ${ai.model?.label || "The model"} answered.`,
          failed: ai.detail || "The model did not answer. Choose another model or try again.", missing: "This model has no provider key on the server, so it cannot answer. Choose another model.", untested: "Not tested yet." }[ai.state]}</p></div>
      <div className="cw-links"><Link to={`${base}/agents/autonomy`}>Autonomy and daily run</Link><Link to={`${base}/brain`}>Business brain</Link><Link to={`${base}/brain/strategy`}>Sales strategy</Link></div>
    </div>;
  }
  if (agent.kind === "calling") {
    const rova = perf.calling || {};
    const voice = channels?.voice || {};
    const context = rova.lead_context || {};
    const noContext = (context.fallback || 0) + (context.no_model || 0) + (context.skipped || 0);
    const last = rova.last_call;
    return <div data-testid="agent-voice">
      <p className="cr-chipline"><Chip tone={voice.connected ? "good" : "warn"}>{voice.connected ? "Voice agent connected" : voice.paused ? "Calling paused" : voice.provider ? "Not connected" : "Not set up"}</Chip></p>
      {rova.calls_placed > 0 ? <div className="cw-tiles">
        <Tile label="CALLS" value={rova.calls_placed} note={`placed in ${days} days`} />
        <Tile label="ANSWERED" value={rova.calls_answered || 0} note={`${Math.round((rova.calls_answered / rova.calls_placed) * 100)}% of calls`} />
        <Tile label="PLAN CALLS TODAY" value={manager.plan_calls_today ?? 0} note={`of ${manager.max_calls_per_day} a day`} />
        <Tile label="WITH LEAD CONTEXT" value={context.ai || 0} note="calls briefed by AI" />
      </div> : <p className="cw-idle" data-testid="rova-idle">No calls in the last {days} days.</p>}
      {rova.first_calls_placed > 0 && <p className="cw-line" data-testid="first-calls">{plural(rova.first_calls_placed, "first call")} placed when leads arrived, {rova.first_calls_answered} answered.</p>}
      <p className="cw-line">{voice.provider ? <>{voice.agent_name ? `${voice.agent_name} · ` : ""}{voice.provider}{voice.number ? ` · calls from ${voice.number}` : ""}{voice.detail ? ` · ${voice.detail}` : ""}</> : voice.reason || "No voice agent is set up yet."}</p>
      {!voice.connected && voice.provider && voice.reason && <p className="cw-small" data-tone="warn">{voice.reason}</p>}
      {last && <p className="cw-line">Last call: {last.lead_id ? <Link to={`${base}/leads?lead=${last.lead_id}`}>{last.lead_name || "a lead"}</Link> : "a lead"}, {when(last.at)}, {last.answered ? "answered" : "not answered"}{length(last.duration_seconds) ? `, ${length(last.duration_seconds)}` : ""}</p>}
      {noContext > 0 && <p className="cw-small">For {plural(noContext, "call")} the lead’s context was not prepared by AI; the standard brief was used.</p>}
      <div className="cw-links"><Link to={`${base}/agents/voice`}>Voice agent</Link><Link to={`${base}/settings/crm/qualification`}>Qualification</Link><Link to={`${base}/settings/crm/calling`}>Calling</Link></div>
    </div>;
  }
  if (agent.kind === "automation") {
    const autos = perf.automations || { total: 0, on: 0 };
    return <div><p className="cw-line">{autos.total ? `${autos.on} of ${plural(autos.total, "automation")} switched on.` : "No automations yet. Ask this agent to build one."}</p>
      <div className="cw-links"><Link to={`${base}/agents/automations`}>Automations</Link></div></div>;
  }
  if (agent.kind === "website_chat") return <div data-testid="agent-website-chat">
    <p className="cw-line">Answers visitors in the chat on your website and on “Book by chat” of your booking pages. What you teach it here is what it tells them. It saves a lead when a visitor gives a phone number or email, and books meetings into free times.</p>
    <div className="cw-links"><Link className="cw-btn" data-kind="primary" to={`${base}/settings?source=chat`}>Install on your website</Link><Link to={`${base}/settings?source=booking`}>Booking pages</Link></div>
  </div>;
  if (!agent.actions.length) return <p className="cw-line">This agent works when you or the AI Manager give it a task, so there are no planned calls or emails to count.</p>;
  const activity = agent.activity || {};
  const skipped = Object.entries(activity.skipped_by_reason || {});
  const worked = activity.planned > 0 || activity.done > 0 || activity.failed > 0;
  const blocked = agent.enabled ? agent.capabilities.filter((entry) => !entry.available) : [];
  return <div data-testid={`role-${agent.role}`}>
    {worked ? <div className="cw-tiles"><Tile label="PLANNED" value={activity.planned || 0} note={`in ${days} days`} /><Tile label="DONE" value={activity.done || 0} note={`${activity.calls_placed || 0} calls · ${activity.emails_sent || 0} emails`} />
      <Tile label="FAILED" value={activity.failed || 0} note={activity.last_at ? `last ${when(activity.last_at)}` : ""} tone={activity.failed > 0 ? "wait" : undefined} /></div>
      : <p className="cw-idle">No activity in the last {days} days.</p>}
    {skipped.length > 0 && <p className="cw-small" data-tone="warn">{activity.skipped} not carried out: {skipped.map(([code, count]) => `${count} ${SKIPPED[code] || code.replace(/_/g, " ")}`).join(", ")}. Each lead shows the reason.</p>}
    {!agent.enabled && activity.planned > 0 && <p className="cw-small" data-tone="warn">{plural(activity.planned, "planned step")} will be closed when due, because this agent is off.</p>}
    {blocked.map((entry) => <p key={entry.action} className="cw-small" data-tone="warn">{ABILITY[entry.action]} cannot run: {entry.note}</p>)}
    <p className="cw-small">Works on {agent.stages.map((stage) => stage.label).join(", ") || "no stage"} · may {agent.actions.map((key) => ABILITY[key].toLowerCase()).join(", ")}.</p>
  </div>;
}

/* ------------------------------------------------------------------ page */
const TABS = [["chat", "Chat"], ["instructions", "Instructions"], ["memory", "Memory"], ["tools", "Tools & connectors"], ["performance", "Performance"]];

export default function Crew() {
  const { ws } = useOutletContext();
  const ai = useAiStatus(ws);
  const base = `/app/w/${ws.id}`;
  const [team, setTeam] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState("");
  const [tab, setTab] = useState("chat");
  const [dialog, setDialog] = useState("");

  const loadTeam = useCallback(() => cachedGet(`/workspaces/${ws.id}/ai-agents`, undefined, (data) => { setTeam(data); setError(""); }).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  const refresh = useCallback(() => api.get(`/workspaces/${ws.id}/ai-agents`).then(({ data }) => setTeam(data)).catch(() => {}), [ws.id]);
  useEffect(() => { loadTeam(); }, [loadTeam]);

  const send = async (key, request, message) => {
    setBusy(key);
    try { const { data } = await request(); setTeam(data); if (message) toast.success(message); return data; }
    catch (e) { fail(e); return null; }
    finally { setBusy(""); }
  };

  const header = <header className="cw-head"><div><h1>AI crew</h1><p>Each agent has its own job, training and tools. Teach one in its chat; the AI Manager hands it work when it is the right specialist.</p></div>
    <div className="cw-actions"><Link className="cw-btn" to={`${base}/agents/autonomy`}>Autonomy</Link><Link className="cw-btn" to={`${base}/agents/voice`}>Voice agent</Link><Link className="cw-btn" to={`${base}/agents/automations`}>Automations</Link>
      <button type="button" className="cw-btn" data-kind="primary" disabled={busy === "new" || !team} onClick={async () => {
        const data = await send("new", () => api.post(`/workspaces/${ws.id}/ai-agents/new`));
        if (data?.created_id) { setSelected(data.created_id); setTab("chat"); }
      }}>{busy === "new" ? "Creating…" : "+ New agent"}</button></div></header>;
  if (!team) return <div className="sm cw">{header}{error ? <p role="alert" className="sm-alert">{error}</p> : <p className="cw-muted">Loading your AI crew…</p>}</div>;

  const agent = team.agents.find((item) => item.id === selected) || team.agents[0];
  const flow = journey({ ...team, channels: team.channels || {} });
  const toggle = (item) => send(item.id, () => api.patch(`/workspaces/${ws.id}/ai-agents/${item.id}`, { enabled: !item.enabled }), `${item.name} switched ${item.enabled ? "off" : "on"}`);
  const save = async (changes, message = "Saved") => { if (await send("save", () => api.patch(`/workspaces/${ws.id}/ai-agents/${agent.id}`, changes), message)) setDialog(""); };
  const toolNames = Object.fromEntries((team.tool_catalogue || []).map((row) => [row.name, row]));
  const servers = team.mcp_servers || [];
  const [statusText, statusTone] = agent ? statusOf(agent) : ["", ""];

  return <div className="sm cw">
    {header}
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cr-shell">
      <nav className="cr-list" aria-label="Your agents"><ul>{team.agents.map((item) => {
        const [label, tone] = statusOf(item);
        return <li key={item.id}><button type="button" aria-current={item.id === agent?.id ? "true" : undefined} data-testid={`agent-${item.role}`} onClick={() => { setSelected(item.id); setTab("chat"); }}>
          <span className="cr-face" style={{ background: item.colour }} aria-hidden="true">{initial(item.name)}</span>
          <span className="cr-who"><span className="cr-name">{item.name}</span><span className="cw-small">{item.builtin ? item.kind_label : "Your agent"}</span></span>
          <Chip tone={tone}>{label}</Chip></button></li>;
      })}</ul></nav>

      {agent && <section className="cw-card cr-panel" aria-label={agent.name}>
        <div className="cr-panel-head">
          <span className="cr-face" data-size="lg" style={{ background: agent.colour }} aria-hidden="true">{initial(agent.name)}</span>
          <div><h2>{agent.name} <Chip tone={statusTone}>{statusText}</Chip></h2><p className="cw-muted">{agent.description || (agent.setup_needed ? "Not set up yet. Tell it what to do in the chat." : "")}</p></div>
          <label className="cw-switch"><input type="checkbox" role="switch" aria-label={`${agent.name} is on`} checked={agent.enabled} disabled={busy === agent.id} onChange={() => toggle(agent)} />On</label>
        </div>
        <div className="cr-tabs" role="tablist" aria-label={`${agent.name} sections`}>{TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>
          {label}{key === "memory" && agent.memory.length ? ` (${agent.memory.length})` : ""}</button>)}</div>
        <div role="tabpanel" className="cr-tabpanel">
          {tab === "chat" && <AgentChat key={agent.id} ws={ws} agent={agent} onChanged={refresh} />}
          {tab === "instructions" && <div className="cr-section">
            {agent.instructions ? <pre className="cr-instructions">{agent.instructions}</pre> : <p className="cw-muted">{agent.builtin ? "No extra instructions. It follows its standard job and what you teach it in the chat." : "No instructions yet. Describe the job in the chat and the agent writes them, or write them here."}</p>}
            {(agent.actions.length > 0 || !agent.builtin) && <p className="cw-small">Works on {agent.stages.map((stage) => stage.label).join(", ") || "no stage yet"}{agent.actions.length ? ` · may ${agent.actions.map((key) => ABILITY[key].toLowerCase()).join(", ")}` : " · works only when given a task"}.</p>}
            <div className="cw-actions"><button type="button" className="cw-btn" onClick={() => setDialog("edit")}>Edit instructions</button>
              {!agent.builtin && <button type="button" className="cw-btn" data-kind="danger" disabled={busy === "save"} onClick={async () => { if (window.confirm(`Delete ${agent.name}? Its chat and memory are deleted too.`) && await send("save", () => api.delete(`/workspaces/${ws.id}/ai-agents/${agent.id}`), "Agent deleted")) setSelected(""); }}>Delete agent</button>}</div>
            {team.unassigned_stages.length > 0 && agent.actions.length > 0 && <p role="note" className="cw-note">No agent works on <b>{team.unassigned_stages.map((stage) => stage.label).join(", ")}</b> leads, so those come to you as tasks.</p>}
          </div>}
          {tab === "memory" && <div className="cr-section">
            <p className="cw-muted">What you taught {agent.name}. It uses every line whenever it works{agent.actions.length ? ", including the calls and emails it is planned for" : ""}.</p>
            {agent.memory.length ? <ul className="cr-memory">{[...agent.memory].reverse().map((item) => <li key={item.id}><p>{item.text}</p>
              <span className="cw-small">{item.source === "owner" ? "Added by you" : "Learned in chat"}{item.at ? ` · ${when(item.at)}` : ""}</span>
              <button type="button" className="cw-text" disabled={busy === `forget-${item.id}`} aria-label={`Forget: ${item.text}`} onClick={() => send(`forget-${item.id}`, () => api.delete(`/workspaces/${ws.id}/ai-agents/${agent.id}/memory/${item.id}`), "Forgotten")}>Forget</button></li>)}</ul>
              : <p className="cw-idle">Nothing yet. Teach it in the chat (“from now on…”, “never…”) or add a line yourself.</p>}
            <div className="cw-actions"><button type="button" className="cw-btn" onClick={() => setDialog("memory")}>Add a memory</button></div>
          </div>}
          {tab === "tools" && <div className="cr-section">
            <p className="cw-muted">What {agent.name} can read and change. Changes that matter always wait for your confirmation first.</p>
            {agent.tools.length ? <ul className="cr-toollist">{agent.tools.map((name) => <li key={name}>{toolNames[name]?.label || name}{toolNames[name]?.writes && <span className="cw-small"> · changes data</span>}</li>)}</ul>
              : <p className="cw-idle">{agent.kind === "website_chat" ? "No SalesMars tools: it talks to website visitors only." : "No tools: it can only talk."}</p>}
            <p className="cw-line">MCP connectors: {agent.connectors.length ? agent.connectors.map((id) => servers.find((server) => server.id === id)?.name || "removed").join(", ") : "none"}</p>
            <div className="cw-actions"><button type="button" className="cw-btn" onClick={() => setDialog("tools")}>Change tools</button></div>
          </div>}
          {tab === "performance" && <div className="cr-section"><Performance agent={agent} team={team} base={base} ai={ai} /></div>}
        </div>
      </section>}
    </div>

    <section className="cw-card" aria-labelledby="cw-flow">
      <div className="cw-card-head" style={{ alignItems: "center", marginBottom: 8 }}><h2 id="cw-flow">How a lead moves</h2><Link to={`${base}/agents/automations`} style={{ fontSize: 13 }}>Automations</Link></div>
      <ol className="cw-flow">{flow.list.map(([title, what, how, tone], index) => <li key={title} data-testid={`step-${index + 1}`} data-tone={tone || undefined}>
        <span className="cw-step-no" aria-hidden="true">{index + 1}</span>
        <div className="cw-step-body"><p className="cw-step-title">{title}</p><p className="cw-step-what">{what}</p></div>
        <p className="cw-step-how" data-tone={tone || undefined}>{how}</p></li>)}</ol>
      <div className="cw-banner" data-testid="flow-mode"><p>{flow.mode === "auto" ? <><b>Lead plans run on their own.</b> Calls and emails in a plan go out without a click, inside your limits and calling hours.{flow.waits.length ? ` Step${flow.waits.length > 1 ? "s" : ""} ${flow.waits.join(" and ")} still wait${flow.waits.length > 1 ? "" : "s"} for you.` : ""}</>
        : flow.mode === "off" ? <><b>Lead plans are off.</b> No plan is written after a call, so nothing follows the first call by itself.</>
        : <><b>Lead plans wait for you.</b> Step{flow.waits.length > 1 ? "s" : ""} {flow.waits.join(" and ")} wait{flow.waits.length > 1 ? "" : "s"} for your decision. Switch plans to run on their own and approved kinds of steps go out without a click.</>}
        {" "}A lead can also be handed to you by a rule in Automations.</p>
        <Chip tone={flow.mode === "auto" ? "good" : ""}>{flow.mode === "auto" ? "On its own" : flow.mode === "off" ? "Off" : "Review"}</Chip>
        <Link className="cw-btn" to={`${base}/agents/autonomy`}>Change in Autonomy</Link></div>
    </section>

    {dialog === "edit" && agent && <EditAgent agent={agent} stages={team.stages} busy={busy === "save"} onClose={() => setDialog("")} onSave={(changes) => save(changes)} />}
    {dialog === "tools" && agent && <EditTools agent={agent} catalogue={team.tool_catalogue || []} servers={servers} base={base} busy={busy === "save"} onClose={() => setDialog("")} onSave={(changes) => save(changes, "Tools saved")} />}
    {dialog === "memory" && agent && <AddMemory agent={agent} busy={busy === "memory"} onClose={() => setDialog("")}
      onSave={async (text) => { if (await send("memory", () => api.post(`/workspaces/${ws.id}/ai-agents/${agent.id}/memory`, { text }), "Saved to memory")) setDialog(""); }} />}
  </div>;
}
