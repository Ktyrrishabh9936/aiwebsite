import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import Modal from "../../components/Modal";
import { useAiStatus } from "../../components/AiStatus";
import "../../styles/salesmars.css";
import "./Crew.css";

const fail = (e) => toast.error(formatError(e.response?.data?.detail || e.message));
const ABILITY = { call: "Call", email: "Email", meeting: "Meeting" };
const CAN_DO = [["call,email", "AI call + email"], ["call", "AI call"], ["email", "Email"], ["email,meeting", "Email + meetings"], ["call,email,meeting", "AI call + email + meetings"]];
// The reasons the server stores on a step it did not carry out.
const SKIPPED = { daily_run_off: "daily run off", lead_plans_off: "lead plans off", lead_removed: "lead removed", stage_changed: "stage changed", agent_off: "role switched off",
  calls_off: "AI calls off", emails_off: "AI emails off", no_phone: "no phone number", do_not_call: "do-not-call", already_called: "already called", call_limit: "daily call limit",
  email_limit: "daily email limit", calling_off: "calling switched off", outside_hours: "outside calling hours", call_active: "call already in progress", no_email: "no email address",
  recently_emailed: "emailed in the last day", call_refused: "call could not start", nothing_to_run: "nothing to run", not_recorded: "reason not recorded" };
const ROLE_NAME = { first_call: "First call", follow_up: "Follow-up", proposal: "Proposal", customer_care: "Customer care" };
const same = (a, b) => JSON.stringify(Array.isArray(a) ? [...a].sort() : a) === JSON.stringify(Array.isArray(b) ? [...b].sort() : b);
const formOf = (agent) => ({ name: agent.name, description: agent.description, stages: agent.stages.map((stage) => stage.key), actions: agent.actions, instructions: agent.instructions });
const when = (value) => (value ? new Date(value).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
const length = (seconds) => (seconds > 0 ? `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s` : "");
const delayText = (seconds) => (seconds >= 3600 ? `${Math.round(seconds / 3600)} hour${seconds >= 7200 ? "s" : ""}` : seconds >= 60 ? `${Math.round(seconds / 60)} minute${seconds >= 120 ? "s" : ""}` : `${seconds} seconds`);
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function Chip({ tone, children }) { return <span className="cw-chip" data-tone={tone || undefined}>{children}</span>; }
function Tile({ label, value, note, tone }) { return <div className="cw-tile"><p>{label}</p><p>{value}</p><p data-tone={tone || undefined}>{note}</p></div>; }

/** Everything about one role: where it works, what it may do and how. */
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
      <label className="cw-label">Role name<input className="cw-input" data-size="sm" required maxLength={60} value={draft.name} onChange={(event) => set("name", event.target.value)} /></label>
      {agent.builtin ? <p className="cw-muted">{agent.description}</p>
        : <label className="cw-label">What it is responsible for<textarea className="cw-input" rows={2} maxLength={400} value={draft.description} onChange={(event) => set("description", event.target.value)} /></label>}
      <div className="cw-label">Works on leads in<div className="cw-picks">{stages.map((stage) => <button key={stage.key} type="button" aria-pressed={draft.stages.includes(stage.key)} onClick={() => flip("stages", stage.key)}>{stage.label}</button>)}</div></div>
      <div className="cw-label">May do<div className="cw-picks">{Object.entries(ABILITY).map(([key, label]) => <button key={key} type="button" aria-pressed={draft.actions.includes(key)} onClick={() => flip("actions", key)}>{label}</button>)}</div></div>
      {blocked.map((entry) => <p key={entry.action} role="note" className="cw-note">{ABILITY[entry.action]} cannot run yet: {entry.note}</p>)}
      <label className="cw-label">Instructions<textarea className="cw-input" rows={5} maxLength={2000} value={draft.instructions} onChange={(event) => set("instructions", event.target.value)} placeholder="Tell Rova how to work in this role, in your own words. For example: always offer a site visit this week." /></label>
      <p className="cw-small">Last 7 days: {activity.planned} planned · {activity.done} done · {activity.failed} failed</p>
      <div className="cw-actions">
        <button type="submit" className="cw-btn" data-kind="primary" disabled={busy || !Object.keys(changes).length || !draft.name.trim() || !draft.actions.length || (!agent.builtin && !draft.stages.length)}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="cw-btn" onClick={onClose}>Cancel</button>
        {!agent.builtin && <button type="button" className="cw-btn" data-kind="danger" disabled={busy} onClick={onDelete}>Delete role</button>}
      </div>
    </form>
  </div>;
}

