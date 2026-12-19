import { useCallback, useEffect, useMemo, useState } from "react";
import { ReactFlow, Background, Controls, Handle, Position, BaseEdge, EdgeLabelRenderer, getSmoothStepPath } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Bell, CalendarDays, CheckSquare, HelpCircle, Mail, MessageCircle, Phone, Repeat, Zap } from "lucide-react";
import api, { API, formatError } from "../../lib/api";
import Modal from "../../components/Modal";
import { Bone } from "../../components/Skeleton";
import CrewCharacter, { tintFor } from "../../components/CrewCharacters";
import { AgentChat } from "./CrewChat";
import "./CrewFlow.css";

const fail = (e) => toast.error(formatError(e.response?.data?.detail || e.message));
const KIND = { call: "AI call", email: "Email", whatsapp: "WhatsApp", notify: "Note for you", task: "Task for you", meeting: "Meeting", lead_request: "Lead question" };
const KIND_ICON_OF = { call: Phone, email: Mail, whatsapp: MessageCircle, notify: Bell, task: CheckSquare, meeting: CalendarDays, lead_request: HelpCircle, start: Zap, repeat: Repeat };
const icon = (kind, size = 16) => { const Icon = KIND_ICON_OF[kind] || CheckSquare; return <Icon size={size} strokeWidth={1.8} />; };
const KIND_ICON = Object.fromEntries(Object.keys(KIND_ICON_OF).map((key) => [key, icon(key)]));
const COL = 300;          // distance between boxes, left to right
const ROW = 210;          // distance between lanes
const STEP_X = 1000;      // where automation lanes start

