import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardList, Clock, Lightbulb, ListTodo, Loader2, Mail, Phone, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import "../styles/salesmars.css";
import "./LeadPlan.css";

export const CHANNEL = { call: { label: "AI call", Icon: Phone }, email: { label: "Email", Icon: Mail }, task: { label: "For you", Icon: ListTodo } };
const PLAN_STATE = {
  pending: ["Waiting for your approval", "wait"], approved: ["Approved · running", "ok"], completed: ["Completed", "ok"],
  rejected: ["Rejected", "bad"], superseded: ["Replaced by a newer plan", "info"],
};
const STEP_STATE = {
  planned: "Planned", queued: "Queued", scheduled: "Scheduled", awaiting_approval: "Waiting for approval", suggested: "For you", running: "Running", in_progress: "In progress",
  done: "Done", skipped: "Skipped", failed: "Failed", cancelled: "Cancelled", removed: "Removed", superseded: "Replaced",
};

export const whenText = (step) => {
  if (step.scheduled_for) return new Date(step.scheduled_for).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const hours = Number(step.after_hours || 0);
  if (!hours) return "Straight away";
  return hours < 24 ? `In about ${Math.round(hours)} h` : `In about ${Math.round(hours / 24)} day${Math.round(hours / 24) === 1 ? "" : "s"}`;
};

// Why a step did not run, or was moved: the code comes from the server, the sentence next to it is the server's own `result`.
const NOT_RUN = { skipped: "Not done", cancelled: "Not done", failed: "Could not be done" };

/** The reason line under a step: left to the owner, moved to a later time, or not carried out. Nothing is shown when the step simply ran. */
export function StepReason({ step }) {
  if (NOT_RUN[step.status] && step.result) {
    return <span className="ljp-reason" data-tone="bad" data-testid="lead-plan-step-reason"><AlertTriangle size={13} aria-hidden="true" /><span><b>{NOT_RUN[step.status]}:</b> {step.result}</span></span>;
  }
  if (step.status === "scheduled" && step.defer_reason && step.result) {
    return <span className="ljp-reason" data-tone="wait" data-testid="lead-plan-step-reason"><Clock size={13} aria-hidden="true" /><span><b>Moved:</b> {step.result}</span></span>;
  }
  if (step.changed_text) return <span className="ljp-reason" data-tone="wait" data-testid="lead-plan-step-reason"><ListTodo size={13} aria-hidden="true" /><span>{step.changed_text}</span></span>;
  return step.result ? <span className="ljp-result">{step.result}</span> : null;
}

export function PlanSteps({ steps, skip, onToggle, selectable }) {
  return <ol className="ljp-steps">{steps.map((step, index) => {
    const { label, Icon } = CHANNEL[step.channel] || CHANNEL.task;
    const off = skip?.has(step.id) || step.status === "removed";
    return <li key={step.id} className="ljp-step" data-off={off ? "" : undefined}>
      {selectable && <input type="checkbox" checked={!off} onChange={() => onToggle(step.id)} aria-label={`Keep step ${index + 1}`} />}
      <div className="ljp-step-body">
        <div className="ljp-step-top"><Icon size={15} aria-hidden="true" /><span className="ljp-strong">{step.agent_name || "You"}</span><span>· {label}</span><span>· {whenText(step)}</span>
          {!selectable && step.status && step.status !== "planned" && <span className="ljp-tag" data-tone={step.status === "done" ? "ok" : step.status === "failed" ? "bad" : undefined}>{STEP_STATE[step.status] || step.status}</span>}</div>
        <span className="ljp-strong">{step.purpose}</span>
        {step.channel === "call" && step.talking_points?.length > 0 && <ul>{step.talking_points.map((point) => <li key={point}>{point}</li>)}</ul>}
        {step.channel === "email" && step.subject && <span className="ljp-result">Subject: {step.subject}</span>}
        <StepReason step={step} />
      </div>
    </li>;
  })}</ol>;
}