/** The questions Rova asks on a first call. Saved as one list. */
function QuestionsModal({ wsId, onClose }) {
  const [saved, setSaved] = useState(null);
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`/workspaces/${wsId}/onboarding/quick-start`).then(({ data }) => { setSaved(data.questions || []); setList(data.questions || []); }).catch(() => { setSaved([]); setList([]); }); }, [wsId]);
  const cleaned = list.map((item) => item.trim()).filter(Boolean);
  const save = async (event) => {
    event.preventDefault(); setBusy(true);
    try { await api.put(`/workspaces/${wsId}/onboarding/quick-start`, { questions: cleaned }); toast.success("Questions saved"); onClose(); }
    catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  return <Modal as="form" title="Qualification questions" subtitle="Rova asks these on the first call with a lead. Up to 8." onClose={onClose} locked={busy} onSubmit={save}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="cw-btn" data-kind="primary" disabled={busy || !saved || same(cleaned, saved)}>{busy ? "Saving…" : "Save questions"}</button></>}>
    {!saved ? <p className="cw-muted">Loading questions…</p> : <>
      {list.length === 0 && <p className="cw-muted">No questions saved yet.</p>}
      <ol className="cw-questions">{list.map((question, index) => <li key={index}><span>{index + 1}</span>
        <input className="cw-input" data-size="sm" aria-label={`Question ${index + 1}`} maxLength={200} value={question} onChange={(event) => setList(list.map((item, i) => (i === index ? event.target.value : item)))} />
        <button type="button" className="cw-text" aria-label={`Remove question ${index + 1}`} onClick={() => setList(list.filter((_, i) => i !== index))}>Remove</button></li>)}</ol>
      {list.length < 8 && <button type="button" className="cw-add" style={{ alignSelf: "flex-start" }} onClick={() => setList([...list, ""])}>+ Add question</button>}
    </>}
  </Modal>;
}

function NewRoleModal({ stages, busy, onCreate, onClose }) {
  const [draft, setDraft] = useState({ name: "", stage: stages[0]?.key || "", actions: CAN_DO[0][0], instructions: "" });
  return <Modal as="form" title="Add a role" subtitle="A role is Rova working one stage with its own permissions and your instructions." onClose={onClose} locked={busy}
    onSubmit={(event) => { event.preventDefault(); onCreate({ name: draft.name, stages: [draft.stage], actions: draft.actions.split(","), instructions: draft.instructions }); }}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="cw-btn" data-kind="primary" disabled={busy || !draft.name.trim() || !draft.stage}>{busy ? "Creating…" : "Create role"}</button></>}>
    <label className="cw-label">Role name<input className="cw-input" data-size="sm" required maxLength={60} placeholder="e.g. Renewal check-in" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
    <label className="cw-label">Works on leads in<select className="cw-input" data-size="sm" value={draft.stage} onChange={(event) => setDraft({ ...draft, stage: event.target.value })}>{stages.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</select></label>
    <label className="cw-label">May do<select className="cw-input" data-size="sm" value={draft.actions} onChange={(event) => setDraft({ ...draft, actions: event.target.value })}>{CAN_DO.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label className="cw-label">Instructions<textarea className="cw-input" rows={4} maxLength={2000} placeholder="What should Rova do in this role?" value={draft.instructions} onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} /></label>
  </Modal>;
}

