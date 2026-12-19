import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, Background, Controls, Handle, Position, BaseEdge, EdgeLabelRenderer, getSmoothStepPath, applyNodeChanges } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Bell, CalendarDays, CheckSquare, HelpCircle, Mail, Maximize2, MessageCircle, Minimize2, Phone, Repeat, ScanEye, X, Zap } from "lucide-react";
import api, { API } from "../../lib/api";
import Modal from "../../components/Modal";
import { Bone } from "../../components/Skeleton";
import CrewCharacter, { tintFor } from "../../components/CrewCharacters";
import { clock, FeedChangeModal, failToast } from "../../components/StepChange";
import { AgentChat } from "./CrewChat";
import { FollowUpPlan, PlanWithAi, StageRules, StageStrip } from "./CrewFlowPlan";
import "./CrewFlow.css";

// Opens an agent's own page (set by the AI crew page), from a box's face or a dialog.
export const OpenAgent = createContext(null);
// Which box is open in the side panel, and whether review mode dims everything that does not need the owner.
const FlowUi = createContext({ selected: "", review: false });
export { clock, FeedChangeModal };

const fail = failToast;
const KIND = { call: "AI call", email: "Email", whatsapp: "WhatsApp", notify: "Note for you", task: "Task for you", meeting: "Meeting", lead_request: "Lead question" };
const KIND_ICON_OF = { call: Phone, email: Mail, whatsapp: MessageCircle, notify: Bell, task: CheckSquare, meeting: CalendarDays, lead_request: HelpCircle, start: Zap, repeat: Repeat };
const icon = (kind, size = 16) => { const Icon = KIND_ICON_OF[kind] || CheckSquare; return <Icon size={size} strokeWidth={1.8} />; };
const KIND_ICON = Object.fromEntries(Object.keys(KIND_ICON_OF).map((key) => [key, icon(key)]));
const COL = 300;          // distance between boxes, left to right
const ROW = 210;          // distance between lanes
const STEP_X = 1000;      // where automation lanes start

/* ------------------------------------------------------------------ words */
export function delayText(calling) {
  if (!calling) return "";
  if (calling.mode === "manual") return "calls only when you press Call";
  if (calling.mode === "scheduled") return `calls new leads at ${calling.window?.start || "9:30"} each morning`;
  const seconds = calling.delay_seconds || 0;
  if (seconds < 60) return "calls every new lead right away";
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `calls within ${minutes} min` : `calls within ${Math.round(minutes / 60)} h`;
}

// The steps an automation can really run (automations.KINDS on the server).
// WhatsApp is last and marked manual: the app cannot send it, it only reminds you to send it from your phone.
const STEP_KINDS = [["email", "Email", "From your mailbox or SalesMars mail"], ["call", "AI call", "Your calling agent phones them"], ["notify", "Note for you", "A reminder in your bell"], ["whatsapp", "WhatsApp · manual", "Not automatic: you get a reminder to send it from your phone"]];
const HEALTH_TEXT = { ok: "Working", setup: "Set up", off: "Off", manual: "Manual" };

const hoursText = (hours) => hours.map((h) => (h < 1 ? `${Math.round(h * 60)} min` : h < 24 ? `${h} h` : h === 24 ? "1 day" : `${h / 24} days`)).join(", ");

