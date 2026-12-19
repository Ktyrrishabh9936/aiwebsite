import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { toast } from "sonner";
import api from "../../lib/api";
import { Chip, Dialog, KIND_LABELS, SwitchOnDialog, WHATSAPP_NOTE, clock, problem } from "./Automations";
import "../../styles/salesmars.css";
import "./Automations.css";
import { Bone, Card } from "../../components/Skeleton";

const DAY = 1440;
const STARTS = [["lead_added", "a lead is added"], ["stage", "a lead moves to a stage"], ["meeting", "a meeting is booked"], ["flow_ended", "the new-lead flow ends with no reply"]];
const UNITS = [["1", "minutes"], ["60", "hours"], [String(DAY), "days"]];
const STOPS = {
  meeting: [["The meeting is cancelled", "stop, and tell you"], ["The meeting is moved", "restart from the new time"], ["You say the lead joined", "the no-show step is skipped"], ["The lead asks for no contact", "stop"], ["You switch this off", "every step still waiting is cancelled"]],
  stage: [["The lead leaves this stage", "stop"], ["The lead answers a call or calls back", "stop, if your rules say so"], ["The lead asks for no contact", "stop"], ["You switch this off", "every step still waiting is cancelled"]],
  lead_added: [["The lead answers a call or calls back", "stop, if your rules say so"], ["The lead becomes a customer or is marked lost", "stop"], ["The lead asks for no contact", "stop"], ["You switch this off", "every step still waiting is cancelled"]],
  flow_ended: [["The lead answers a call or calls back", "stop, if your rules say so"], ["The lead becomes a customer", "stop"], ["The lead asks for no contact", "stop"], ["You switch this off", "every step still waiting is cancelled"]],
};

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const needsPro = (row) => Boolean(row.parent) || ["link_not_opened", "nobody_joined"].includes(row.condition);
/** Top-level steps in their order, each followed by its branches. */
export const ordered = (steps) => steps.filter((row) => !row.parent).flatMap((row) => [row, ...steps.filter((child) => child.parent === row.id)]);
const split = (minutes) => { const size = Math.abs(minutes); return size && size % DAY === 0 ? [size / DAY, DAY] : size && size % 60 === 0 ? [size / 60, 60] : [size, 1]; };

/** The same wording the server uses, so a step reads right before it is saved. */
export function whenText(row, trigger) {
  if (row.parent) return row.condition === "call_answered" ? "↳ if answered" : "↳ if no answer";
  const minutes = Number(row.offset_minutes) || 0;
  if (trigger === "meeting") {
    if (row.anchor !== "meeting") return "At booking";
    const size = Math.abs(minutes), amount = size && size % 60 === 0 ? `${size / 60} h` : `${size} min`;
    return !minutes ? "At the start" : minutes < 0 ? `${amount} before` : `+${amount} after start`;
  }
  const text = minutes < 60 ? (minutes ? `+${minutes} min` : "0 min") : minutes < DAY ? (minutes % 60 === 0 ? `+${minutes / 60} h` : `+${minutes} min`) : `day ${Math.floor(minutes / DAY)}`;
  return row.at && minutes >= DAY ? `${text}, ${clock(row.at)}` : text;
}

function Message({ text, tokens }) {
  return String(text || "").split(/(\{\{\s*\w+\s*\}\})/).map((part, index) => { const name = /^\{\{\s*(\w+)\s*\}\}$/.exec(part)?.[1];
    return name ? <span key={index} className="am-token">{tokens[name] || name}</span> : <span key={index}>{part}</span>; });
}

