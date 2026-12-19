import { useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import Modal from "./Modal";

/* Shared by the AI crew page (canvas, timeline, activity) and a lead's journey: words for times, and the dialog that
   moves, hands over or skips one upcoming step. */

export const failToast = (e) => toast.error(formatError(e.response?.data?.detail || e.message));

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

/** Save a new time (and, for AI plan steps, another agent) for one upcoming step, or skip it. `row.id` is "source:id". */
export async function changeStep(wsId, row, { at, agentId, skip } = {}) {
  const source = row.source;
  const id = row.id.slice(source.length + 1);
  if (source === "action") {
    if (skip) return api.post(`/workspaces/${wsId}/ai-ops/actions/${id}/cancel`);
    return api.patch(`/workspaces/${wsId}/ai-ops/actions/${id}`, { ...(at ? { scheduled_for: at } : {}), ...(agentId && agentId !== row.agent?.id ? { agent_id: agentId } : {}) });
  }
  return api.post(`/workspaces/${wsId}/ai-crew/steps/${source}/${id}`, skip ? { skip: true } : { at });
}

export const DOER_ROLES = ["first_call", "follow_up", "proposal", "custom"];

/** A question the crew asked (how a meeting went, what a visitor wanted): answer it here. */
function AnswerModal({ ws, row, onClose, onSaved }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const id = row.id.slice("question:".length);
  const send = async (dismiss) => {
    if (!dismiss && !text.trim()) { toast.error("Write the answer first"); return; }
    setBusy(true);
    try {
      await api.post(`/workspaces/${ws.id}/ai-crew/questions/${id}/${dismiss ? "dismiss" : "answer"}`, dismiss ? {} : { answer: text.trim() });
      toast.success(dismiss ? "Removed" : row.lead_id ? "Saved on the lead. The sales strategist plans the next step with it." : "Your crew will use this from now on");
      onSaved(); onClose();
    } catch (e) { failToast(e); } finally { setBusy(false); }
  };
  return <Modal title={row.title} subtitle={row.lead_name ? `${row.lead_name}${row.agent?.name ? ` · asked by ${row.agent.name}` : ""}` : row.agent?.name} onClose={onClose} locked={busy}
    footer={<><button type="button" className="cw-text" onClick={() => send(true)} disabled={busy}>Not needed</button><span className="cf-grow" />
      <button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className="cw-btn" data-kind="primary" onClick={() => send(false)} disabled={busy || !text.trim()}>{busy ? "Saving…" : "Answer"}</button></>}>
    <div className="cf-form">
      <p className="ct-q-text">{row.detail}</p>
      <label className="sm-field">Your answer<textarea className="cw-input" rows={4} maxLength={1500} value={text} onChange={(event) => setText(event.target.value)}
        placeholder={row.title === "Meeting outcome" ? "What they want, what was agreed, what should happen next…" : "Your answer…"} /></label>
    </div>
  </Modal>;
}

export function FeedChangeModal(props) {
  if (props.row.source === "question") return <AnswerModal {...props} />;
  return <StepChangeModal {...props} />;
}

function StepChangeModal({ ws, row, flow, onClose, onSaved }) {
  const local = (value) => { const at = value ? new Date(value) : new Date(); const pad = (n) => String(n).padStart(2, "0"); return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`; };
  const [when, setWhen] = useState(local(row.at));
  const [agentId, setAgentId] = useState(row.agent?.id || "");
  const [busy, setBusy] = useState(false);
  const doers = ((flow && flow.agents) || []).filter((agent) => agent.enabled && DOER_ROLES.includes(agent.role));
  const run = async (skip) => {
    setBusy(true);
    try {
      await changeStep(ws.id, row, skip ? { skip: true } : { at: new Date(when).toISOString(), agentId });
      toast.success(skip ? "Skipped" : "Saved"); onSaved(); onClose();
    } catch (e) { failToast(e); } finally { setBusy(false); }
  };
  return <Modal title={`${row.title} · ${row.lead_name}`} subtitle={row.detail} onClose={onClose} locked={busy}
    footer={<><button type="button" className="cw-btn" data-kind="danger" onClick={() => run(true)} disabled={busy}>Skip it</button><span className="cf-grow" />
      <button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="button" className="cw-btn" data-kind="primary" onClick={() => run(false)} disabled={busy || !when}>{busy ? "Saving…" : "Save"}</button></>}>
    <div className="cf-form">
      <label className="sm-field">When<input className="cw-input" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} /></label>
      {row.source === "action" && doers.length > 0 && <label className="sm-field">Who does it<select className="cw-input" value={agentId} onChange={(event) => setAgentId(event.target.value)}>{doers.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>}
      {row.source !== "action" && row.agent?.name && <p className="cf-note">{row.agent.name} does this step.</p>}
    </div>
  </Modal>;
}