export function stepWhen(step, triggerType) {
  if (step.parent) return step.condition === "call_answered" ? "If they answer" : "If no answer";
  const minutes = Number(step.offset_minutes) || 0;
  const amount = (m) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? "" : "s"}`);
  if (triggerType === "meeting") {
    if (step.anchor !== "meeting") return "When it is booked";
    if (!minutes) return "When the meeting starts";
    return minutes < 0 ? `${amount(-minutes)} before the meeting` : `${amount(minutes)} after it starts`;
  }
  const at = step.at && minutes >= 1440 ? ` at ${step.at}` : "";
  return minutes ? `After ${amount(minutes)}${at}` : "Right away";
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/* ------------------------------------------------------------------ boxes */
function Face({ agent, size = 32 }) {
  if (!agent) return null;
  const who = agent.character || "custom";
  return <span className="cf-face" style={{ width: size, height: size }} aria-hidden="true"><CrewCharacter who={who} size={size} tint={who === "custom" ? tintFor(agent.id) : undefined} /></span>;
}

function FaceButton({ agent }) {
  const openAgent = useContext(OpenAgent);
  if (!agent?.id || !openAgent) return <Face agent={agent} />;
  return <button type="button" className="cf-facebtn nodrag" onClick={() => openAgent(agent.id)} aria-label={`Open ${agent.name}`} title={`Open ${agent.name}`}><Face agent={agent} /></button>;
}

function BoxNode({ id, data }) {
  const ui = useContext(FlowUi);
  const live = data.live || {};
  const dim = ui.review && !live.needs;
  return <div className="cf-box" data-tone={data.tone || undefined} data-shape={data.shape || undefined} data-testid={`box-${data.testid || ""}`}
    data-selected={ui.selected === id || undefined} data-running={live.running ? true : undefined} data-needs={live.needs ? true : undefined} data-dim={dim || undefined} data-health={data.health || undefined}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button type="button" className="cf-hit nodrag" onClick={data.onOpen} aria-label={data.label || data.title} />
    {(live.running || live.needs || live.waiting) ? <span className="cf-badges" aria-hidden="true">
      {live.running ? <i data-kind="running">{live.running} now</i> : null}
      {live.needs ? <i data-kind="needs">{live.needs} need you</i> : null}
      {live.waiting ? <i data-kind="waiting">{live.waiting} waiting</i> : null}
    </span> : null}
    {data.health && data.health !== "off" ? <span className="cf-health" data-health={data.health} title={data.fix || HEALTH_TEXT[data.health]}>{HEALTH_TEXT[data.health]}</span> : null}
    <div className="cf-box-head">
      {data.agent ? <FaceButton agent={data.agent} /> : data.icon ? <span className="cf-icon" aria-hidden="true">{data.icon}</span> : null}
      <div>{data.kicker && <p className="cf-kicker">{data.kicker}</p>}<h3>{data.title}</h3></div>
    </div>
    {data.lines?.filter(Boolean).map((line, index) => <p key={index} className="cf-line" data-tone={line.tone || undefined}>{line.text || line}</p>)}
    {data.chip && <span className="cf-chip" data-tone={data.chip.tone || undefined}>{data.chip.text}</span>}
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>;
}

function AddNode({ data }) {
  return <div className="cf-addbox">
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button type="button" className="cf-plus nodrag" data-ai="true" onClick={data.onAdd} aria-label={data.label} title="Plan with AI">+</button>
    {data.text && <span>{data.text}</span>}
    {data.onManual && <button type="button" className="cw-text nodrag" onClick={data.onManual}>or add one step yourself</button>}
  </div>;
}

function PlusEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data, style }) {
  const [path, x, y] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 16 });
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
    {/* Leads in flight: a dot travels along the line while the next box has work waiting or running. */}
    {data?.flowing && path ? <circle r="4" className="cf-dot"><animateMotion dur="2.6s" repeatCount="indefinite" path={path} /></circle> : null}
    {(data?.label || data?.onAdd) && <EdgeLabelRenderer>
      <div className="cf-edge nodrag nopan" style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}>
        {data.label && <span className="cf-edge-label" data-tone={data.tone || undefined}>{data.label}</span>}
        {data.onAdd && <button type="button" className="cf-plus" data-size="sm" onClick={data.onAdd} aria-label={data.addLabel || "Add a step here"}>+</button>}
      </div>
    </EdgeLabelRenderer>}
  </>;
}

const nodeTypes = { box: BoxNode, add: AddNode };
const edgeTypes = { plus: PlusEdge };

/* ------------------------------------------------------------------ graph from the real flow */
const BRANCH_TEMPLATES = {
  no: [{ template: "new_lead", text: "Follow up leads who don’t answer" }, { template: "quiet", text: "Monthly nudge for quiet leads" }],
  yes: [{ template: "proposal", text: "Follow up after a proposal" }],
  meeting: [{ template: "meeting", text: "Reminders before each meeting" }],
  customer: [{ template: "won", text: "Welcome new customers" }],
};

export function buildGraph(flow, open) {
  const nodes = [];
  const edges = [];
  const agentById = Object.fromEntries((flow.agents || []).map((agent) => [agent.id, agent]));
  const rova = agentById[flow.calling?.agent?.agent_id] || { name: flow.calling?.agent?.agent_name || "Calling agent", character: "rova" };
  const edge = (source, target, data = {}, extra = {}) => edges.push({ id: `${source}->${target}`, source, target, type: "plus", data, ...extra });

  // 1. Where leads come from.
  const live = (flow.sources || []).filter((row) => row.connected || row.leads_today);
  const idle = (flow.sources || []).filter((row) => !row.connected && !row.leads_today);
  nodes.push({ id: "sources", type: "box", position: { x: 0, y: 0 }, data: {
    testid: "sources", nodeKey: "sources", health: live.length ? "ok" : "setup", fix: live.length ? "" : "Connect where your leads come from", icon: KIND_ICON.start, kicker: "Start", title: "When a new lead comes…", label: "Lead sources",
    lines: [...live.map((row) => `${row.label} · ${row.leads_today} today`), idle.length ? { text: `${idle.map((row) => row.label).join(", ")}: not set up`, tone: "muted" } : null],
    chip: { text: `${plural(flow.leads_today || 0, "new lead")} today` }, onOpen: () => open("sources") } });

  // 2. The calling agent.
  const calling = flow.calling || {};
  nodes.push({ id: "calling", type: "box", position: { x: COL, y: 0 }, data: {
    testid: "calling", nodeKey: "calling", live: { running: calling.running || 0, waiting: calling.waiting || 0 }, agent: rova, kicker: "Calling agent", title: `${rova.name} ${delayText(calling)}`, label: `${rova.name}, calling agent`,
    tone: calling.voice?.ready ? undefined : "warn", health: calling.voice?.ready ? "ok" : "setup", fix: calling.voice?.ready ? "" : "Set up the voice agent so calls can go out",
    lines: [
      `${plural(calling.today?.placed || 0, "call")} today · ${calling.today?.answered || 0} answered`,
      calling.running ? { text: `${plural(calling.running, "call")} going on now`, tone: "live" } : null,
      calling.waiting ? `${calling.waiting} waiting · next at ${clock(calling.next?.at)}` : { text: "Nothing waiting", tone: "muted" },
      calling.voice?.ready ? null : { text: "Voice agent not set up", tone: "warn" },
    ],
    chip: { text: `No answer? Tries again after ${hoursText(calling.retry_hours || []).split(", ").slice(0, 2).join(", ")}…` },
    onOpen: () => open("calling") } });
  edge("sources", "calling");

  // 3. The yes / no question.
  const q = flow.qualify?.today || {};
  nodes.push({ id: "qualify", type: "box", position: { x: COL * 2, y: 0 }, data: {
    testid: "qualify", nodeKey: "qualify", health: "ok", icon: KIND_ICON.lead_request, shape: "question", kicker: "After the call", title: "Qualified?", label: "Qualified or not",
    lines: [`Today: ${q.qualified || 0} yes · ${q.not_qualified || 0} no`], onOpen: () => open("qualify") } });
  edge("calling", "qualify");

  const lanes = { new: [], yes: [], no: [], meeting: [], customer: [] };
  (flow.automations || []).forEach((automation) => lanes[automation.branch]?.push(automation));

  const addAutomationLane = (automation, laneId, y, from, label, x0 = STEP_X) => {
    const stats = automation.stats || {};
    const agent = agentById[automation.agent?.agent_id] || (automation.agent?.agent_name ? { name: automation.agent.agent_name } : null);
    const head = `auto-${automation.id}`;
    const voiceOk = !!flow.calling?.voice?.ready;
    const hasCall = (automation.steps || []).some((step) => step.kind === "call");
    const autoHealth = !automation.enabled ? "off" : !(automation.steps || []).length ? "setup" : hasCall && !voiceOk ? "setup" : "ok";
    const autoFix = !automation.enabled ? "Switched off" : !(automation.steps || []).length ? "Add its steps" : hasCall && !voiceOk ? "Its AI calls need the voice agent" : "";
    nodes.push({ id: head, type: "box", position: { x: x0, y }, data: {
      testid: `automation-${automation.id}`, nodeKey: `automation:${automation.id}`, live: { running: stats.running || 0, needs: stats.needs_you || 0 }, agent, icon: agent ? undefined : KIND_ICON.repeat, kicker: agent ? `${agent.name} · ${automation.enabled ? "on" : "off"}` : automation.enabled ? "On" : "Off",
      title: automation.name, tone: automation.enabled ? undefined : "off", health: autoHealth, fix: autoFix,
      lines: [stats.waiting ? `${stats.waiting} waiting · next ${clock(stats.next_at)}` : { text: "Nothing waiting", tone: "muted" },
        stats.done_today ? `${stats.done_today} done today` : null],
      onOpen: () => open("automation", { automation }) } });
    edge(from, head, { label });
    const top = (automation.steps || []).filter((step) => !step.parent);
    let previous = head;
    top.forEach((step, index) => {
      const id = `step-${automation.id}-${step.id}`;
      const children = (automation.steps || []).filter((child) => child.parent === step.id);
      const per = stats.steps?.[step.id] || {};
      nodes.push({ id, type: "box", position: { x: x0 + COL * (index + 1), y }, data: {
        testid: `step-${step.id}`, nodeKey: `step:${automation.id}:${step.id}`, live: { running: per.running || 0, needs: per.needs_you || 0, waiting: per.waiting || 0 }, icon: KIND_ICON[step.kind], kicker: stepWhen(step, automation.trigger?.type), title: step.label || KIND[step.kind] || step.kind,
        label: `${KIND[step.kind]}: ${step.label || stepWhen(step, automation.trigger?.type)}`, tone: automation.enabled ? undefined : "off",
        health: !automation.enabled ? "off" : step.kind === "call" && !voiceOk ? "setup" : step.kind === "whatsapp" ? "manual" : "ok", fix: step.kind === "call" && !voiceOk ? "Set up the voice agent so this call can go out" : step.kind === "whatsapp" ? "Not automatic: you send this WhatsApp by hand. Change it to an email to make it automatic." : "",
        lines: [step.kind === "email" ? `Email · ${step.sender === "platform" || !flow.email?.own ? "SalesMars mail" : "your mailbox"}` : step.kind === "whatsapp" ? "WhatsApp · manual, you send it" : KIND[step.kind], per.waiting ? `${per.waiting} waiting · next ${clock(per.next_at)}` : null, per.done_today ? `${per.done_today} done today` : null,
          ...children.map((child) => ({ text: `${stepWhen(child)} → ${KIND[child.kind]}`, tone: "muted" }))],
        onOpen: () => open("step", { automation, step }) } });
      edge(previous, id, { onAdd: () => open("add-step", { automation, index }), addLabel: `Add a step before ${step.label || KIND[step.kind]}` });
      previous = id;
    });
    const end = `end-${automation.id}`;
    nodes.push({ id: end, type: "add", position: { x: x0 + COL * (top.length + 1), y: y + 36 }, data: { label: `Plan more steps for ${automation.name} with AI`, text: top.length ? "Plan more with AI" : "Plan the steps with AI",
      onAdd: () => open("plan", { automation, index: top.length }), onManual: () => open("add-step", { automation, index: top.length }) } });
    edge(previous, end);
    return laneId;
  };

  const addEmptyLane = (branch, y, from, label, x0 = STEP_X) => {
    const id = `empty-${branch}`;
    nodes.push({ id, type: "add", position: { x: x0, y: y + 36 }, data: { label: `Plan with AI: ${BRANCH_TEMPLATES[branch][0].text}`, text: `${BRANCH_TEMPLATES[branch][0].text} · plan with AI`, onAdd: () => open("plan", { branch }) } });
    edge(from, id, { label });
  };

  // 4. Yes: book a meeting, the built-in reminder, then meeting automations; other "yes" automations below it.
  const meeting = flow.meeting || {};
  const modeText = { auto: "Books a free time at once", owner_call: "Calls you for a yes first", app: "Asks you in the app first" }[meeting.mode] || "";
  // ready: a calendar or booking link is connected. Without one no agent offers or pushes a meeting.
  const meetReady = meeting.ready ?? !!meeting.calendar?.connected;
  const meetY = -ROW;
  nodes.push({ id: "meeting", type: "box", position: { x: COL * 3 + 40, y: meetY }, data: {
    testid: "meeting", nodeKey: "meeting", live: { needs: meeting.needs_you || 0, waiting: meeting.upcoming || 0 }, icon: KIND_ICON.meeting, kicker: "Yes", title: "Book a meeting", tone: meetReady ? undefined : "warn",
    health: meetReady ? "ok" : "setup", fix: meetReady ? "" : "Connect Google Calendar or a booking link. Until then no agent offers a meeting; if a lead asks for one, you fix the time.",
    lines: [meeting.calendar?.connected ? (meeting.calendar.provider === "calendly" ? "On your Calendly link" : "Google Calendar + Meet link") : { text: "Connect Google Calendar", tone: "warn" },
      !meetReady ? { text: "Agents don't offer meetings yet", tone: "warn" } : modeText ? { text: modeText, tone: meeting.mode === "auto" ? undefined : "warn" } : null,
      meeting.upcoming ? `${plural(meeting.upcoming, "meeting")} booked · next ${clock(meeting.next?.at)}` : { text: "No meetings booked", tone: "muted" },
      meeting.needs_you ? { text: `${meeting.needs_you} waiting for you`, tone: "warn" } : null],
    onOpen: () => open("meeting") } });
  edge("qualify", "meeting", { label: "Yes", tone: "good" });
  nodes.push({ id: "reminder", type: "box", position: { x: COL * 4 + 40, y: meetY }, data: {
    testid: "reminder", nodeKey: "meeting", health: "ok", icon: KIND_ICON.email, kicker: "Before each meeting", title: `Reminder ${meeting.reminder_hours || 24} h before`,
    lines: ["Email to the lead, and a text if SMS is set up", "After the meeting you get “How did it go?”"], onOpen: () => open("meeting") } });
  edge("meeting", "reminder");
  const afterReminder = COL * 5 + 40;
  lanes.meeting.forEach((automation, index) => addAutomationLane(automation, "meeting", meetY - ROW * index, "reminder", undefined, afterReminder));
  if (!lanes.meeting.length) addEmptyLane("meeting", meetY, "reminder", undefined, afterReminder);
  let y = meetY - ROW * Math.max(lanes.meeting.length, 1);
  lanes.yes.forEach((automation) => { addAutomationLane(automation, "yes", y, "qualify", "Yes"); y -= ROW; });
  if (!lanes.yes.length) { addEmptyLane("yes", y, "qualify", "Yes"); y -= ROW; }
  lanes.customer.forEach((automation) => { addAutomationLane(automation, "customer", y, "meeting", "When they buy"); y -= ROW; });
  if (!lanes.customer.length) addEmptyLane("customer", y, "meeting", "When they buy");

  // 5. No: the follow-up lanes, then automations that start the moment a lead arrives.
  let down = ROW;
  lanes.no.forEach((automation) => { addAutomationLane(automation, "no", down, "qualify", "No / no answer"); down += ROW; });
  if (!lanes.no.length) { addEmptyLane("no", down, "qualify", "No / no answer"); down += ROW; }
  lanes.new.forEach((automation) => { addAutomationLane(automation, "new", down, "sources", "Also from the start"); down += ROW; });
  const liveOf = Object.fromEntries(nodes.map((node) => [node.id, node.data?.live]));
  edges.forEach((row) => { const live = liveOf[row.target]; if (live && (live.waiting || live.running)) row.data = { ...row.data, flowing: true }; });
  // Green lines into parts that work, red dashed lines into parts that need setting up.
  const healthOf = Object.fromEntries(nodes.map((node) => [node.id, node.data?.health]));
  edges.forEach((row) => {
    const target = healthOf[row.target];
    if (target === "setup" || healthOf[row.source] === "setup") row.style = { stroke: "var(--sm-error)", strokeDasharray: "6 4" };
    else if (target === "manual") row.style = { stroke: "var(--sm-warning)", strokeDasharray: "3 5" };
    else if (target === "ok") row.style = { stroke: "color-mix(in srgb, var(--sm-success) 75%, transparent)" };
    else if (target === "off") row.style = { strokeDasharray: "4 4", opacity: 0.6 };
  });
  return { nodes, edges };
}

/* ------------------------------------------------------------------ modals */
function AgentTalk({ ws, agent, onChanged }) {
  const openAgent = useContext(OpenAgent);
  if (!agent?.id) return <p className="cf-note">This agent is not part of your crew yet.</p>;
  return <div className="cf-talk">{openAgent && <p className="cf-note">Teach {agent.name} here, or <button type="button" className="cw-add" onClick={() => openAgent(agent.id)}>open {agent.name}’s page</button> for its playbook and work.</p>}<AgentChat ws={ws} agent={agent} google={{}} onGoogle={() => window.open(`${API}/google/connect?workspace_id=${ws.id}`, "Google Connect", "width=550,height=650")} onChanged={onChanged} /></div>;
}

function Tabs({ value, onChange, items }) {
  return <div className="cf-tabs" role="tablist">{items.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={value === key} onClick={() => onChange(key)}>{label}</button>)}</div>;
}

function CallingModal({ ws, flow, onClose, onSaved }) {
  const calling = flow.calling;
  const agent = (flow.agents || []).find((row) => row.id === calling.agent?.agent_id);
  const [tab, setTab] = useState("timing");
  const [draft, setDraft] = useState({ mode: calling.mode, minutes: Math.round((calling.delay_seconds || 0) / 60), start: calling.window.start, end: calling.window.end, tries: calling.max_attempts || 5 });
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/workspaces/${ws.id}/crm/qualification/calling-settings`, { call_mode: draft.mode, initial_delay_seconds: Math.max(0, Number(draft.minutes) || 0) * 60,
        timezone: calling.timezone, calling_window: { start: draft.start, end: draft.end }, max_attempts: Number(draft.tries) || null });
      toast.success("Calling timing saved"); onSaved(); onClose();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return <Modal size="lg" title={`${agent?.name || "Calling agent"}, your calling agent`} subtitle="Calls every new lead, finds out what they need and tries again when nobody answers." onClose={onClose} locked={busy}
    footer={tab === "timing" ? <><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="button" className="cw-btn" data-kind="primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</button></> : null}>
    <Tabs value={tab} onChange={setTab} items={[["timing", "When it calls"], ["teach", `Teach ${agent?.name || "it"}`]]} />
    {tab === "timing" ? <div className="cf-form">
      <label className="sm-field">When a new lead comes<select className="cw-input" value={draft.mode} onChange={set("mode")}>
        <option value="automatic">Call after a short wait</option><option value="scheduled">Call at the start of calling hours</option><option value="manual">Only when I press Call</option></select></label>
      {draft.mode === "automatic" && <label className="sm-field">Wait before calling (minutes)<input className="cw-input" type="number" min="0" max="1440" value={draft.minutes} onChange={set("minutes")} /></label>}
      <div className="cf-two"><label className="sm-field">Calls from<input className="cw-input" type="time" value={draft.start} onChange={set("start")} /></label>
        <label className="sm-field">Until<input className="cw-input" type="time" value={draft.end} onChange={set("end")} /></label></div>
      <label className="sm-field">Most tries per lead<input className="cw-input" type="number" min="1" max="10" value={draft.tries} onChange={set("tries")} /></label>
      <p className="cf-note">If nobody answers it tries again after {hoursText(calling.retry_hours || [])}, each time at a different part of the day. A call back the lead asks for is always kept.</p>
    </div> : <AgentTalk ws={ws} agent={agent} onChanged={onSaved} />}
  </Modal>;
}