/** The seven steps a lead goes through, each filled in from this workspace's saved settings. */
function journey(team) {
  const { manager, channels, agents } = team;
  const calling = channels.calling || {};
  const voice = channels.voice || {};
  const hours = calling.window?.start && calling.window?.end ? `${calling.window.start} to ${calling.window.end}` : "";
  const tries = calling.max_attempts ? `Up to ${calling.max_attempts} ${calling.max_attempts === 1 ? "try" : "tries"}` : "";
  const delay = Number(calling.initial_delay_seconds) || 0;
  const mode = manager.lead_plans;
  const waits = [];
  const first = !voice.connected ? ["Rova cannot call yet", voice.reason || "Voice agent not connected", "warn"]
    : calling.enabled === false ? ["Calling is switched off", "No first call is placed", "warn"]
    : calling.call_mode === "automatic" ? [delay > 0 ? `Rova · ${delayText(delay)} after the lead arrives` : "Rova · as soon as the lead arrives", ["Automatic", tries, hours && `inside ${hours}`].filter(Boolean).join(" · ")]
    : calling.call_mode === "scheduled" ? [`Rova · at the start of calling hours${calling.window?.start ? ` (${calling.window.start})` : ""}`, ["Automatic", tries].filter(Boolean).join(" · ")]
    : ["Only when someone presses Call", "Waits for you", "wait"];
  const plan = mode === "off" ? ["Lead plans are off", "No plan is written", "warn"] : ["Orbit · after an answered call or a meeting", "Automatic"];
  const approval = mode === "off" ? ["Nothing to approve", "Lead plans are off"] : mode === "auto" ? ["Not needed", "Plans run on their own"] : ["You, on Home or from the approval email", "Waits for you", "wait"];
  const limits = `Up to ${manager.max_calls_per_day} calls and ${manager.max_emails_per_day} emails a day${hours ? `, calls inside ${hours}` : ""}`;
  const steps = mode === "off" ? ["No plan, so no planned steps", "Follow-ups you add yourself still show in Follow-ups"] : manager.calls === "off" ? ["Rova in that role · emails only", `AI calls are off in Autonomy · ${limits}`, "warn"]
    : ["Rova in that role", `${mode === "auto" ? "Automatic" : "Automatic once approved"} · ${limits}`];
  // Meetings never wait for the daily plan: Rova asks the lead's times on the call, then the meeting setting decides.
  const meeting = manager.meeting_mode === "auto" ? ["Rova asks the lead’s times; the first free one is booked and emailed, with a reminder before", "Automatic"]
    : manager.meeting_mode === "app" ? ["Rova asks the lead’s times", "You confirm in the app", "wait"]
    : ["Rova asks the lead’s times, then phones you", "Your yes on the call books it", "wait"];
  // No answer: the retries run by themselves (longer break, another time of day); the rule is shown on the first-call step.
  if (first.length === 2) first[1] += " · no answer: tries again later, at another time of day";
  const care = agents.find((agent) => agent.role === "customer_care");
  const won = care?.enabled ? ["Customer care takes over", "Automatic"] : ["Customer care is off", "Nothing is sent after a deal is won", "warn"];
  const list = [["New lead", "From your lead sources", "Automatic"], ["First call", ...first], ["Plan and insight", ...plan], ["Approval", ...approval], ["Follow-up and proposal steps", ...steps], ["Meeting", ...meeting], ["Won", ...won]];
  list.forEach(([, , , tone], index) => { if (tone === "wait") waits.push(index + 1); });
  return { list, waits, mode };
}