/* ------------------------------------------------------------------ words */
export function clock(value) {
  if (!value) return "";
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "";
  const now = new Date();
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase();
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(at) - day(now)) / 86400000);
  if (diff === 0) return time;
  if (diff === 1) return `tomorrow ${time}`;
  if (diff === -1) return `yesterday ${time}`;
  return `${at.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

export function delayText(calling) {
  if (!calling) return "";
  if (calling.mode === "manual") return "calls only when you press Call";
  if (calling.mode === "scheduled") return `calls new leads at ${calling.window?.start || "9:30"} each morning`;
  const seconds = calling.delay_seconds || 0;
  if (seconds < 60) return "calls every new lead right away";
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `calls within ${minutes} min` : `calls within ${Math.round(minutes / 60)} h`;
}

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

function BoxNode({ data }) {
  return <div className="cf-box" data-tone={data.tone || undefined} data-shape={data.shape || undefined} data-testid={`box-${data.testid || ""}`}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button type="button" className="cf-hit nodrag" onClick={data.onOpen} aria-label={data.label || data.title} />
    <div className="cf-box-head">
      {data.agent ? <Face agent={data.agent} /> : data.icon ? <span className="cf-icon" aria-hidden="true">{data.icon}</span> : null}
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
    <button type="button" className="cf-plus nodrag" onClick={data.onAdd} aria-label={data.label}>+</button>
    {data.text && <span>{data.text}</span>}
  </div>;
}

function PlusEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data, style }) {
  const [path, x, y] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 16 });
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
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
    testid: "sources", icon: KIND_ICON.start, kicker: "Start", title: "When a new lead comes…", label: "Lead sources",
    lines: [...live.map((row) => `${row.label} · ${row.leads_today} today`), idle.length ? { text: `${idle.map((row) => row.label).join(", ")}: not set up`, tone: "muted" } : null],
    chip: { text: `${plural(flow.leads_today || 0, "new lead")} today` }, onOpen: () => open("sources") } });

  // 2. The calling agent.
  const calling = flow.calling || {};
  nodes.push({ id: "calling", type: "box", position: { x: COL, y: 0 }, data: {
    testid: "calling", agent: rova, kicker: "Calling agent", title: `${rova.name} ${delayText(calling)}`, label: `${rova.name}, calling agent`,
    tone: calling.voice?.ready ? undefined : "warn",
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
    testid: "qualify", icon: KIND_ICON.lead_request, shape: "question", kicker: "After the call", title: "Qualified?", label: "Qualified or not",
    lines: [`Today: ${q.qualified || 0} yes · ${q.not_qualified || 0} no`], onOpen: () => open("qualify") } });
  edge("calling", "qualify");

  const lanes = { new: [], yes: [], no: [], meeting: [], customer: [] };
  (flow.automations || []).forEach((automation) => lanes[automation.branch]?.push(automation));

  const addAutomationLane = (automation, laneId, y, from, label, x0 = STEP_X) => {
    const stats = automation.stats || {};
    const agent = agentById[automation.agent?.agent_id] || (automation.agent?.agent_name ? { name: automation.agent.agent_name } : null);
    const head = `auto-${automation.id}`;
    nodes.push({ id: head, type: "box", position: { x: x0, y }, data: {
      testid: `automation-${automation.id}`, agent, icon: agent ? undefined : KIND_ICON.repeat, kicker: agent ? `${agent.name} · ${automation.enabled ? "on" : "off"}` : automation.enabled ? "On" : "Off",
      title: automation.name, tone: automation.enabled ? undefined : "off",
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
        testid: `step-${step.id}`, icon: KIND_ICON[step.kind], kicker: stepWhen(step, automation.trigger?.type), title: step.label || KIND[step.kind] || step.kind,
        label: `${KIND[step.kind]}: ${step.label || stepWhen(step, automation.trigger?.type)}`, tone: automation.enabled ? undefined : "off",
        lines: [KIND[step.kind], per.waiting ? `${per.waiting} waiting · next ${clock(per.next_at)}` : null, per.done_today ? `${per.done_today} done today` : null,
          ...children.map((child) => ({ text: `${stepWhen(child)} → ${KIND[child.kind]}`, tone: "muted" }))],
        onOpen: () => open("step", { automation, step }) } });
      edge(previous, id, { onAdd: () => open("add-step", { automation, index }), addLabel: `Add a step before ${step.label || KIND[step.kind]}` });
      previous = id;
    });
    const end = `end-${automation.id}`;
    nodes.push({ id: end, type: "add", position: { x: x0 + COL * (top.length + 1), y: y + 36 }, data: { label: `Add a step to ${automation.name}`, text: top.length ? "" : "Add the first step", onAdd: () => open("add-step", { automation, index: top.length }) } });
    edge(previous, end);
    return laneId;
  };

  const addEmptyLane = (branch, y, from, label, x0 = STEP_X) => {
    const id = `empty-${branch}`;
    nodes.push({ id, type: "add", position: { x: x0, y: y + 36 }, data: { label: `Add an automation: ${BRANCH_TEMPLATES[branch][0].text}`, text: BRANCH_TEMPLATES[branch][0].text, onAdd: () => open("new-automation", { branch }) } });
    edge(from, id, { label });
  };

  // 4. Yes: book a meeting, the built-in reminder, then meeting automations; other "yes" automations below it.
  const meeting = flow.meeting || {};
  const modeText = { auto: "Books a free time at once", owner_call: "Calls you for a yes first", app: "Asks you in the app first" }[meeting.mode] || "";
  const meetY = -ROW;
  nodes.push({ id: "meeting", type: "box", position: { x: COL * 3 + 40, y: meetY }, data: {
    testid: "meeting", icon: KIND_ICON.meeting, kicker: "Yes", title: "Book a meeting", tone: meeting.calendar?.connected ? (meeting.mode === "auto" ? undefined : "warn") : "warn",
    lines: [meeting.calendar?.connected ? (meeting.calendar.provider === "calendly" ? "On your Calendly link" : "Google Calendar + Meet link") : { text: "Connect Google Calendar", tone: "warn" },
      modeText ? { text: modeText, tone: meeting.mode === "auto" ? undefined : "warn" } : null,
      meeting.upcoming ? `${plural(meeting.upcoming, "meeting")} booked · next ${clock(meeting.next?.at)}` : { text: "No meetings booked", tone: "muted" },
      meeting.needs_you ? { text: `${meeting.needs_you} waiting for you`, tone: "warn" } : null],
    onOpen: () => open("meeting") } });
  edge("qualify", "meeting", { label: "Yes", tone: "good" });
  nodes.push({ id: "reminder", type: "box", position: { x: COL * 4 + 40, y: meetY }, data: {
    testid: "reminder", icon: KIND_ICON.email, kicker: "Before each meeting", title: `Reminder ${meeting.reminder_hours || 24} h before`,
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
  return { nodes, edges };
}

/* ------------------------------------------------------------------ modals */
function AgentTalk({ ws, agent, onChanged }) {
  if (!agent?.id) return <p className="cf-note">This agent is not part of your crew yet.</p>;
  return <div className="cf-talk"><AgentChat ws={ws} agent={agent} google={{}} onGoogle={() => window.open(`${API}/google/connect?workspace_id=${ws.id}`, "Google Connect", "width=550,height=650")} onChanged={onChanged} /></div>;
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
      {!meeting.calendar?.connected && <div className="cf-callout"><p>Connect Google Calendar so meetings get a free time and a Meet link.</p><button type="button" className="cw-btn" data-kind="primary" onClick={onConnectCalendar}>Connect Google Calendar</button></div>}
    </div>
  </Modal>;
}

function StepModal({ ws, automation, step, index, flow, onClose, onSaved }) {
  const adding = !step;
  const trigger = automation.trigger?.type;
  const agent = (flow.agents || []).find((row) => row.id === automation.agent?.agent_id);
  const top = (automation.steps || []).filter((row) => !row.parent);
  const before = top[index - 1];
  const initial = step || { kind: "email", offset_minutes: before ? (Number(before.offset_minutes) || 0) + 1440 : 0, at: "", subject: "", message: "", label: "", anchor: trigger === "meeting" ? "meeting" : "enrol", condition: "always" };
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
      parent: draft.parent || "", subject: draft.subject || "", message: draft.message || "", label: draft.label || "" };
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
      <label className="sm-field">What happens<select className="cw-input" value={draft.kind} onChange={set("kind")}>
        <option value="call">AI call</option><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="notify">Note for you</option></select></label>
      {!draft.parent && <div className="cf-two">
        <label className="sm-field">{trigger === "meeting" && draft.anchor === "meeting" ? "How long" : "Wait"}<span className="cf-inline"><input className="cw-input" type="number" min="0" value={draft.amount} onChange={set("amount")} />
          <select className="cw-input" value={draft.unit} onChange={set("unit")}><option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option></select></span></label>
        {trigger === "meeting" && draft.anchor === "meeting" ? <label className="sm-field">&nbsp;<select className="cw-input" value={draft.side} onChange={set("side")}><option value="before">before the meeting</option><option value="after">after it starts</option></select></label>
          : draft.unit === "days" ? <label className="sm-field">At (optional)<input className="cw-input" type="time" value={draft.at || ""} onChange={set("at")} /></label> : <span />}
      </div>}
      <label className="sm-field">Short name (optional)<input className="cw-input" value={draft.label || ""} onChange={set("label")} maxLength={60} placeholder="Second try" /></label>
      {draft.kind === "email" && <label className="sm-field">Subject<input className="cw-input" value={draft.subject || ""} onChange={set("subject")} maxLength={200} /></label>}
      <label className="sm-field">{draft.kind === "call" ? "What the call is about" : "Message"}<textarea className="cw-input" rows={5} value={draft.message || ""} onChange={set("message")} maxLength={2000}
        placeholder={draft.kind === "call" ? "Ask if they still need help and book a time." : "Hi {{first_name}}, …"} /></label>
      <p className="cf-note">Keep it short: one line of context, one question. You can use {"{{first_name}}"}, {"{{business}}"} and {"{{booking_link}}"}.{draft.kind === "whatsapp" ? " WhatsApp goes out from your connected WhatsApp number; without one you get the message ready to send yourself." : ""}</p>
    </div> : <AgentTalk ws={ws} agent={agent} onChanged={onSaved} />}
  </Modal>;
}

function AutomationModal({ ws, automation, flow, onClose, onSaved }) {
  const agent = (flow.agents || []).find((row) => row.id === automation.agent?.agent_id);
  const [tab, setTab] = useState("about");
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    setBusy(true);
    try { await api.post(`/workspaces/${ws.id}/automations/${automation.id}/toggle`, { enabled: !automation.enabled }); toast.success(automation.enabled ? "Switched off. Waiting steps are cancelled." : "Switched on"); onSaved(); onClose(); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  const triggerText = { lead_added: "a new lead comes", meeting: "a meeting is booked", flow_ended: "a lead finished the new-lead follow-up without answering" }[automation.trigger?.type]
    || `a lead moves to ${(flow.stages || []).find((stage) => stage.key === automation.trigger?.stage)?.label || automation.trigger?.stage}`;
  return <Modal size="lg" title={automation.name} subtitle={`Starts when ${triggerText}. Stops when the lead answers.`} onClose={onClose} locked={busy}
    footer={tab === "about" ? <><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Close</button><button type="button" className="cw-btn" data-kind={automation.enabled ? undefined : "primary"} onClick={toggle} disabled={busy}>{busy ? "Saving…" : automation.enabled ? "Switch off" : "Switch on"}</button></> : null}>
    {agent && <Tabs value={tab} onChange={setTab} items={[["about", "Steps"], ["teach", `Teach ${agent.name}`]]} />}
    {tab === "about" ? <ol className="cf-steps">{(automation.steps || []).filter((step) => !step.parent).map((step) => <li key={step.id}><span aria-hidden="true">{KIND_ICON[step.kind]}</span><div><b>{step.label || KIND[step.kind]}</b><small>{stepWhen(step, automation.trigger?.type)} · {KIND[step.kind]}</small></div></li>)}
      {!(automation.steps || []).length && <li className="cf-note">No steps yet. Use + on the canvas to add one.</li>}</ol>
      : <AgentTalk ws={ws} agent={agent} onChanged={onSaved} />}
  </Modal>;
}

function NewAutomationModal({ ws, branch, onClose, onSaved }) {
  const [busy, setBusy] = useState("");
  const create = async (template) => {
    setBusy(template);
    try { await api.post(`/workspaces/${ws.id}/automations`, { template }); toast.success("Added. It stays off until you switch it on."); onSaved(); onClose(); }
    catch (e) { fail(e); } finally { setBusy(""); }
  };
  return <Modal title="Add an automation" subtitle="Ready-made steps you can change. It starts switched off." onClose={onClose} locked={!!busy}>
    <div className="cf-form">{(BRANCH_TEMPLATES[branch] || []).map((row) => <button key={row.template} type="button" className="cf-pick" onClick={() => create(row.template)} disabled={!!busy}>{busy === row.template ? "Adding…" : row.text}</button>)}</div>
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

function FeedChangeModal({ ws, row, flow, onClose, onSaved }) {
  const local = (value) => { const at = value ? new Date(value) : new Date(); const pad = (n) => String(n).padStart(2, "0"); return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`; };
  const [when, setWhen] = useState(local(row.at));
  const [agentId, setAgentId] = useState(row.agent?.id || "");
  const [busy, setBusy] = useState(false);
  const [source, id] = [row.source, row.id.slice(row.source.length + 1)];
  const doers = (flow.agents || []).filter((agent) => agent.enabled && ["first_call", "follow_up", "proposal", "customer_care", "custom"].includes(agent.role));
  const run = async (skip) => {
    setBusy(true);
    try {
      if (source === "action") {
        if (skip) await api.post(`/workspaces/${ws.id}/ai-ops/actions/${id}/cancel`);
        else await api.patch(`/workspaces/${ws.id}/ai-ops/actions/${id}`, { scheduled_for: new Date(when).toISOString(), ...(agentId && agentId !== row.agent?.id ? { agent_id: agentId } : {}) });
      } else await api.post(`/workspaces/${ws.id}/ai-crew/steps/${source}/${id}`, skip ? { skip: true } : { at: new Date(when).toISOString() });
      toast.success(skip ? "Skipped" : "Moved"); onSaved(); onClose();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return <Modal title={`${row.title} · ${row.lead_name}`} subtitle={row.detail} onClose={onClose} locked={busy}
    footer={<><button type="button" className="cw-btn" data-kind="danger" onClick={() => run(true)} disabled={busy}>Skip it</button><span className="cf-grow" />
      <button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="button" className="cw-btn" data-kind="primary" onClick={() => run(false)} disabled={busy || !when}>{busy ? "Saving…" : "Save"}</button></>}>
    <div className="cf-form">
      <label className="sm-field">When<input className="cw-input" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} /></label>
      {source === "action" && <label className="sm-field">Who does it<select className="cw-input" value={agentId} onChange={(event) => setAgentId(event.target.value)}>{doers.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>}
    </div>
  </Modal>;
}

/* ------------------------------------------------------------------ the live list */
const GROUPS = [["running", "Now"], ["needs_you", "Needs you"], ["upcoming", "Coming up"], ["done", "Done today"], ["failed", "Didn’t work"], ["skipped", "Skipped"]];

function Feed({ feed, agents, onChange }) {
  const byName = Object.fromEntries((agents || []).map((agent) => [agent.id, agent]));
  if (!feed) return <aside className="cf-feed" aria-busy="true" aria-label="What your crew is doing">{Array.from({ length: 6 }, (_, i) => <div key={i} className="cf-feed-skel"><Bone w={28} h={28} r={8} /><span><Bone w="70%" h={11} /><Bone w="45%" h={10} /></span></div>)}</aside>;
  return <aside className="cf-feed" aria-label="What your crew is doing">
    {!feed.items.length && <p className="cf-note">Nothing yet today. When a lead comes, every call, email and meeting shows up here.</p>}
    {GROUPS.map(([state, label]) => {
      const rows = feed.items.filter((row) => row.state === state).slice(0, state === "done" ? 30 : 40);
      if (!rows.length) return null;
      return <section key={state}><h3 data-state={state}>{label} <span>{feed.counts[state]}</span></h3>
        <ul>{rows.map((row) => <li key={row.id} data-state={row.state}>
          {byName[row.agent.id] ? <Face agent={byName[row.agent.id]} size={28} /> : <span className="cf-icon" data-size="sm" aria-hidden="true">{icon(row.kind, 14)}</span>}
          <div><p><b>{row.agent.name || (row.source === "meeting" ? "You" : row.source === "automation" ? "Automation" : "AI")}</b> · {row.title} · {row.lead_name}</p><small>{clock(row.at)}{row.detail ? ` · ${row.detail}` : ""}</small></div>
          {row.editable && <button type="button" className="cw-text" onClick={() => onChange(row)}>Change</button>}
        </li>)}</ul></section>;
    })}
  </aside>;
}

/* ------------------------------------------------------------------ page */
export function FlowSkeleton() {
  return <div className="cf-canvas cf-skeleton" aria-busy="true" aria-label="Loading your crew">
    {[[40, 180], [340, 180], [640, 180], [980, 20], [980, 340], [1280, 20], [1280, 340]].map(([x, y], i) => <span key={i} className="cf-skel-box" style={{ left: x, top: y }}><Bone w={32} h={32} r={8} /><Bone w="80%" h={12} /><Bone w="60%" h={10} /><Bone w="70%" h={10} /></span>)}
  </div>;
}

export default function CrewFlow({ ws, base, onConnect }) {
  const [flow, setFlow] = useState(null);
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState(null);
  const loadFlow = useCallback(() => api.get(`/workspaces/${ws.id}/ai-crew/flow`).then(({ data }) => { setFlow(data); setError(""); }).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  const loadFeed = useCallback(() => api.get(`/workspaces/${ws.id}/ai-crew/feed`).then(({ data }) => setFeed(data)).catch(() => setFeed((current) => current || { items: [], counts: {} })), [ws.id]);
  const reload = useCallback(() => { loadFlow(); loadFeed(); }, [loadFlow, loadFeed]);
  useEffect(() => {
    reload();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") reload(); }, 30000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const open = useCallback((kind, payload = {}) => setDialog({ kind, ...payload }), []);
  const graph = useMemo(() => (flow ? buildGraph(flow, open) : null), [flow, open]);
  const connectCalendar = async () => {
    try {
      const { data } = await api.post(`/workspaces/${ws.id}/connectors/google/start`, { services: ["calendar", "gmail"] });
      window.open(data.url, "Google", "width=550,height=650");
      const listener = (event) => { if (event.data?.type === "CONNECTOR_CONNECTED") { toast.success("Google connected"); reload(); window.removeEventListener("message", listener); } };
      window.addEventListener("message", listener);
    } catch (e) { fail(e); }
  };

  const counts = feed?.counts || {};
  return <div className="cf-page">
    <div className="cf-strip" aria-live="polite">
      {flow ? <>
        <span><b>{flow.leads_today}</b> new leads today</span>
        <span><b>{flow.calling.today.placed}</b> calls · {flow.calling.today.answered} answered</span>
        <span><b>{counts.upcoming || 0}</b> coming up this week</span>
        <span data-tone={counts.needs_you ? "warn" : undefined}><b>{counts.needs_you || 0}</b> need you</span>
        {counts.running ? <span data-tone="live"><b>{counts.running}</b> happening now</span> : null}
      </> : <><Bone w={140} h={14} /><Bone w={160} h={14} /><Bone w={130} h={14} /><Bone w={90} h={14} /></>}
    </div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cf-body">
      {graph ? <div className="cf-canvas" data-testid="crew-canvas">
        <ReactFlow nodes={graph.nodes} edges={graph.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} colorMode="dark" fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
          minZoom={0.3} maxZoom={1.5} nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} proOptions={{ hideAttribution: true }}
          defaultEdgeOptions={{ type: "plus" }}>
          <Background gap={24} size={1} color="#3A2A23" />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
      </div> : <FlowSkeleton />}
      <Feed feed={feed} agents={flow?.agents} onChange={(row) => open("feed", { row })} />
    </div>
    {dialog?.kind === "calling" && flow && <CallingModal ws={ws} flow={flow} onClose={() => setDialog(null)} onSaved={reload} />}
    {dialog?.kind === "meeting" && flow && <MeetingModal ws={ws} flow={flow} onClose={() => setDialog(null)} onSaved={reload} onConnectCalendar={connectCalendar} />}
    {dialog?.kind === "qualify" && flow && <QualifyModal flow={flow} base={base} onClose={() => setDialog(null)} />}
    {dialog?.kind === "sources" && flow && <SourcesModal flow={flow} onClose={() => setDialog(null)} onConnect={(key) => { setDialog(null); onConnect?.(key); }} />}
    {dialog?.kind === "automation" && <AutomationModal ws={ws} flow={flow} automation={dialog.automation} onClose={() => setDialog(null)} onSaved={reload} />}
    {(dialog?.kind === "step" || dialog?.kind === "add-step") && <StepModal ws={ws} flow={flow} automation={dialog.automation} step={dialog.step} index={dialog.index ?? 0} onClose={() => setDialog(null)} onSaved={reload} />}
    {dialog?.kind === "new-automation" && <NewAutomationModal ws={ws} branch={dialog.branch} onClose={() => setDialog(null)} onSaved={reload} />}
    {dialog?.kind === "feed" && <FeedChangeModal ws={ws} flow={flow} row={dialog.row} onClose={() => setDialog(null)} onSaved={reload} />}
  </div>;
}