function MeetingModal({ ws, flow, onClose, onSaved, onConnectCalendar }) {
  const meeting = flow.meeting;
  const [mode, setMode] = useState(meeting.mode);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.get(`/workspaces/${ws.id}/ai-ops/settings`);
      const keep = ["enabled", "run_time", "timezone", "plan_approval", "calls", "lead_emails", "max_calls_per_day", "max_emails_per_day", "report_email", "meeting_duration_minutes", "meeting_hours", "meeting_days"];
      await api.put(`/workspaces/${ws.id}/ai-ops/settings`, { ...Object.fromEntries(keep.filter((key) => data[key] !== undefined).map((key) => [key, data[key] ?? ""])), meeting_mode: mode });
      toast.success("Meeting booking saved"); onSaved(); onClose();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return <Modal title="Book a meeting" subtitle="When a lead wants to meet on a call, this is what happens." onClose={onClose} locked={busy}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="button" className="cw-btn" data-kind="primary" onClick={save} disabled={busy || mode === meeting.mode}>{busy ? "Saving…" : "Save"}</button></>}>
    <div className="cf-form" role="radiogroup" aria-label="When a lead wants a meeting">
      {[["auto", "Book a free time at once", "The lead gets the invite and a Meet link right away. You see it in your calendar."],
        ["owner_call", "Call me for a yes first", "The meeting waits until you say yes on a short call."],
        ["app", "Ask me in the app first", "The meeting waits until you approve it here."]].map(([key, title, text]) =>
        <label key={key} className="cf-choice" data-on={mode === key || undefined}><input type="radio" name="meeting-mode" checked={mode === key} onChange={() => setMode(key)} /><span><b>{title}</b>{key === "auto" && " (recommended)"}<small>{text}</small></span></label>)}
      {!(meeting.ready ?? meeting.calendar?.connected) && <div className="cf-callout" data-testid="meeting-not-ready"><p><b>Meetings are not set up yet, so no agent offers or pushes a meeting.</b> Calls and emails move leads towards a decision instead. If a lead asks to meet, you are told and you fix the time. Connect Google Calendar (or a booking link) and the agents start offering meetings.</p><button type="button" className="cw-btn" data-kind="primary" onClick={onConnectCalendar}>Connect Google Calendar</button></div>}
    </div>
  </Modal>;
}