function StepDialog({ step, trigger, tokens, conditions, calls, onSave, onRemove, onClose }) {
  const meeting = trigger === "meeting", branch = Boolean(step.parent);
  const [amount, unit] = split(step.offset_minutes || 0);
  const [form, setForm] = useState({ ...step, amount, unit: String(unit), timing: !meeting ? "after" : step.anchor !== "meeting" ? "booking" : (step.offset_minutes || 0) <= 0 ? "before" : "after" });
  const area = useRef(null);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const insert = (name) => { const node = area.current, at = node ? node.selectionStart : form.message.length; set("message", `${form.message.slice(0, at)}{{${name}}}${form.message.slice(at)}`); };
  const save = () => {
    const minutes = Math.max(0, Math.round(Number(form.amount) || 0)) * Number(form.unit);
    const timing = meeting && !branch ? (form.timing === "booking" ? { anchor: "enrol", offset_minutes: 0 } : { anchor: "meeting", offset_minutes: form.timing === "before" ? -minutes : minutes })
      : { anchor: "enrol", offset_minutes: minutes };
    if (form.kind !== "call" && !form.message.trim()) { toast.error("Write the message for this step"); return; }
    onSave({ id: form.id, kind: form.kind, parent: form.parent || "", condition: form.condition, subject: form.kind === "email" ? form.subject || "" : "", message: form.message, label: form.label || "",
      at: !meeting && !branch && minutes >= DAY ? form.at || "" : "", ...timing });
  };
  const usable = conditions.filter((item) => (branch ? item.key.startsWith("call_") : !item.key.startsWith("call_") && (meeting || item.key === "always")));
  return <Dialog label="Edit step" onClose={onClose} onSubmit={save}>
    <h2>{branch ? "Branch after the call" : "Step"}</h2>
    <label className="am-label">Channel
      <select className="am-select" aria-label="Channel" value={form.kind} onChange={(event) => set("kind", event.target.value)}>
        <option value="email">Email</option><option value="whatsapp">WhatsApp (you send it)</option><option value="call">AI call</option><option value="notify">Notify you</option></select>
      {form.kind === "whatsapp" && <span className="am-note">{WHATSAPP_NOTE}. The app prepares the message and a link; it does not send WhatsApp.</span>}</label>
    <div className="am-label">{branch ? "How long after the call" : "When"}
      <div className="am-row">
        {meeting && !branch && <select className="am-select" aria-label="Timing" value={form.timing} onChange={(event) => set("timing", event.target.value)}>
          <option value="booking">At booking</option><option value="before">Before the meeting starts</option><option value="after">After the meeting starts</option></select>}
        {!(meeting && !branch && form.timing === "booking") && <><input className="am-input" type="number" min="0" max="400" aria-label="Amount" style={{ width: 84 }} value={form.amount} onChange={(event) => set("amount", event.target.value)} />
          <select className="am-select" aria-label="Unit" value={form.unit} onChange={(event) => set("unit", event.target.value)}>{UNITS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          {!meeting && !branch && <span>after the lead enters</span>}</>}
        {!meeting && !branch && Number(form.amount) * Number(form.unit) >= DAY && <><span>at</span><input className="am-input" type="time" aria-label="Time of day" value={form.at || ""} onChange={(event) => set("at", event.target.value)} /></>}
      </div></div>
    <label className="am-label">Send if
      <select className="am-select" aria-label="Send if" value={form.condition} onChange={(event) => set("condition", event.target.value)}>
        {usable.filter((item) => !item.unavailable).map((item) => <option key={item.key} value={item.key}>{item.label}{item.key === "nobody_joined" ? " (asks you first · Growth Pro)" : item.key === "link_not_opened" ? " (Growth Pro)" : ""}</option>)}</select></label>
    {form.kind === "email" && <label className="am-label">Subject<input className="am-input" data-wide maxLength={200} value={form.subject || ""} onChange={(event) => set("subject", event.target.value)} /></label>}
    <label className="am-label">{form.kind === "call" ? "What the AI should do on this call" : form.kind === "notify" ? "What to tell you" : "Message"}
      <textarea ref={area} className="am-input" aria-label="Message" rows={4} maxLength={2000} value={form.message} onChange={(event) => set("message", event.target.value)} />
      <span className="am-chips">{Object.entries(tokens).filter(([name]) => meeting || (!name.startsWith("meeting_") && name !== "join_link")).map(([name, label]) =>
        <button key={name} type="button" className="am-token" style={{ border: 0, cursor: "pointer" }} onClick={() => insert(name)}>+ {label}</button>)}</span></label>
    {form.kind === "call" && <span className="am-small">Your voice agent places the call inside your calling hours. {calls === "trial" ? "On Free, AI calls work only while your trial calls last." : ""}</span>}
    <label className="am-label">Short name (optional)<input className="am-input" data-wide maxLength={60} value={form.label || ""} onChange={(event) => set("label", event.target.value)} placeholder="e.g. Evening slot" /></label>
    <div className="am-dialog-actions"><button type="button" className="am-text" data-tone="danger" data-left="" onClick={onRemove}>Remove step</button>
      <button type="button" className="am-btn" onClick={onClose}>Cancel</button><button className="am-btn" data-kind="primary">Done</button></div>
  </Dialog>;
}

/** One automation: the Grid of steps, or a chat with the AI that edits the same steps. */
export default function AutomationEdit() {
  const { ws } = useOutletContext();
  const { automationId } = useParams();
  const navigate = useNavigate();
  const base = `/app/w/${ws.id}/agents`;
  const url = `/workspaces/${ws.id}/automations/${automationId}`;
  const [doc, setDoc] = useState(null);
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState({ type: "lead_added" });
  const [steps, setSteps] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState("grid");
  const [editing, setEditing] = useState(null);     // {step, fresh}
  const [dialog, setDialog] = useState(null);       // "on" | {test}
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [hideTip, setHideTip] = useState(false);
  const [chat, setChat] = useState([]);
  const [say, setSay] = useState("");
  const [dragged, setDragged] = useState("");

  const take = useCallback((data) => { setDoc(data); setName(data.name); setTrigger(data.trigger); setSteps(ordered(data.steps)); setDirty(false); }, []);
  useEffect(() => { let live = true; api.get(url).then(({ data }) => { if (live) take(data); }).catch((e) => { if (live) setError(problem(e)); }); return () => { live = false; }; }, [url, take]);

  const crumbs = <p className="am-crumb"><Link to={base}>AI crew</Link> › <Link to={`${base}/automations`}>Automations</Link> › {doc ? name || "Automation" : "…"}</p>;
  if (!doc) return <div className="sm am">{crumbs}{error ? <p role="alert" className="sm-alert">{error}</p> : <div className="sk-stack" role="status" aria-label="Loading"><Bone w={280} h={24} r={6} /><Card height={160} lines={3} /><Card height={300} lines={6} /></div>}</div>;

  const type = trigger.type, pro = doc.plan.pro_steps;
  const change = (next) => { setSteps(ordered(next)); setDirty(true); };
  const body = () => ({ name, trigger, steps: steps.map(({ id, kind, offset_minutes, at, anchor, condition, parent, subject, message, label }) => ({ id, kind, offset_minutes, at, anchor, condition, parent, subject, message, label })) });
  const tops = steps.filter((row) => !row.parent);
  const numberOf = (row) => { if (!row.parent) return String(tops.indexOf(row) + 1); const parent = tops.findIndex((item) => item.id === row.parent);
    return `${parent + 1}${"abcdefgh"[steps.filter((item) => item.parent === row.parent).indexOf(row)] || ""}`; };
  const move = (row, by) => { const list = [...tops], from = list.indexOf(row), to = from + by; if (to < 0 || to >= list.length) return; list.splice(from, 1); list.splice(to, 0, row); change([...list, ...steps.filter((item) => item.parent)]); };
  const addStep = () => { const last = tops[tops.length - 1];
    setEditing({ fresh: true, step: { id: newId(), kind: "email", parent: "", condition: "always", subject: "", message: "", label: "", at: "",
      anchor: type === "meeting" ? "meeting" : "enrol", offset_minutes: type === "meeting" ? -60 : last ? Math.min(400 * DAY, (Math.floor(last.offset_minutes / DAY) + 1) * DAY) : 0 } }); };
  const addBranch = () => { const call = [...tops].reverse().find((row) => row.kind === "call"); if (!call) { toast.error("Add an AI call step first: a branch says what happens after a call"); return; }
    const taken = steps.filter((row) => row.parent === call.id).map((row) => row.condition);
    setEditing({ fresh: true, step: { id: newId(), kind: "whatsapp", parent: call.id, condition: taken.includes("call_not_answered") ? "call_answered" : "call_not_answered", subject: "", message: "", label: "", at: "", anchor: "enrol", offset_minutes: 0 } }); };
  const saveStep = (row) => { change(editing.fresh ? [...steps, row] : steps.map((item) => (item.id === row.id ? { ...item, ...row } : item)).filter((item) => row.kind === "call" || item.parent !== row.id)); setEditing(null); };
  const removeStep = () => { change(steps.filter((item) => item.id !== editing.step.id && item.parent !== editing.step.id)); setEditing(null); };
  const setStart = (next) => {
    if ((next.type === "meeting") !== (type === "meeting")) {
      // Times count from a different moment now, so every step goes back to the start and the owner sets it again.
      setSteps(steps.map((row) => (row.parent ? row : { ...row, anchor: "enrol", offset_minutes: next.type === "meeting" ? 0 : Math.max(0, row.offset_minutes), at: "", condition: "always" })));
      toast.message?.("Check each step’s time: they now count from a different moment.");
    }
    setTrigger(next); setDirty(true);
  };

  const save = async (thenOn) => {
    if (type === "stage" && !trigger.stage) { toast.error("Choose the stage that starts this automation"); return; }
    setBusy("save");
    try { const { data } = await api.put(url, body()); take(data); if (thenOn) setDialog("on"); else toast.success("Saved"); }
    catch (e) { toast.error(problem(e)); } finally { setBusy(""); }
  };
  const turn = async (enabled) => {
    setBusy("toggle");
    try { const { data } = await api.post(`${url}/toggle`, { enabled }); take(data); setDialog(null); toast.success(enabled ? `${data.name} is on` : "Paused. Steps still waiting were cancelled."); }
    catch (e) { toast.error(problem(e)); setDialog(null); } finally { setBusy(""); }
  };
  const test = async () => { setBusy("test"); try { const { data } = await api.post(`${url}/test`); setDialog({ test: data }); } catch (e) { toast.error(problem(e)); } finally { setBusy(""); } };
  const remove = async () => { if (!window.confirm(`Delete “${name}”? Steps still waiting for its leads are cancelled.`)) return;
    try { await api.delete(url); navigate(`${base}/automations`); } catch (e) { toast.error(problem(e)); } };
  const useTip = async () => { setBusy("tip"); try { const { data } = await api.post(`${url}/suggestion`, { key: doc.suggestion.key }); take(data); toast.success("Steps updated"); } catch (e) { toast.error(problem(e)); } finally { setBusy(""); } };
  const send = async (event) => {
    event.preventDefault();
    const message = say.trim(); if (!message || busy === "chat") return;
    setChat((list) => [...list, { from: "me", text: message }]); setSay(""); setBusy("chat");
    try { const { data } = await api.post(`${url}/assist`, { message, steps: body().steps }); change(data.steps); setChat((list) => [...list, { from: "ai", text: data.reply, changes: data.changes }]); }
    catch (e) { setChat((list) => [...list, { from: "ai", text: problem(e) }]); } finally { setBusy(""); }
  };

  const counted = type === "meeting" ? "Times count from the meeting start" : "Times count from when the lead enters";
  const tipCard = doc.suggestion && !hideTip && <section className="am-card" data-tone="warm"><h2 data-eyebrow>AI Manager suggests</h2>
    <p className="am-muted">{doc.suggestion.text} Try <b style={{ color: "var(--sm-warm-ivory)" }}>{doc.suggestion.strong}</b>.</p>
    <div className="am-actions" style={{ marginTop: 12 }}><button type="button" className="am-btn" data-size="sm" onClick={() => setHideTip(true)}>{doc.suggestion.keep}</button>
      <button type="button" className="am-btn" data-size="sm" data-kind="primary" disabled={dirty || busy === "tip"} title={dirty ? "Save your changes first" : undefined} onClick={useTip}>{doc.suggestion.apply}</button></div></section>;
  const previewCard = <section className="am-card"><h2>Preview for one lead</h2>
    {doc.preview.rows.length === 0 ? <p className="am-muted">Add a step to see what a lead gets.</p> : <ul className="am-list">{doc.preview.rows.map((row, index) => <li key={index}><span>{row.when}</span><Chip kind={row.kind}>{row.kind_label}</Chip><span>{row.subject || row.message || row.label}</span></li>)}</ul>}
    <p className="am-small" style={{ marginTop: 10 }}>{doc.preview.meeting ? `For a meeting on ${doc.preview.meeting}. ` : ""}{dirty ? "Save to refresh this preview." : "Calls move into your calling hours."}</p></section>;
  const drop = (target) => { const from = tops.find((item) => item.id === dragged); setDragged(""); if (!from || from.id === target.id) return;
    const list = tops.filter((item) => item.id !== from.id); list.splice(list.indexOf(target) + (tops.indexOf(from) < tops.indexOf(target) ? 1 : 0), 0, from); change([...list, ...steps.filter((item) => item.parent)]); };
  const row = (item) => <tr key={item.id} data-branch={item.parent ? "" : undefined} data-testid={`step-${numberOf(item)}`} data-dragging={dragged === item.id ? "" : undefined}
    draggable={!item.parent} onDragStart={item.parent ? undefined : (event) => { event.dataTransfer.effectAllowed = "move"; setDragged(item.id); }} onDragEnd={() => setDragged("")}
    onDragOver={!item.parent && dragged ? (event) => event.preventDefault() : undefined} onDrop={!item.parent && dragged ? (event) => { event.preventDefault(); drop(item); } : undefined}>
    <td data-col="n">{numberOf(item)}</td>
    <td><span className="am-when">{whenText(item, type)}</span></td>
    <td><Chip kind={item.kind}>{KIND_LABELS[item.kind]}</Chip>{item.kind === "whatsapp" && <span className="am-note">{WHATSAPP_NOTE}</span>}</td>
    <td>{item.parent ? (item.condition === "call_answered" ? "Call answered" : "No answer / busy") : doc.conditions.find((entry) => entry.key === item.condition)?.label || "Always"}
      {item.condition === "nobody_joined" && <span className="am-note">Asks you first: runs only when you say nobody joined</span>}</td>
    <td data-col="msg">{item.subject && <strong><Message text={item.subject} tokens={doc.tokens} /></strong>}<Message text={item.message} tokens={doc.tokens} /></td>
    <td>{item.kind === "call" ? "Your voice agent" : item.label || "—"}</td>
    <td>{needsPro(item) ? (pro ? <span className="am-pill">Growth Pro</span> : <Link className="am-pill" to="/app/plans" title="This step is skipped until you are on Growth Pro">🔒 Growth Pro</Link>) : <span className="am-pill" data-tone="muted">All plans</span>}</td>
    <td data-col="act">{!item.parent && <><button type="button" className="am-icon" aria-label={`Move step ${numberOf(item)} up`} disabled={tops.indexOf(item) === 0} onClick={() => move(item, -1)}>↑</button>{" "}
      <button type="button" className="am-icon" aria-label={`Move step ${numberOf(item)} down`} disabled={tops.indexOf(item) === tops.length - 1} onClick={() => move(item, 1)}>↓</button>{" "}</>}
      <button type="button" className="am-text" aria-label={`Edit step ${numberOf(item)}`} onClick={() => setEditing({ step: item })}>Edit</button></td>
  </tr>;

  return <div className="sm am">
    {crumbs}
    <header className="am-head"><div>
      <h1><input className="am-title" aria-label="Automation name" value={name} maxLength={80} onChange={(event) => { setName(event.target.value); setDirty(true); }} />
        {steps.some(needsPro) && <span className="am-pill">Growth Pro</span>}<Chip>{doc.enabled ? "On" : "Off"}</Chip></h1>
      <div className="am-start">Starts when
        <select className="am-select" aria-label="Starts when" value={type} onChange={(event) => setStart(event.target.value === "stage" ? { type: "stage", stage: trigger.stage || "" } : { type: event.target.value })}>
          {STARTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        {type === "stage" && <select className="am-select" aria-label="Stage" value={trigger.stage || ""} onChange={(event) => { setTrigger({ type: "stage", stage: event.target.value }); setDirty(true); }}>
          <option value="">Choose a stage</option>{doc.stages.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</select>}
        <span>· {counted.toLowerCase()}</span></div></div>
      <div className="am-actions">
        <span className="am-seg" role="group" aria-label="Editing mode"><button type="button" aria-pressed={mode === "chat"} onClick={() => setMode("chat")}>AI chat</button><button type="button" aria-pressed={mode === "grid"} onClick={() => setMode("grid")}>Grid</button></span>
        <button type="button" className="am-btn" disabled={busy === "test" || dirty} title={dirty ? "Save first" : undefined} onClick={test}>{busy === "test" ? "Preparing…" : "Test on my number"}</button>
        {doc.enabled ? <><button type="button" className="am-btn" disabled={busy === "toggle"} onClick={() => turn(false)}>Pause</button>
          <button type="button" className="am-btn" data-kind="primary" disabled={!dirty || busy === "save"} onClick={() => save(false)}>{busy === "save" ? "Saving…" : "Save changes"}</button></>
          : <><button type="button" className="am-btn" disabled={!dirty || busy === "save"} onClick={() => save(false)}>Save draft</button>
            <button type="button" className="am-btn" data-kind="primary" disabled={busy === "save" || steps.length === 0} onClick={() => save(true)}>Save and turn on</button></>}
      </div></header>

    {mode === "grid" ? <>
      <section className="am-card">
        <div className="am-table-wrap"><table className="am-table"><thead><tr><th>#</th><th>When</th><th>Channel</th><th>Send if</th><th>Message</th><th>Template / agent</th><th>Plan</th><th /></tr></thead>
          <tbody>{steps.map(row)}{steps.length === 0 && <tr><td colSpan={8} className="am-muted">No steps yet. Add the first one below.</td></tr>}</tbody></table></div>
        <div className="am-table-foot"><button type="button" className="am-text" onClick={addStep}>+ Add step</button><button type="button" className="am-text" onClick={addBranch}>+ Add branch</button>
          <span>{counted} · drag rows to reorder, or use the arrows</span></div>
      </section>
      <div className="am-three">
        {tipCard}
        {previewCard}
        <section className="am-card"><h2>Stops or restarts when</h2><ul className="am-ticks">{STOPS[type].map(([what, then]) => <li key={what}><b>{what}</b> → {then}</li>)}</ul></section>
      </div>
      <p><button type="button" className="am-text" data-tone="danger" onClick={remove}>Delete this automation</button></p>
    </> : <div className="am-split" data-wide>
      <div className="am-col">
        <div className="am-chat" aria-live="polite">
          <div className="am-msg" data-from="ai"><span className="am-avatar" aria-hidden="true">P</span><div className="am-bubble"><p>This is “{name}” with {tops.length} {tops.length === 1 ? "step" : "steps"}. Tell me what to change and I update the flow on the right.</p>
            <p>Nothing is saved until you press {doc.enabled ? "Save changes" : "Save draft"}.</p></div></div>
          {chat.map((item, index) => <div key={index} style={{ display: "contents" }}>
            <div className="am-msg" data-from={item.from}>{item.from === "ai" && <span className="am-avatar" aria-hidden="true">P</span>}<div className="am-bubble"><p>{item.text}</p></div></div>
            {(item.changes || []).map((line) => <div key={line} className="am-receipt">✓ {line}</div>)}</div>)}
          {busy === "chat" && <div className="am-msg" data-from="ai"><span className="am-avatar" aria-hidden="true">P</span><div className="am-bubble"><p>Working on it…</p></div></div>}
        </div>
        <form className="am-compose" onSubmit={send}><input aria-label="Tell the AI what to change" value={say} onChange={(event) => setSay(event.target.value)} placeholder="Tell the AI what to change… e.g. “skip the 30-minute email”" maxLength={1000} />
          <button className="am-btn" data-kind="primary" disabled={!say.trim() || busy === "chat"}>Send</button></form>
      </div>
      <aside className="am-col">
        <section className="am-card"><h2 style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>The flow so far<Chip>{tops.length} {tops.length === 1 ? "step" : "steps"}</Chip></h2>
          <p className="am-small" style={{ marginBottom: 8 }}>Updates as you chat. Switch to Grid to fine-tune.</p>
          <ul className="am-list">{steps.map((item) => <li key={item.id}><span>{whenText(item, type)}</span><Chip kind={item.kind}>{KIND_LABELS[item.kind]}</Chip><span>{item.label || item.subject || item.message}</span></li>)}</ul></section>
        {tipCard}
        {previewCard}
      </aside>
    </div>}

    {editing && <StepDialog step={editing.step} trigger={type} tokens={doc.tokens} conditions={doc.conditions} calls={doc.plan.calls} onSave={saveStep} onRemove={removeStep} onClose={() => setEditing(null)} />}
    {dialog === "on" && <SwitchOnDialog name={name} busy={busy === "toggle"} onCancel={() => setDialog(null)} onConfirm={() => turn(true)} />}
    {dialog?.test && <Dialog label="Test result" onClose={() => setDialog(null)}>
      <h2>What a lead would get</h2>
      <p>{dialog.test.emails_sent ? `${dialog.test.emails_sent} test ${dialog.test.emails_sent === 1 ? "email was" : "emails were"} sent to ${dialog.test.sent_to}. ` : "No test email was sent. "}{dialog.test.note}</p>
      <ul className="am-list">{dialog.test.rows.map((item, index) => <li key={index}><span>{item.when}</span><Chip kind={item.kind}>{item.kind_label}</Chip><span>{item.subject || item.message || item.label}</span></li>)}</ul>
      <div className="am-dialog-actions"><button type="button" className="am-btn" data-kind="primary" onClick={() => setDialog(null)}>Close</button></div>
    </Dialog>}
  </div>;
}