/** The AI's plan for one lead: what it learned on the last call, what each agent will do next, and the owner's approval. */
export default function LeadPlanCard({ wsId, leadId, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [skip, setSkip] = useState(() => new Set());
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState(null);
  const base = `/workspaces/${wsId}/lead-plans`;

  const load = useCallback(() => api.get(`${base}/lead/${leadId}`).then(({ data: body }) => { setData(body); setError(""); })
    .catch((err) => setError(formatError(err.response?.data?.detail) || "The plan could not be loaded.")), [base, leadId]);
  useEffect(() => { setData(null); setSkip(new Set()); setEditing(null); load(); }, [load]);
  useEffect(() => {  // a plan is being written right after a call: look again shortly
    if (!data?.writing) return undefined;
    const timer = setTimeout(load, 20000);
    return () => clearTimeout(timer);
  }, [data, load]);

  const run = async (name, request, done) => {
    setBusy(name);
    try { await request(); if (done) toast.success(done); setSkip(new Set()); setEditing(null); await load(); onChanged?.(); }
    catch (err) { toast.error(formatError(err.response?.data?.detail) || "That did not work. Please try again."); }
    finally { setBusy(""); }
  };
  const toggle = (id) => setSkip((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  if (error) return <section className="sm ljp" data-testid="lead-plan-card"><p role="alert">{error}</p></section>;
  if (!data) return <section className="sm ljp" data-testid="lead-plan-card" aria-busy="true"><p><Loader2 size={15} className="sm-spin" /> Loading the plan…</p></section>;

  const { plan, insights = [], mode } = data;
  const [stateLabel, tone] = PLAN_STATE[plan?.status] || [];
  const pending = plan?.status === "pending";
  const kept = pending ? plan.steps.filter((step) => !skip.has(step.id)).length : 0;
  const latest = insights[0];
  // Everything the AI wrote can be changed or deleted before approval: steps, their timing, the email, the notes it took.
  const startEdit = () => setEditing({ goal: plan.goal || "", learned: [...(plan.learned || [])], removed: [],
    steps: plan.steps.map((step) => ({ id: step.id, channel: step.channel, purpose: step.purpose || "", talking: (step.talking_points || []).join("\n"),
      wait: String(Math.round(Number(step.after_hours || 0) * 10) / 10), subject: step.subject || "", body: step.body || "" })) });
  const editStep = (id, key, value) => setEditing({ ...editing, steps: editing.steps.map((item) => (item.id === id ? { ...item, [key]: value } : item)) });
  const dropStep = (id) => setEditing({ ...editing, steps: editing.steps.filter((item) => item.id !== id), removed: [...editing.removed, id] });
  const saveEdit = () => run("save", () => api.patch(`${base}/${plan.id}`, {
    goal: editing.goal, remove: editing.removed, learned: editing.learned.map((item) => item.trim()).filter(Boolean),
    steps: editing.steps.map((step) => ({ id: step.id, purpose: step.purpose.trim() || undefined,
      after_hours: Number.isFinite(Number(step.wait)) && step.wait !== "" ? Math.min(168, Math.max(0, Number(step.wait))) : undefined,
      ...(step.channel === "call" ? { talking_points: step.talking.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 5) } : {}),
      ...(step.channel === "email" ? { subject: step.subject.trim() || undefined, body: step.body.trim() || undefined } : {}) })) }), "Plan updated");

  return (
    <section className="sm ljp" data-testid="lead-plan-card">
      <div className="ljp-head">
        <h3><ClipboardList size={17} aria-hidden="true" />AI plan for this lead</h3>
        {plan ? <span className="ljp-tag" data-tone={tone}>{stateLabel}</span> : data.writing ? <span className="ljp-tag" data-tone="info"><Loader2 size={12} className="sm-spin" />Writing the plan…</span> : null}
      </div>

      {plan?.template && <p className="ljp-reason" data-tone="wait" data-testid="lead-plan-template"><AlertTriangle size={13} aria-hidden="true" />
        <span><b>Template plan, AI was unavailable.</b> These are standard steps for this stage, not written for this lead.{pending ? " The AI rewrites it as soon as the model answers again; you can also write a new plan now." : ""}</span></p>}
      {plan?.situation === "no_answer" && <p className="ljp-reason" data-tone="wait" data-testid="lead-plan-no-answer"><Phone size={13} aria-hidden="true" />
        <span>{plan.call_attempts ? `Not reached after ${plan.call_attempts} call${plan.call_attempts === 1 ? "" : "s"}.` : "Not reached."} No conversation has happened yet; this plan is another way to reach them.</span></p>}

      {latest && <div className="ljp-insight"><small><Lightbulb size={11} aria-hidden="true" /> {latest.source === "rules" ? "Note from the last call (template, AI was unavailable)" : "Insight from the last call"}</small><span className="ljp-strong">{latest.text}</span>
        {(latest.signals?.length > 0 || latest.risks?.length > 0) && <div className="ljp-chips">
          {(latest.signals || []).map((item) => <span key={`s-${item}`} className="ljp-tag" data-tone="ok">{item}</span>)}
          {(latest.risks || []).map((item) => <span key={`r-${item}`} className="ljp-tag" data-tone="wait">{item}</span>)}</div>}</div>}

      {!plan && <p>{mode === "off" ? "Lead plans are switched off. Turn them on in AI crew › Autonomy."
        : data.writing ? "The call just finished. The strategist is writing the next steps; this takes about a minute."
          : "After each call that connects, and when a lead cannot be reached, the strategist writes the next steps for this lead here. You can also ask for a plan now."}</p>}

      {plan && !editing && <>
        {plan.goal && <p><span className="ljp-label">Goal</span><b>{plan.goal}</b></p>}
        {plan.learned?.length > 0 && <div><span className="ljp-label">What we know{pending ? " · AI notes, added to the lead only when you approve" : ""}</span><ul style={{ margin: 0, paddingLeft: 18, color: "var(--sm-text-secondary)" }}>{plan.learned.map((item) => <li key={item}>{item}</li>)}</ul></div>}
        <div><span className="ljp-label">Next steps{pending ? " · untick anything to leave out" : ""}</span>
          <PlanSteps steps={plan.steps} skip={skip} onToggle={toggle} selectable={pending} /></div>
        {pending && <p>Nothing here happens, and nothing is written on the lead, until you approve. Use Change to edit or delete any step or note. Each call uses these points, so it is not a repeat of the first call.</p>}
        {plan.approval?.by && !pending && <p className="ljp-result">{plan.status === "rejected" ? "Rejected" : "Approved"} by {plan.approval.by}{plan.approval.via ? ` (${plan.approval.via})` : ""}{plan.approval.reason ? ` · ${plan.approval.reason}` : ""}</p>}
      </>}

      {plan && editing && <div className="ljp-edit">
        <label><span className="ljp-label">Goal</span><input value={editing.goal} maxLength={200} onChange={(event) => setEditing({ ...editing, goal: event.target.value })} /></label>
        <div className="ljp-edit"><span className="ljp-label">What we know (AI notes)</span>
          {editing.learned.length === 0 && <span className="ljp-result">No notes. Nothing extra goes on the lead.</span>}
          {editing.learned.map((item, index) => <div key={index} className="ljp-edit-row">
            <input value={item} maxLength={180} aria-label={`Note ${index + 1}`} onChange={(event) => setEditing({ ...editing, learned: editing.learned.map((text, at) => (at === index ? event.target.value : text)) })} />
            <button type="button" className="ljp-icon" aria-label={`Delete note ${index + 1}`} title="Delete this note" onClick={() => setEditing({ ...editing, learned: editing.learned.filter((_, at) => at !== index) })}><Trash2 size={14} /></button>
          </div>)}
        </div>
        {editing.steps.map((step, index) => <div key={step.id} className="ljp-edit ljp-edit-step" data-testid="lead-plan-edit-step">
          <div className="ljp-edit-row"><span className="ljp-label">Step {index + 1} · {(CHANNEL[step.channel] || CHANNEL.task).label}</span>
            <button type="button" className="ljp-icon" aria-label={`Delete step ${index + 1}`} title={editing.steps.length === 1 ? "Keep at least one step, or reject the plan" : "Delete this step"}
              disabled={editing.steps.length === 1} onClick={() => dropStep(step.id)}><Trash2 size={14} /></button></div>
          <input value={step.purpose} maxLength={300} aria-label={`Step ${index + 1}`} onChange={(event) => editStep(step.id, "purpose", event.target.value)} />
          <label className="ljp-edit-row"><span>Wait</span><input type="number" min="0" max="168" step="1" value={step.wait} style={{ width: 90 }} onChange={(event) => editStep(step.id, "wait", event.target.value)} /><span>hours after approval (0 = straight away)</span></label>
          {step.channel === "call" && <label><span className="ljp-label">What to cover on this call (one per line)</span>
            <textarea value={step.talking} onChange={(event) => editStep(step.id, "talking", event.target.value)} /></label>}
          {step.channel === "email" && <><label><span className="ljp-label">Subject</span><input value={step.subject} maxLength={150} onChange={(event) => editStep(step.id, "subject", event.target.value)} /></label>
            <label><span className="ljp-label">Email</span><textarea value={step.body} maxLength={3000} onChange={(event) => editStep(step.id, "body", event.target.value)} /></label></>}
        </div>)}
      </div>}

      <div className="ljp-actions">
        {pending && !editing && <>
          <button type="button" className="ljp-btn" data-kind="primary" data-testid="lead-plan-approve" disabled={!!busy || kept === 0}
            onClick={() => run("approve", () => api.post(`${base}/${plan.id}/approve`, { skip: [...skip] }), "Plan approved. The agents will carry it out.")}>
            {busy === "approve" ? <Loader2 size={15} className="sm-spin" /> : <CheckCircle2 size={15} />}Approve {kept} step{kept === 1 ? "" : "s"}</button>
          <button type="button" className="ljp-btn" disabled={!!busy} onClick={startEdit}>Change</button>
          <button type="button" className="ljp-btn" data-testid="lead-plan-reject" disabled={!!busy} onClick={() => run("reject", () => api.post(`${base}/${plan.id}/reject`, {}), "Plan rejected. Nothing will run.")}>Reject</button>
        </>}
        {editing && <>
          <button type="button" className="ljp-btn" data-kind="primary" disabled={!!busy} onClick={saveEdit}>{busy === "save" && <Loader2 size={15} className="sm-spin" />}Save changes</button>
          <button type="button" className="ljp-btn" disabled={!!busy} onClick={() => setEditing(null)}>Cancel</button>
        </>}
        {!pending && !editing && mode !== "off" && <button type="button" className="ljp-btn" data-testid="lead-plan-write" disabled={!!busy}
          onClick={() => run("write", () => api.post(`${base}/lead/${leadId}/write`), "New plan written. Review and approve it.")}>
          {busy === "write" ? <Loader2 size={15} className="sm-spin" /> : <RefreshCw size={15} />}{plan ? "Write a new plan" : "Write a plan now"}</button>}
      </div>

      {data.last_call_brief?.text && <details><summary>What the AI was told on its last call{data.last_call_brief.agent_name ? ` (${data.last_call_brief.agent_name})` : ""}</summary>
        <div className="ljp-brief" style={{ marginTop: 8 }}>{data.last_call_brief.text}</div></details>}
      {insights.length > 1 && <details><summary>Earlier insights ({insights.length - 1})</summary>
        <div className="ljp-history" style={{ marginTop: 8 }}><ul>{insights.slice(1).map((item) => <li key={item.at} className="ljp-result">
          {new Date(item.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · {item.text}</li>)}</ul></div></details>}
    </section>
  );
}