function StepModal({ ws, automation, step, index, flow, onClose, onSaved }) {
  const adding = !step;
  const trigger = automation.trigger?.type;
  const agent = (flow.agents || []).find((row) => row.id === automation.agent?.agent_id);
  const top = (automation.steps || []).filter((row) => !row.parent);
  const before = top[index - 1];
  const initial = step || { kind: "email", offset_minutes: before ? (Number(before.offset_minutes) || 0) + 1440 : 0, at: "", subject: "", message: "", label: "", anchor: trigger === "meeting" ? "meeting" : "enrol", condition: "always", sender: "" };
  const own = !!flow.email?.own;
  const absolute = Math.abs(Number(initial.offset_minutes) || 0);
  const startUnit = absolute && absolute % 1440 === 0 ? "days" : absolute && absolute % 60 === 0 ? "hours" : "minutes";
  const [tab, setTab] = useState("step");
  const [draft, setDraft] = useState({ ...initial, amount: startUnit === "days" ? absolute / 1440 : startUnit === "hours" ? absolute / 60 : absolute, unit: startUnit,
    side: Number(initial.offset_minutes) < 0 ? "before" : "after" });
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  const minutes = (Number(draft.amount) || 0) * ({ days: 1440, hours: 60, minutes: 1 }[draft.unit]) * (trigger === "meeting" && draft.anchor === "meeting" && draft.side === "before" ? -1 : 1);
  const save = async (remove = false) => {
    setBusy(true);
    const row = { id: step?.id, kind: draft.kind, offset_minutes: minutes, at: draft.unit === "days" ? draft.at || "" : "", anchor: draft.anchor, condition: draft.condition || "always",
      parent: draft.parent || "", subject: draft.subject || "", message: draft.message || "", label: draft.label || "", sender: draft.kind === "email" && draft.sender === "platform" ? "platform" : "" };
    let steps = [...(automation.steps || [])];
    if (remove) steps = steps.filter((item) => item.id !== step.id && item.parent !== step.id);
    else if (adding) { const at = top[index] ? steps.indexOf(top[index]) : steps.length; steps.splice(at, 0, { ...row, id: undefined }); }
    else steps = steps.map((item) => (item.id === step.id ? row : item));
    try {
      await api.put(`/workspaces/${ws.id}/automations/${automation.id}`, { steps: steps.map(({ id, ...rest }) => (id ? { id, ...rest } : rest)) });
      toast.success(remove ? "Step removed" : adding ? "Step added" : "Step saved"); onSaved(); onClose();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const footer = tab === "step" ? <>
    {!adding && <button type="button" className="cw-btn" data-kind="danger" onClick={() => window.confirm("Remove this step?") && save(true)} disabled={busy}>Remove</button>}
    <span className="cf-grow" />
    <button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button>
    <button type="button" className="cw-btn" data-kind="primary" onClick={() => save(false)} disabled={busy || (draft.kind !== "call" && !String(draft.message || "").trim())}>{busy ? "Saving…" : adding ? "Add step" : "Save"}</button></> : null;
  return <Modal size="lg" title={adding ? `Add a step to “${automation.name}”` : `${KIND[step.kind]} · ${automation.name}`} subtitle={agent ? `${agent.name} does this step.` : undefined} onClose={onClose} locked={busy} footer={footer}>
    {agent && <Tabs value={tab} onChange={setTab} items={[["step", "The step"], ["teach", `Teach ${agent.name}`]]} />}
    {tab === "step" ? <div className="cf-form">
      <div className="sm-field"><span>What happens</span>
        <div className="cf-kinds" role="radiogroup" aria-label="What happens">{STEP_KINDS.map(([key, title, text]) =>
          <button key={key} type="button" role="radio" aria-checked={draft.kind === key} className="cf-kind" onClick={() => setDraft((current) => ({ ...current, kind: key }))}>
            <span className="cf-icon" aria-hidden="true">{icon(key, 18)}</span><b>{title}</b><small>{text}</small></button>)}</div></div>
      {!draft.parent && <div className="cf-two">
        <label className="sm-field">{trigger === "meeting" && draft.anchor === "meeting" ? "How long" : "Wait"}<span className="cf-inline"><input className="cw-input" type="number" min="0" value={draft.amount} onChange={set("amount")} />
          <select className="cw-input" value={draft.unit} onChange={set("unit")}><option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option></select></span></label>
        {trigger === "meeting" && draft.anchor === "meeting" ? <label className="sm-field">&nbsp;<select className="cw-input" value={draft.side} onChange={set("side")}><option value="before">before the meeting</option><option value="after">after it starts</option></select></label>
          : draft.unit === "days" ? <label className="sm-field">At (optional)<input className="cw-input" type="time" value={draft.at || ""} onChange={set("at")} /></label> : <span />}
      </div>}
      <label className="sm-field">Short name (optional)<input className="cw-input" value={draft.label || ""} onChange={set("label")} maxLength={60} placeholder="Second try" /></label>
      {draft.kind === "email" && <div className="sm-field"><span>Sent from</span>
        <div className="cf-senders" role="radiogroup" aria-label="Sent from">
          <label className="cf-choice" data-on={draft.sender !== "platform" || undefined}><input type="radio" name="sender" checked={draft.sender !== "platform"} onChange={() => setDraft((current) => ({ ...current, sender: "" }))} />
            <span><b>Your mailbox</b><small>{own ? flow.email.sending_from || "Your connected email" : "Not connected yet: goes out as SalesMars mail until you connect Gmail or SMTP in Settings"}</small></span></label>
          <label className="cf-choice" data-on={draft.sender === "platform" || undefined}><input type="radio" name="sender" checked={draft.sender === "platform"} onChange={() => setDraft((current) => ({ ...current, sender: "platform" }))} />
            <span><b>SalesMars mail</b><small>Sent by SalesMars on your behalf; replies come to you</small></span></label>
        </div></div>}
      {draft.kind === "email" && <label className="sm-field">Subject<input className="cw-input" value={draft.subject || ""} onChange={set("subject")} maxLength={200} /></label>}
      <label className="sm-field">{draft.kind === "call" ? "What the call is about" : "Message"}<textarea className="cw-input" rows={5} value={draft.message || ""} onChange={set("message")} maxLength={2000}
        placeholder={draft.kind === "call" ? "Ask if they still need help and book a time." : "Hi {{first_name}}, …"} /></label>
      <p className="cf-note">Keep it short: one line of context, one question. You can use {"{{first_name}}"}, {"{{business}}"} and {"{{booking_link}}"}.{draft.kind === "whatsapp" ? " The app does not send WhatsApp: when it is due you get the message ready to send from your phone, under Needs you." : ""}</p>
    </div> : <AgentTalk ws={ws} agent={agent} onChanged={onSaved} />}
  </Modal>;
}

function AutomationModal({ ws, automation, flow, onClose, onSaved, onPlan }) {
  const agent = (flow.agents || []).find((row) => row.id === automation.agent?.agent_id);
  const [tab, setTab] = useState("about");
  const [busy, setBusy] = useState(false);
  const manual = (automation.steps || []).filter((step) => step.kind === "whatsapp");
  // WhatsApp cannot go out on its own: turn those steps into emails with the same words (the subject is their label).
  const toEmail = async () => {
    setBusy(true);
    try {
      const steps = (automation.steps || []).map((step) => (step.kind === "whatsapp" ? { ...step, kind: "email", subject: step.subject || step.label || "A quick note from {{business}}", sender: "" } : step));
      await api.put(`/workspaces/${ws.id}/automations/${automation.id}`, { steps });
      toast.success(`${manual.length} WhatsApp step${manual.length === 1 ? " is" : "s are"} now email${manual.length === 1 ? "" : "s"}`); onSaved(); onClose();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const toggle = async () => {
    setBusy(true);
    try { await api.post(`/workspaces/${ws.id}/automations/${automation.id}/toggle`, { enabled: !automation.enabled }); toast.success(automation.enabled ? "Switched off. Waiting steps are cancelled." : "Switched on"); onSaved(); onClose(); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  const triggerText = { lead_added: "a new lead comes", meeting: "a meeting is booked", flow_ended: "a lead finished the new-lead follow-up without answering" }[automation.trigger?.type]
    || `a lead moves to ${(flow.stages || []).find((stage) => stage.key === automation.trigger?.stage)?.label || automation.trigger?.stage}`;
  return <Modal size="lg" title={automation.name} subtitle={`Starts when ${triggerText}. Stops when the lead answers.`} onClose={onClose} locked={busy}
    footer={tab === "about" ? <><button type="button" className="cw-btn" onClick={() => { onClose(); onPlan(); }} disabled={busy}>Plan with AI</button><span className="cf-grow" /><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Close</button><button type="button" className="cw-btn" data-kind={automation.enabled ? undefined : "primary"} onClick={toggle} disabled={busy}>{busy ? "Saving…" : automation.enabled ? "Switch off" : "Switch on"}</button></> : null}>
    {agent && <Tabs value={tab} onChange={setTab} items={[["about", "Steps"], ["teach", `Teach ${agent.name}`]]} />}
    {tab === "about" && manual.length > 0 && <div className="cf-callout" data-tone="manual"><p>{manual.length} WhatsApp step{manual.length === 1 ? " is" : "s are"} manual: the app cannot send WhatsApp, so each one only reminds you to send it from your phone.</p>
      <button type="button" className="cw-btn" data-kind="primary" disabled={busy} onClick={toEmail}>Make {manual.length === 1 ? "it an email" : "them emails"}</button></div>}
    {tab === "about" ? <ol className="cf-steps">{(automation.steps || []).filter((step) => !step.parent).map((step) => <li key={step.id}><span aria-hidden="true">{KIND_ICON[step.kind]}</span><div><b>{step.label || KIND[step.kind]}</b><small>{stepWhen(step, automation.trigger?.type)} · {KIND[step.kind]}</small></div></li>)}
      {!(automation.steps || []).length && <li className="cf-note">No steps yet. Use + on the canvas to add one.</li>}</ol>
      : <AgentTalk ws={ws} agent={agent} onChanged={onSaved} />}
  </Modal>;
}

function SourcesModal({ flow, onClose, onConnect }) {
  return <Modal title="Where your leads come from" subtitle="Every lead from these places is called by your calling agent." onClose={onClose}
    footer={<button type="button" className="cw-btn" onClick={onClose}>Close</button>}>
    <ul className="cf-sources">{(flow.sources || []).map((row) => <li key={row.key}><div><b>{row.label}</b><small>{row.connected ? `${row.leads_today} new today${row.how ? ` · ${row.how}` : ""}` : "Not set up"}{row.error ? ` · ${row.error}` : ""}</small></div>
      {!row.connected && row.key !== "manual" && <button type="button" className="cw-btn" data-kind="primary" onClick={() => onConnect(row.key)}>Connect</button>}</li>)}</ul>
  </Modal>;
}

function QualifyModal({ flow, onClose, base }) {
  const q = flow.qualify?.today || {};
  return <Modal title="Qualified?" subtitle="After each answered call the lead is scored from what they said. Qualified leads move to Qualified; the rest move to Lost or get followed up." onClose={onClose}
    footer={<><Link className="cw-btn" to={`${base}/settings/crm/qualification`}>Change the questions and score</Link><button type="button" className="cw-btn" onClick={onClose}>Close</button></>}>
    <p className="cf-big">{q.qualified || 0} <small>yes today</small> · {q.not_qualified || 0} <small>no today</small></p>
  </Modal>;
}

/* ------------------------------------------------------------------ the live list */
const GROUPS = [["running", "Now"], ["needs_you", "Needs you"], ["upcoming", "Coming up"], ["done", "Done today"], ["failed", "Didn’t work"], ["skipped", "Skipped"]];

export function Feed({ feed, agents, onChange, label = "What your crew is doing", empty = "Nothing yet today. When a lead comes, every call, email and meeting shows up here." }) {
  const byName = Object.fromEntries((agents || []).map((agent) => [agent.id, agent]));
  if (!feed) return <aside className="cf-feed" aria-busy="true" aria-label={label}>{Array.from({ length: 6 }, (_, i) => <div key={i} className="cf-feed-skel"><Bone w={28} h={28} r={8} /><span><Bone w="70%" h={11} /><Bone w="45%" h={10} /></span></div>)}</aside>;
  return <aside className="cf-feed" aria-label={label}>
    {!feed.items.length && <p className="cf-note">{empty}</p>}
    {GROUPS.map(([state, label]) => {
      const rows = feed.items.filter((row) => row.state === state).slice(0, state === "done" ? 30 : 40);
      if (!rows.length) return null;
      return <section key={state}><h3 data-state={state}>{label} <span>{feed.counts[state]}</span></h3>
        <ul>{rows.map((row) => <li key={row.id} data-state={row.state}>
          {byName[row.agent.id] ? <Face agent={byName[row.agent.id]} size={28} /> : <span className="cf-icon" data-size="sm" aria-hidden="true">{icon(row.kind, 14)}</span>}
          <div><p><b>{row.agent.name || (row.source === "meeting" ? "You" : row.source === "automation" ? "Automation" : "AI")}</b> · {row.title} · {row.lead_name}</p><small>{clock(row.at)}{row.detail ? ` · ${row.detail}` : ""}</small></div>
          {row.editable && <button type="button" className="cw-text" onClick={() => onChange(row)}>Change</button>}
          {row.answerable && <button type="button" className="cw-text" onClick={() => onChange(row)}>Answer</button>}
        </li>)}</ul></section>;
    })}
  </aside>;
}

/* ------------------------------------------------------------------ the side panel of one box */
const PANEL_TABS = [["overview", "Overview"], ["connections", "Connections"], ["decision", "Decision"], ["runs", "Runs"]];
const BOX_KINDS = new Set(["sources", "calling", "qualify", "meeting", "automation", "step"]);
const STATE_TEXT = { running: "Now", needs_you: "Needs you", upcoming: "Planned", done: "Done", failed: "Didn’t work", skipped: "Skipped" };

export function nodeIdOf(selection) {
  if (!selection) return "";
  if (selection.kind === "automation") return `auto-${selection.automation.id}`;
  if (selection.kind === "step") return `step-${selection.automation.id}-${selection.step.id}`;
  return selection.kind;
}

function Uses({ flow, selection, onConnect, onConnectCalendar }) {
  const calling = flow.calling || {};
  const rows = [];
  const voice = () => rows.push({ key: "voice", name: "Voice agent", ok: !!calling.voice?.ready, text: calling.voice?.ready ? `${calling.voice.agent_name || "Your voice agent"} places the calls` : "Not set up: calls cannot go out" });
  const email = () => rows.push({ key: "email", name: "Email", ok: true, text: flow.email?.own ? `Your mailbox ${flow.email.sending_from || ""}, or SalesMars mail where a step chooses it` : "SalesMars mail on your behalf (connect Gmail or SMTP to send as you)" });
  const whatsapp = () => rows.push({ key: "whatsapp", name: "WhatsApp", ok: true, text: "Ready for you to send from your phone; it shows up under Needs you" });
  const calendar = () => rows.push({ key: "calendar", name: "Google Calendar", ok: !!flow.meeting?.calendar?.connected, text: flow.meeting?.calendar?.connected ? "Free times and Meet links" : "Not connected", connect: flow.meeting?.calendar?.connected ? null : onConnectCalendar });
  const kinds = selection.kind === "step" ? [selection.step.kind] : selection.kind === "automation" ? (selection.automation.steps || []).map((step) => step.kind) : [];
  if (selection.kind === "sources") (flow.sources || []).forEach((row) => rows.push({ key: row.key, name: row.label, ok: row.connected, text: row.connected ? `${row.leads_today} new today${row.how ? ` · ${row.how}` : ""}` : "Not set up", connect: row.connected || row.key === "manual" ? null : () => onConnect?.(row.key) }));
  if (selection.kind === "calling" || selection.kind === "qualify" || kinds.includes("call")) voice();
  if (selection.kind === "meeting") { calendar(); email(); }
  if (kinds.includes("email")) email();
  if (kinds.includes("whatsapp")) whatsapp();
  if (!rows.length) return null;
  return <section className="cf-psec"><h3>Uses</h3><ul className="cf-uses">{rows.map((row) => <li key={row.key} data-ok={row.ok || undefined}>
    <span className="cf-okdot" aria-hidden="true" /><div><b>{row.name}</b><small>{row.text}</small></div>
    {row.connect && <button type="button" className="cw-btn" data-size="sm" data-kind="primary" onClick={row.connect}>Connect</button>}</li>)}</ul></section>;
}

function Connections({ graph, nodeId, flow, selection, onConnect, onConnectCalendar }) {
  const byId = Object.fromEntries(graph.nodes.map((node) => [node.id, node]));
  const link = (id, label) => {
    const node = byId[id];
    if (!node) return null;
    if (node.type !== "box") return <li key={id}><span className="cf-muted">{node.data.text || "Empty: add a step here"}</span>{label && <em>{label}</em>}</li>;
    return <li key={id}><button type="button" className="cf-link" onClick={node.data.onOpen}>{node.data.title}</button>{label && <em>{label}</em>}</li>;
  };
  const incoming = graph.edges.filter((edge) => edge.target === nodeId);
  const outgoing = graph.edges.filter((edge) => edge.source === nodeId);
  return <>
    <section className="cf-psec"><h3>Comes from</h3><ul className="cf-links">{incoming.length ? incoming.map((edge) => link(edge.source, edge.data?.label)) : <li className="cf-muted">This is where the flow starts.</li>}</ul></section>
    <section className="cf-psec"><h3>Goes to</h3><ul className="cf-links">{outgoing.length ? outgoing.map((edge) => link(edge.target, edge.data?.label)) : <li className="cf-muted">Nothing after this yet.</li>}</ul></section>
    <Uses flow={flow} selection={selection} onConnect={onConnect} onConnectCalendar={onConnectCalendar} />
  </>;
}

function Rule({ label, children }) {
  return <li><span>{label}</span><b>{children}</b></li>;
}

const WEIGHT_TEXT = { product_fit: "Fits what you sell", budget_eligibility: "Budget fits", buying_intent: "Wants to buy", purchase_timeline: "Buying soon", decision_readiness: "Can decide" };
const OP_TEXT = { eq: "is", ne: "is not", gte: "at least", lte: "at most", gt: "more than", lt: "less than", contains: "contains", in: "is one of", exists: "is known" };
const ruleText = (rule) => rule.reason || `${String(rule.field || "").replace(/_/g, " ")} ${OP_TEXT[rule.operator] || rule.operator}${rule.operator === "exists" ? "" : ` ${Array.isArray(rule.value) ? rule.value.join(", ") : rule.value}`}`;
const PROFILE_KEYS = ["voice_provider", "product_name", "product_description", "target_customer", "campaign_id", "price_range", "qualification_criteria", "mandatory_qualification_criteria",
  "disqualification_criteria", "required_information", "service_locations", "desired_next_action", "available_next_actions", "special_rules", "weights", "scoring_rules", "qualified_threshold",
  "sales_ready_threshold", "retry"];

/** The real yes/no rule: the default qualification profile's pass mark, weights and must-have rules. The pass mark saves here. */
function QualifyDecision({ ws, base, flow, onSaved }) {
  const [data, setData] = useState(null);
  const [mark, setMark] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`/workspaces/${ws.id}/crm/qualification/profiles`).then(({ data: result }) => {
    setData(result);
    const profile = (result.profiles || []).find((row) => row.id === result.default_profile_id) || (result.profiles || [])[0];
    setMark(profile ? profile.qualified_threshold ?? 50 : null);
  }).catch(() => setData({ profiles: [] })), [ws.id]);
  useEffect(() => { load(); }, [load]);
  const q = flow.qualify?.today || {};
  if (!data) return <div className="cf-psec" aria-busy="true"><Bone w="70%" h={13} /><Bone w="90%" h={11} /><Bone w="60%" h={11} /></div>;
  const profile = (data.profiles || []).find((row) => row.id === data.default_profile_id) || (data.profiles || [])[0];
  const save = async () => {
    setBusy(true);
    try {
      const body = Object.fromEntries(PROFILE_KEYS.filter((key) => profile[key] !== undefined).map((key) => [key, profile[key]]));
      await api.put(`/workspaces/${ws.id}/crm/qualification/profiles/${profile.id}`, { ...body, qualified_threshold: Number(mark) });
      toast.success("Pass mark saved. The next calls use it."); load(); onSaved?.();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return <>
    <section className="cf-psec"><h3>Today</h3><p className="cf-big">{q.qualified || 0} <small>yes</small> · {q.not_qualified || 0} <small>no</small></p></section>
    {!profile ? <section className="cf-psec"><p className="cf-note">No scoring rules yet: each call is judged from what the lead says about need, budget and timing.</p>
      <Link className="cw-btn" to={`${base}/settings/crm/qualification`}>Set the rules</Link></section> : <>
      <section className="cf-psec"><h3>Qualified when the score is at least</h3>
        <div className="cf-mark"><input type="range" min="0" max={profile.sales_ready_threshold || 100} value={mark ?? 50} onChange={(event) => setMark(event.target.value)} aria-label="Pass mark" /><b>{mark}</b></div>
        <p className="cf-note">Sales-ready at {profile.sales_ready_threshold}. Below {mark} the lead goes to follow-up.</p>
        <button type="button" className="cw-btn" data-kind="primary" disabled={busy || Number(mark) === Number(profile.qualified_threshold)} onClick={save}>{busy ? "Saving…" : "Save pass mark"}</button></section>
      <section className="cf-psec"><h3>How the score is made</h3><ul className="cf-rules">{Object.entries(profile.weights || {}).map(([key, value]) => <Rule key={key} label={WEIGHT_TEXT[key] || key}>{value} pts</Rule>)}</ul></section>
      {(profile.mandatory_qualification_criteria || []).length > 0 && <section className="cf-psec"><h3>Must have</h3><ul className="cf-rules">{profile.mandatory_qualification_criteria.map((rule, index) => <li key={index}><b>{ruleText(rule)}</b></li>)}</ul></section>}
      {(profile.disqualification_criteria || []).length > 0 && <section className="cf-psec"><h3>Never qualified if</h3><ul className="cf-rules">{profile.disqualification_criteria.map((rule, index) => <li key={index}><b>{ruleText(rule)}</b></li>)}</ul></section>}
      <Link className="cf-link" to={`${base}/settings/crm/qualification`}>Change questions and all rules</Link>
    </>}
  </>;
}

function Decision({ ws, base, flow, selection, onEdit, onSaved }) {
  const calling = flow.calling || {};
  const meeting = flow.meeting || {};
  const rova = (flow.agents || []).find((row) => row.id === calling.agent?.agent_id)?.name || calling.agent?.agent_name || "Your calling agent";
  const edit = (label = "Change") => <button type="button" className="cw-btn" onClick={onEdit}>{label}</button>;
  if (selection.kind === "qualify") return <QualifyDecision ws={ws} base={base} flow={flow} onSaved={onSaved} />;
  if (selection.kind === "sources") return <section className="cf-psec"><h3>What happens</h3><ul className="cf-rules"><Rule label="Every new lead">goes to {rova}</Rule><Rule label="Then">{rova} {delayText(calling)}</Rule></ul></section>;
  if (selection.kind === "calling") return <section className="cf-psec"><h3>The calling rule</h3><ul className="cf-rules">
    <Rule label="New lead">{delayText(calling)}</Rule><Rule label="Calling hours">{calling.window?.start}–{calling.window?.end}</Rule>
    <Rule label="No answer">tries again after {hoursText(calling.retry_hours || [])}</Rule><Rule label="Most tries">{calling.max_attempts || 5}</Rule>
    <Rule label="Answered">goes to “Qualified?”</Rule><Rule label="Asked to call back">always kept</Rule></ul>{edit("Change the calling rule")}</section>;
  if (selection.kind === "meeting") return <section className="cf-psec"><h3>When a lead wants to meet</h3><ul className="cf-rules">
    <Rule label="Booking">{{ auto: "Books a free time at once", owner_call: "Calls you for a yes first", app: "Asks you in the app first" }[meeting.mode] || "Not set"}</Rule>
    <Rule label="Calendar">{meeting.calendar?.connected ? "Google Calendar + Meet" : "Not connected"}</Rule><Rule label="Reminder">{meeting.reminder_hours || 24} h before, then “How did it go?”</Rule></ul>{edit("Change booking")}</section>;
  const automation = selection.automation;
  const trigger = automation.trigger?.type;
  const startText = { lead_added: "A new lead comes", meeting: "A meeting is booked", flow_ended: "The new-lead follow-up ends without an answer" }[trigger]
    || `A lead moves to ${(flow.stages || []).find((stage) => stage.key === automation.trigger?.stage)?.label || automation.trigger?.stage}`;
  if (selection.kind === "automation") return <section className="cf-psec"><h3>The rule</h3><ul className="cf-rules"><Rule label="Starts when">{startText}</Rule><Rule label="Stops when">the lead answers or moves on</Rule>
    <Rule label="Status">{automation.enabled ? "On" : "Off"}</Rule><Rule label="Steps">{(automation.steps || []).filter((step) => !step.parent).length}</Rule></ul>{edit(automation.enabled ? "Switch off or see steps" : "Switch on")}</section>;
  const step = selection.step;
  const children = (automation.steps || []).filter((child) => child.parent === step.id);
  return <section className="cf-psec"><h3>The rule</h3><ul className="cf-rules"><Rule label="When">{stepWhen(step, trigger)}</Rule><Rule label="Does">{KIND[step.kind]}</Rule>
    {children.map((child) => <Rule key={child.id} label={stepWhen(child)}>{KIND[child.kind]}{child.label ? ` · ${child.label}` : ""}</Rule>)}
    <Rule label="Skipped when">the lead already answered or asked not to be contacted</Rule></ul>
    {step.message && <blockquote className="cf-quote">{step.subject ? <b>{step.subject}</b> : null}{step.message}</blockquote>}{edit("Change this step")}</section>;
}

function Runs({ ws, base, nodeKey, onChangeRow, revision }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let live = true; setRows(null);
    api.get(`/workspaces/${ws.id}/ai-crew/runs`, { params: { node: nodeKey } }).then(({ data }) => { if (live) setRows(data.items || []); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [ws.id, nodeKey, revision]);
  if (!rows) return <ul className="cf-runs" aria-busy="true">{Array.from({ length: 5 }, (_, i) => <li key={i}><Bone w={8} h={8} r={4} /><span><Bone w="60%" h={12} /><Bone w="80%" h={10} /></span></li>)}</ul>;
  if (!rows.length) return <p className="cf-note">No lead has passed through here yet. Each one shows up here with what happened.</p>;
  return <ul className="cf-runs">{rows.map((row, index) => <li key={`${row.id || row.lead_id}-${index}`} data-state={row.state} data-tone={row.tone || undefined}>
    <span className="cf-sdot" title={STATE_TEXT[row.state]} aria-hidden="true" />
    <div><p>{row.lead_id ? <Link to={`${base}/leads/${row.lead_id}`}>{row.lead_name}</Link> : row.lead_name}<small> · {STATE_TEXT[row.state]} · {clock(row.at)}</small></p>
      <small>{row.text}{row.agent ? ` · ${row.agent}` : ""}</small></div>
    {row.editable && <button type="button" className="cw-text" onClick={() => onChangeRow({ id: `${row.source}:${row.id}`, source: row.source, at: row.at, title: row.text.split(" · ")[0] || "Step", lead_name: row.lead_name, detail: row.text, agent: { name: row.agent } })}>Change</button>}
  </li>)}</ul>;
}

function NodePanel({ ws, base, flow, graph, selection, onClose, onEdit, onChangeRow, onConnect, onConnectCalendar, onSaved, revision }) {
  const [tab, setTab] = useState("overview");
  const nodeId = nodeIdOf(selection);
  const node = graph.nodes.find((row) => row.id === nodeId);
  const openAgent = useContext(OpenAgent);
  useEffect(() => { setTab("overview"); }, [nodeId]);
  if (!node) return null;
  const data = node.data;
  const live = data.live || {};
  const agent = data.agent?.id ? data.agent : null;
  return <aside className="cf-panel nowheel" aria-label={`${data.title}: details`} data-testid="node-panel">
    <header className="cf-panel-head">
      {data.agent ? <Face agent={data.agent} size={40} /> : <span className="cf-icon" aria-hidden="true">{data.icon}</span>}
      <div>{data.kicker && <p className="cf-kicker">{data.kicker}</p>}<h2>{data.title}</h2></div>
      <button type="button" className="cf-x" onClick={onClose} aria-label="Close details"><X size={18} /></button>
    </header>
    <Tabs value={tab} onChange={setTab} items={PANEL_TABS} />
    <div className="cf-panel-body">
      {tab === "overview" && <>
        <div className="cf-tiles">
          <span data-kind="running"><b>{live.running || 0}</b>now</span><span data-kind="needs"><b>{live.needs || 0}</b>need you</span><span><b>{live.waiting || 0}</b>waiting</span>
        </div>
        {data.health === "setup" && <p className="cf-fix" role="note">{data.fix || "This part needs setting up"}</p>}
        <section className="cf-psec"><h3>Right now</h3>{data.lines?.filter(Boolean).map((line, index) => <p key={index} className="cf-line" data-tone={line.tone || undefined}>{line.text || line}</p>)}
          {data.chip && <p className="cf-line">{data.chip.text}</p>}</section>
        {agent && <section className="cf-psec"><h3>Who does it</h3><div className="cf-who"><Face agent={agent} size={32} /><b>{agent.name}</b>
          {openAgent && <button type="button" className="cw-btn" data-size="sm" onClick={() => openAgent(agent.id)}>Open {agent.name}</button>}</div></section>}
        <div className="cf-panel-actions">
          {selection.kind !== "qualify" && <button type="button" className="cw-btn" data-kind="primary" onClick={onEdit}>Change settings</button>}
          <button type="button" className="cw-btn" onClick={() => setTab("runs")}>See leads</button>
        </div>
      </>}
      {tab === "connections" && <Connections graph={graph} nodeId={nodeId} flow={flow} selection={selection} onConnect={onConnect} onConnectCalendar={onConnectCalendar} />}
      {tab === "decision" && <Decision ws={ws} base={base} flow={flow} selection={selection} onEdit={onEdit} onSaved={onSaved} />}
      {tab === "runs" && <Runs ws={ws} base={base} nodeKey={data.nodeKey} onChangeRow={onChangeRow} revision={revision} />}
    </div>
  </aside>;
}

/** Review mode: everything waiting for the owner, with a yes right here for AI plan steps. */
function ReviewList({ ws, base, feed, onChangeRow, onSaved }) {
  const rows = (feed?.items || []).filter((row) => row.state === "needs_you");
  const [busy, setBusy] = useState("");
  const approve = async (row) => {
    setBusy(row.id);
    try { await api.post(`/workspaces/${ws.id}/ai-ops/actions/${row.id.slice(7)}/approve`, {}); toast.success("Approved. Your crew does it now."); onSaved(); }
    catch (e) { fail(e); } finally { setBusy(""); }
  };
  return <aside className="cf-panel nowheel" aria-label="Waiting for you" data-testid="review-panel">
    <header className="cf-panel-head"><span className="cf-icon" aria-hidden="true"><ScanEye size={18} /></span><div><p className="cf-kicker">Review</p><h2>{rows.length ? `${rows.length} waiting for you` : "Nothing waiting for you"}</h2></div></header>
    <div className="cf-panel-body">{!rows.length ? <p className="cf-note">When the crew needs a yes, a time or an answer from you, it shows up here and its box turns amber.</p>
      : <ul className="cf-runs">{rows.map((row) => <li key={row.id} data-state="needs_you"><span className="cf-sdot" aria-hidden="true" />
        <div><p>{row.lead_id ? <Link to={`${base}/leads/${row.lead_id}`}>{row.lead_name}</Link> : row.lead_name}<small> · {row.title}</small></p><small>{row.detail}{row.agent?.name ? ` · ${row.agent.name}` : ""}</small></div>
        <span className="cf-row-actions">{row.source === "action" && <button type="button" className="cw-btn" data-size="sm" data-kind="primary" disabled={busy === row.id} onClick={() => approve(row)}>{busy === row.id ? "…" : "Approve"}</button>}
          {row.editable && <button type="button" className="cw-text" onClick={() => onChangeRow(row)}>Change</button>}
          {row.answerable && <button type="button" className="cw-btn" data-size="sm" data-kind="primary" onClick={() => onChangeRow(row)}>Answer</button>}</span></li>)}</ul>}</div>
  </aside>;
}

/* ------------------------------------------------------------------ page */
export function FlowSkeleton() {
  return <div className="cf-canvas cf-skeleton" aria-busy="true" aria-label="Loading your crew">
    {[[40, 180], [340, 180], [640, 180], [980, 20], [980, 340], [1280, 20], [1280, 340]].map(([x, y], i) => <span key={i} className="cf-skel-box" style={{ left: x, top: y }}><Bone w={32} h={32} r={8} /><Bone w="80%" h={12} /><Bone w="60%" h={10} /><Bone w="70%" h={10} /></span>)}
  </div>;
}

const LAYOUT_KEY = (wsId) => `sm-crew-layout:${wsId}`;
const readLayout = (wsId) => { try { return JSON.parse(window.localStorage.getItem(LAYOUT_KEY(wsId)) || "{}"); } catch { return {}; } };
const FIRST_VIEW = [{ id: "sources" }, { id: "calling" }, { id: "qualify" }, { id: "meeting" }, { id: "reminder" }];

/** The canvas of how leads are handled: boxes from the real flow, a side panel for the open box, review mode and full screen. */
export default function CrewFlow({ ws, base, flow, feed, error, reload, onConnect, strategist, onAskStrategist }) {
  const [dialog, setDialog] = useState(null);
  const [selection, setSelection] = useState(null);
  const [review, setReview] = useState(false);
  const [full, setFull] = useState(false);
  const [change, setChange] = useState(null);
  const [revision, setRevision] = useState(0);
  const instance = useRef(null);
  const moved = useRef(readLayout(ws.id));
  const open = useCallback((kind, payload = {}) => {
    if (BOX_KINDS.has(kind)) { setReview(false); setSelection({ kind, ...payload }); }
    else setDialog({ kind, ...payload });
  }, []);
  const graph = useMemo(() => (flow ? buildGraph(flow, open) : null), [flow, open]);
  const [nodes, setNodes] = useState([]);
  useEffect(() => { if (graph) setNodes(graph.nodes.map((node) => (moved.current[node.id] ? { ...node, position: moved.current[node.id] } : node))); }, [graph]);
  const onNodesChange = useCallback((changes) => setNodes((current) => applyNodeChanges(changes, current)), []);
  const onDragStop = useCallback((event, node) => {
    moved.current = { ...moved.current, [node.id]: node.position };
    try { window.localStorage.setItem(LAYOUT_KEY(ws.id), JSON.stringify(moved.current)); } catch { /* private mode */ }
  }, [ws.id]);
  const tidy = () => { moved.current = {}; try { window.localStorage.removeItem(LAYOUT_KEY(ws.id)); } catch { /* ignore */ } if (graph) setNodes(graph.nodes); window.setTimeout(() => instance.current?.fitView({ padding: 0.12 }), 30); };
  useEffect(() => {
    if (!full) return undefined;
    const onKey = (event) => { if (event.key === "Escape" && !document.querySelector(".md-veil")) setFull(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  const saved = useCallback(() => { reload(); setRevision((value) => value + 1); }, [reload]);
  const connectCalendar = async () => {
    try {
      const { data } = await api.post(`/workspaces/${ws.id}/connectors/google/start`, { services: ["calendar", "gmail"] });
      window.open(data.url, "Google", "width=550,height=650");
      const listener = (event) => { if (event.data?.type === "CONNECTOR_CONNECTED") { toast.success("Google connected"); reload(); window.removeEventListener("message", listener); } };
      window.addEventListener("message", listener);
    } catch (e) { fail(e); }
  };
  // "Change settings" in the panel opens the same dialogs a box used to open.
  const edit = () => {
    if (!selection) return;
    if (selection.kind === "qualify") return;
    setDialog({ ...selection });
  };
  const needs = feed?.counts?.needs_you || 0;
  const broken = graph ? graph.nodes.filter((node) => node.data?.health === "setup") : [];
  const ui = useMemo(() => ({ selected: nodeIdOf(selection), review }), [selection, review]);

  return <div className="cf-flowbox" data-full={full || undefined}>
    {flow && <StageStrip flow={flow} />}
    <div className="cf-toolbar" role="toolbar" aria-label="Flow tools">
      <div className="cf-legend" aria-hidden="true"><span data-kind="ok">Working</span><span data-kind="setup">Needs set-up</span><span data-kind="manual">Manual</span><span data-kind="running">Now</span><span data-kind="needs">Needs you</span><span data-kind="off">Off</span></div>
      <span className="cf-grow" />
      {broken.length > 0 && <button type="button" className="cw-btn" data-size="sm" data-tone="setup" onClick={() => broken[0].data.onOpen()} title={broken.map((node) => `${node.data.title}: ${node.data.fix}`).join("\n")}>
        {broken.length === 1 ? "1 part needs set-up" : `${broken.length} parts need set-up`}</button>}
      <button type="button" className="cw-btn" data-size="sm" aria-pressed={review} onClick={() => { setReview(!review); setSelection(null); }}>
        <ScanEye size={15} aria-hidden="true" /> Review{needs ? <span className="ct-badge">{needs}</span> : null}</button>
      <button type="button" className="cw-btn" data-size="sm" onClick={() => instance.current?.fitView({ padding: 0.12, duration: 300 })}>See everything</button>
      <button type="button" className="cw-btn" data-size="sm" onClick={tidy}>Tidy up</button>
      <button type="button" className="cw-btn" data-size="sm" onClick={() => setFull(!full)} aria-label={full ? "Leave full screen" : "Full screen"}>{full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
    </div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cf-stage">
      {graph ? <div className="cf-canvas" data-testid="crew-canvas">
        <FlowUi.Provider value={ui}>
          <ReactFlow nodes={nodes} edges={graph.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} colorMode="dark" onInit={(value) => { instance.current = value; }}
            fitView fitViewOptions={{ nodes: FIRST_VIEW, padding: 0.18, maxZoom: 1, minZoom: 0.75 }} minZoom={0.25} maxZoom={1.6}
            onNodesChange={onNodesChange} onNodeDragStop={onDragStop} nodesDraggable nodesConnectable={false} elementsSelectable={false} panOnScroll={false} zoomOnScroll
            proOptions={{ hideAttribution: true }} defaultEdgeOptions={{ type: "plus" }}>
            <Background gap={24} size={1} color="#3A2A23" />
            <Controls showInteractive={false} position="bottom-left" />
          </ReactFlow>
        </FlowUi.Provider>
      </div> : <FlowSkeleton />}
      {graph && selection && <NodePanel ws={ws} base={base} flow={flow} graph={graph} selection={selection} onClose={() => setSelection(null)} onEdit={edit} onChangeRow={setChange}
        onConnect={onConnect} onConnectCalendar={connectCalendar} onSaved={saved} revision={revision} />}
      {graph && review && !selection && <ReviewList ws={ws} base={base} feed={feed} onChangeRow={setChange} onSaved={saved} />}
    </div>
    {flow && <div className="fp-grid"><FollowUpPlan flow={flow} strategist={strategist} onPlan={(branch) => setDialog({ kind: "plan", branch })} onStrategist={onAskStrategist} /><StageRules flow={flow} /></div>}
    {dialog?.kind === "calling" && flow && <CallingModal ws={ws} flow={flow} onClose={() => setDialog(null)} onSaved={saved} />}
    {dialog?.kind === "meeting" && flow && <MeetingModal ws={ws} flow={flow} onClose={() => setDialog(null)} onSaved={saved} onConnectCalendar={connectCalendar} />}
    {dialog?.kind === "qualify" && flow && <QualifyModal flow={flow} base={base} onClose={() => setDialog(null)} />}
    {dialog?.kind === "sources" && flow && <SourcesModal flow={flow} onClose={() => setDialog(null)} onConnect={(key) => { setDialog(null); onConnect?.(key); }} />}
    {dialog?.kind === "automation" && <AutomationModal ws={ws} flow={flow} automation={dialog.automation} onClose={() => setDialog(null)} onSaved={saved} onPlan={() => setDialog({ kind: "plan", automation: dialog.automation })} />}
    {(dialog?.kind === "step" || dialog?.kind === "add-step") && <StepModal ws={ws} flow={flow} automation={dialog.automation} step={dialog.step} index={dialog.index ?? 0} onClose={() => setDialog(null)} onSaved={saved} />}
    {dialog?.kind === "plan" && <PlanWithAi ws={ws} automation={dialog.automation} branch={dialog.branch} onClose={() => setDialog(null)} onSaved={saved}
      onManual={dialog.automation ? () => setDialog({ kind: "add-step", automation: dialog.automation, index: dialog.index ?? (dialog.automation.steps || []).filter((step) => !step.parent).length }) : undefined} />}
    {change && <FeedChangeModal ws={ws} flow={flow || { agents: [] }} row={change} onClose={() => setChange(null)} onSaved={saved} />}
  </div>;
}