export default function Crew() {
  const { ws } = useOutletContext();
  const ai = useAiStatus(ws);
  const base = `/app/w/${ws.id}`;
  const [team, setTeam] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState("");
  const [dialog, setDialog] = useState("");

  const loadTeam = useCallback(() => cachedGet(`/workspaces/${ws.id}/ai-agents`, undefined, (data) => { setTeam(data); setError(""); }).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  useEffect(() => { loadTeam(); }, [loadTeam]);

  const send = async (key, request, message) => {
    setBusy(key);
    try { const { data } = await request(); setTeam(data); if (message) toast.success(message); return data; }
    catch (e) { fail(e); return null; }
    finally { setBusy(""); }
  };
  const toggle = (agent) => send(agent.id, () => api.patch(`/workspaces/${ws.id}/ai-agents/${agent.id}`, { enabled: !agent.enabled }), `${agent.name} switched ${agent.enabled ? "off" : "on"}`);

  const header = <header className="cw-head"><div><h1>AI crew</h1><p>Two agents do the work. A role is the calling agent working one stage with its own permissions and your instructions.</p></div></header>;
  if (!team) return <div className="sm cw">{header}{error ? <p role="alert" className="sm-alert">{error}</p> : <p className="cw-muted">Loading your AI crew…</p>}</div>;

  const { manager, channels } = team;
  const perf = team.performance || {};
  const days = perf.days || 7;
  const orbit = perf.strategist || {};
  const rova = perf.calling || {};
  const voice = channels?.voice || {};
  const open = team.agents.find((agent) => agent.id === editing);
  const flow = journey({ ...team, channels: channels || {} });
  const orbitWorked = orbit.plans_written > 0 || orbit.waiting > 0 || orbit.insights > 0;
  const counts = manager.last_plan?.action_counts;
  const context = rova.lead_context || {};
  const noContext = (context.fallback || 0) + (context.no_model || 0) + (context.skipped || 0);
  const answeredShare = rova.calls_placed > 0 ? `${Math.round((rova.calls_answered / rova.calls_placed) * 100)}% of calls` : "";
  const planMode = { review: "wait for your approval", auto: "run on their own", off: "are switched off" }[manager.lead_plans];
  const last = rova.last_call;

  const row = (agent) => {
    const activity = agent.activity || {};
    const firstCall = agent.role === "first_call";
    const skipped = Object.entries(activity.skipped_by_reason || {});
    const worked = activity.planned > 0 || activity.done > 0 || activity.failed > 0 || (firstCall && rova.first_calls_placed > 0);
    const lastAt = [activity.last_at, firstCall && rova.first_calls_last_at].filter(Boolean).sort().pop();
    const blocked = agent.enabled ? agent.capabilities.filter((entry) => !entry.available) : [];
    return <tr key={agent.id} data-testid={`role-${agent.role}`}>
      <td><p className="cw-role-name">{agent.builtin ? ROLE_NAME[agent.role] || agent.name : agent.name}{!agent.builtin && <span> · yours</span>}</p>
        <p className="cw-small">{agent.builtin ? agent.description : agent.instructions ? `Your instructions: “${agent.instructions}”` : agent.description || "No instructions yet."}</p>
        {firstCall && rova.first_calls_placed > 0 && <p className="cw-small" data-testid="first-calls">{plural(rova.first_calls_placed, "first call")} placed when leads arrived, {rova.first_calls_answered} answered.</p>}
        {skipped.length > 0 && <p className="cw-small" data-tone="warn">{activity.skipped} not carried out: {skipped.map(([code, count]) => `${count} ${SKIPPED[code] || code.replace(/_/g, " ")}`).join(", ")}. Each lead shows the reason.</p>}
        {!agent.enabled && activity.planned > 0 && <p className="cw-small" data-tone="warn">{plural(activity.planned, "planned step")} will be closed when due, because this role is off.</p>}
        {blocked.map((entry) => <p key={entry.action} className="cw-small" data-tone="warn">{ABILITY[entry.action]} cannot run: {entry.note}</p>)}</td>
      <td>{agent.stages.map((stage) => stage.label).join(", ") || "No stage"}</td>
      <td><span className="cw-may">{agent.actions.map((key) => <span key={key}>{ABILITY[key]}</span>)}</span></td>
      <td className="cw-num">{worked ? <>{activity.planned || 0} · {activity.done || 0} · <span data-tone={activity.failed > 0 ? "warn" : undefined}>{activity.failed || 0}</span></> : <span className="cw-idle">No activity in the last {days} days</span>}</td>
      <td className="cw-when">{lastAt ? when(lastAt) : "—"}</td>
      <td className="cw-row-end"><button type="button" className="cw-btn" onClick={() => setEditing(agent.id)} aria-label={`Edit ${agent.name}`}>Edit</button>
        <label className="cw-switch"><input type="checkbox" role="switch" aria-label={`${agent.name} is on`} checked={agent.enabled} disabled={busy === agent.id} onChange={() => toggle(agent)} /></label></td>
    </tr>;
  };

  return <div className="sm cw">
    {header}
    {error && <p role="alert" className="sm-alert">{error}</p>}

    <div className="cw-g2">
      <section className="cw-card" data-testid="agent-manager">
        <div className="cw-who"><span className="cw-mark" aria-hidden="true">O</span><div><h2>Orbit · Strategist <Chip tone={manager.enabled ? "good" : ""}>{manager.enabled ? "Daily run on" : "Daily run off"}</Chip></h2>
          <p>Writes a plan and an insight for a lead after its call, and prepares the morning plan when the daily run is on.</p></div></div>
        {orbitWorked ? <div className="cw-tiles">
          <Tile label="PLANS" value={orbit.plans_written || 0} note={`written in ${days} days`} />
          <Tile label="APPROVED" value={orbit.approved || 0} note={[orbit.approved_automatically > 0 && `${orbit.approved_automatically} automatically`, orbit.rejected > 0 && `${orbit.rejected} rejected by you`].filter(Boolean).join(" · ") || "none rejected"} />
          <Tile label="WAITING" value={orbit.waiting || 0} note={orbit.waiting > 0 ? <Link to={base}>on Home now</Link> : "nothing waits for you"} tone={orbit.waiting > 0 ? "wait" : undefined} />
          <Tile label="INSIGHTS" value={orbit.insights || 0} note="saved on leads" />
        </div> : <p className="cw-idle" data-testid="orbit-idle">No activity in the last {days} days.</p>}
        <p className="cw-line">Lead plans {planMode}.</p>
        <p className="cw-line">{manager.enabled
          ? <>{manager.last_plan ? <>Last morning plan: {manager.last_plan.day}{counts ? `, ${plural(counts.calls || 0, "call")} and ${plural(counts.emails || 0, "email")} planned` : ""}</> : "No morning plan prepared yet"}{manager.next_run_at ? ` · next run ${when(manager.next_run_at)}` : ` · runs at ${manager.run_time}`}</>
          : "The daily plan is not prepared while the daily run is off."}</p>
        {orbit.plans_from_template > 0 && <p className="cw-small">{plural(orbit.plans_from_template, "plan")} in these {days} days {orbit.plans_from_template === 1 ? "was a template" : "were templates"} because the AI model did not answer. Each is marked on its lead; one still waiting for approval is rewritten when the model answers.</p>}
        {orbit.plans_after_no_answer > 0 && <p className="cw-small">{plural(orbit.plans_after_no_answer, "plan")} written for leads who never answered.</p>}
        <div className="cw-model"><p className="cw-small">{ai.model?.label ? <>Orbit thinks with <b>{ai.model.label}</b>. </> : ""}Change the model in the top bar.</p>
          <button type="button" className="cw-btn" disabled={["checking", "loading"].includes(ai.state)} onClick={() => ai.run("Reply with exactly AI connection working.", []).catch(() => {})}>{ai.state === "checking" ? "Testing…" : "Test connection"}</button>
          <p className="cw-small" role="status" aria-live="polite">{{ loading: "Reading the saved model…", checking: "Sending a short request to the model (up to 60 seconds)…", working: `Working. ${ai.model?.label || "The model"} answered${ai.checkedAt ? ` at ${ai.checkedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}.`,
            failed: ai.detail || "The model did not answer. Choose another model or try again.", missing: "This model has no provider key on the server, so it cannot answer. Choose another model.", untested: "Not tested yet." }[ai.state]}</p></div>
        <div className="cw-links"><Link to={`${base}/agents/autonomy`}>Autonomy and daily run</Link><Link to={`${base}/brain`}>Business brain</Link><Link to={`${base}/brain/strategy`}>Sales strategy</Link></div>
      </section>

      <section className="cw-card" data-testid="agent-voice">
        <div className="cw-who"><span className="cw-mark" data-kind="voice" aria-hidden="true">R</span><div><h2>Rova · Calling agent <Chip tone={voice.connected ? "good" : "warn"}>{voice.connected ? "Voice agent connected" : voice.paused ? "Calling paused" : "Not connected"}</Chip></h2>
          <p>The one voice that speaks to leads. Every role below is Rova with a different brief.</p></div></div>
        {rova.calls_placed > 0 ? <div className="cw-tiles">
          <Tile label="CALLS" value={rova.calls_placed} note={`placed in ${days} days`} />
          <Tile label="ANSWERED" value={rova.calls_answered || 0} note={answeredShare} />
          <Tile label="PLAN CALLS TODAY" value={manager.plan_calls_today ?? 0} note={`of ${manager.max_calls_per_day} a day`} />
          <Tile label="WITH LEAD CONTEXT" value={context.ai || 0} note="calls briefed by AI" />
        </div> : <p className="cw-idle" data-testid="rova-idle">No calls in the last {days} days.</p>}
        <p className="cw-line">{voice.provider ? <>{voice.agent_name ? `${voice.agent_name} · ` : ""}{voice.provider}{voice.number ? ` · calls from ${voice.number}` : ""}{voice.detail ? ` · ${voice.detail}` : ""}</> : voice.reason || "No voice agent is set up yet."}</p>
        {!voice.connected && voice.provider && voice.reason && <p className="cw-small" data-tone="warn">{voice.reason}</p>}
        {last && <p className="cw-line">Last call: {last.lead_id ? <Link to={`${base}/leads?lead=${last.lead_id}`}>{last.lead_name || "a lead"}</Link> : "a lead"}, {when(last.at)}, {last.answered ? "answered" : "not answered"}{length(last.duration_seconds) ? `, ${length(last.duration_seconds)}` : ""}</p>}
        {noContext > 0 && <p className="cw-small">For {plural(noContext, "call")} the lead’s context was not prepared by AI; Rova called with the standard brief.</p>}
        <div className="cw-links"><Link to={`${base}/agents/voice`}>Voice agent</Link><Link to={`${base}/qualification`}>Qualification rules and calling</Link>
          <button type="button" className="cw-add" onClick={() => setDialog("questions")}>Qualification questions</button></div>
      </section>
    </div>

    <section className="cw-card" aria-labelledby="cw-roles">
      <div className="cw-card-head" style={{ alignItems: "center", marginBottom: 8 }}><h2 id="cw-roles">Rova’s roles</h2><button type="button" className="cw-btn" data-kind="primary" disabled={!team.stages.length} onClick={() => setDialog("role")}>+ Add a role</button></div>
      <p className="cw-muted" style={{ marginBottom: 8 }}>Numbers are the last {days} days: planned · done · failed, counted from the daily plan and lead plans.</p>
      <div className="cw-scroll"><table className="cw-table"><thead><tr><th scope="col">Role</th><th scope="col">Owns stage</th><th scope="col">May do</th><th scope="col" className="cw-num">Planned · done · failed</th><th scope="col">Last run</th><th scope="col" className="cw-row-end">On</th></tr></thead>
        <tbody>{team.agents.map(row)}</tbody></table></div>
      {team.unassigned_stages.length > 0 && <p role="note" className="cw-note" style={{ marginTop: 12 }}>No role works on <b>{team.unassigned_stages.map((stage) => stage.label).join(", ")}</b> leads, so those come to you as tasks.</p>}
    </section>

    <section className="cw-card" aria-labelledby="cw-flow">
      <div className="cw-card-head" style={{ alignItems: "center", marginBottom: 8 }}><h2 id="cw-flow">How a lead moves</h2><Link to={`${base}/agents/automations`} style={{ fontSize: 13 }}>Automations</Link></div>
      <ol className="cw-flow">{flow.list.map(([title, what, how, tone], index) => <li key={title} data-testid={`step-${index + 1}`}><p>{index + 1}</p><p>{title}</p><p>{what}</p><p data-tone={tone || undefined}>{how}</p></li>)}</ol>
      <div className="cw-banner" data-testid="flow-mode"><p>{flow.mode === "auto" ? <><b>Lead plans run on their own.</b> Calls and emails in a plan go out without a click, inside your limits and calling hours.{flow.waits.length ? ` Step${flow.waits.length > 1 ? "s" : ""} ${flow.waits.join(" and ")} still wait${flow.waits.length > 1 ? "" : "s"} for you.` : ""}</>
        : flow.mode === "off" ? <><b>Lead plans are off.</b> Orbit writes no plan after a call, so nothing follows the first call by itself.</>
        : <><b>Lead plans wait for you.</b> Step{flow.waits.length > 1 ? "s" : ""} {flow.waits.join(" and ")} wait{flow.waits.length > 1 ? "" : "s"} for your decision. Switch plans to run on their own and approved kinds of steps go out without a click.</>}
        {" "}A lead can also be handed to you by a rule in Automations.</p>
        <Chip tone={flow.mode === "auto" ? "good" : ""}>{flow.mode === "auto" ? "On its own" : flow.mode === "off" ? "Off" : "Review"}</Chip>
        <Link className="cw-btn" to={`${base}/agents/autonomy`}>Change in Autonomy</Link></div>
    </section>

    {dialog === "questions" && <QuestionsModal wsId={ws.id} onClose={() => setDialog("")} />}
    {dialog === "role" && <NewRoleModal stages={team.stages} busy={busy === "new"} onClose={() => setDialog("")}
      onCreate={async (body) => { if (await send("new", () => api.post(`/workspaces/${ws.id}/ai-agents`, body), "Role created")) setDialog(""); }} />}
    {open && <AgentDialog agent={open} stages={team.stages} busy={busy === "save"} onClose={() => setEditing("")}
      onSave={async (changes) => { if (await send("save", () => api.patch(`/workspaces/${ws.id}/ai-agents/${open.id}`, changes), "Saved")) setEditing(""); }}
      onDelete={async () => { if (window.confirm(`Delete ${open.name}?`) && await send("save", () => api.delete(`/workspaces/${ws.id}/ai-agents/${open.id}`), "Role deleted")) setEditing(""); }} />}
  </div>;
}
