import { useState } from "react";
import { toast } from "sonner";
import { Sparkles } from "lucide-react";
import api from "../../lib/api";
import Modal from "../../components/Modal";
import { failToast } from "../../components/StepChange";

/* Planning a lane of the flow by chat, and the two "how it works" boxes under the canvas: how leads move between
   stages and how follow-ups are planned. The AI only proposes steps (POST /automations/{id}/assist saves nothing);
   the owner saves them, and every saved step is a box on the canvas that opens to change it. */

const KIND = { call: "AI call", email: "Email", whatsapp: "WhatsApp (you send it)", notify: "Note for you" };
const IDEAS = {
  no: ["Call again the next day, then email twice in the week", "Only emails for 2 weeks, no calls", "Gentle: one call and one email per week for a month"],
  yes: ["Send the proposal by email the same day, then call after 2 days", "Remind them every 3 days until they decide"],
  meeting: ["Email 24 h and 1 h before, call if nobody joins", "Only one reminder 2 hours before"],
  customer: ["Welcome email right away, check-in call after 2 weeks", "Ask for a review after 30 days"],
  new: ["Email right away with my booking link"],
  edit: ["Add an email after the last step", "Make it shorter: at most 4 touches", "Use SalesMars mail for every email"],
};
const TEMPLATE = { no: "new_lead", yes: "proposal", meeting: "meeting", customer: "won", new: "new_lead" };

function when(step) {
  if (step.when) return step.when;
  const minutes = Number(step.offset_minutes) || 0;
  if (!minutes) return "Right away";
  if (minutes < 0) return `${Math.round(-minutes / 60)} h before`;
  if (minutes < 60) return `After ${minutes} min`;
  return minutes < 1440 ? `After ${Math.round(minutes / 60)} h` : `Day ${Math.round(minutes / 1440)}${step.at ? ` at ${step.at}` : ""}`;
}

/** Chat with the AI to plan an automation. With no automation yet, the branch's ready-made one is added first (switched off). */
export function PlanWithAi({ ws, automation, branch, onClose, onSaved, onManual }) {
  const [target, setTarget] = useState(automation || null);
  const [created, setCreated] = useState("");
  const [say, setSay] = useState("");
  const [talk, setTalk] = useState([]);
  const [steps, setSteps] = useState(null);
  const [busy, setBusy] = useState("");
  const ideas = IDEAS[automation ? "edit" : branch] || IDEAS.edit;
  const ask = async (text) => {
    const message = String(text || say).trim();
    if (!message) return;
    setBusy("ask"); setSay("");
    setTalk((list) => [...list, { me: message }]);
    try {
      let doc = target;
      if (!doc) {
        const { data } = await api.post(`/workspaces/${ws.id}/automations`, { template: TEMPLATE[branch] || "new_lead" });
        doc = data; setTarget(data); setCreated(data.id);
      }
      const { data } = await api.post(`/workspaces/${ws.id}/automations/${doc.id}/assist`, { message, steps: steps || doc.steps || [] });
      setSteps(data.steps || []);
      setTalk((list) => [...list, { ai: data.reply, changes: data.changes || [] }]);
    } catch (e) { failToast(e); setTalk((list) => list.slice(0, -1)); setSay(message); } finally { setBusy(""); }
  };
  const save = async () => {
    setBusy("save");
    try {
      await api.put(`/workspaces/${ws.id}/automations/${target.id}`, { steps: steps.map(({ id, ...rest }) => (id ? { id, ...rest } : rest)) });
      toast.success(target.enabled ? "Saved. The next leads get these steps." : "Saved. It stays off until you switch it on.");
      onSaved(); onClose(true);
    } catch (e) { failToast(e); } finally { setBusy(""); }
  };
  const close = async () => {
    // A ready-made automation added only for this chat is removed again when nothing was saved.
    if (created) { try { await api.delete(`/workspaces/${ws.id}/automations/${created}`); } catch { /* it stays off; the owner can delete it */ } }
    onClose(false);
  };
  return <Modal size="lg" title={automation ? `Plan “${automation.name}” with AI` : "Plan this path with AI"} subtitle="Say what should happen in your words. You see the steps before anything is saved." onClose={close} locked={!!busy}
    footer={<>{onManual && <button type="button" className="cw-text" onClick={() => { onClose(false); onManual(); }} disabled={!!busy}>Add one step myself</button>}<span className="cf-grow" />
      <button type="button" className="cw-btn" onClick={close} disabled={!!busy}>Cancel</button>
      <button type="button" className="cw-btn" data-kind="primary" onClick={save} disabled={!steps || !!busy}>{busy === "save" ? "Saving…" : "Save these steps"}</button></>}>
    <div className="fp-chat">
      {!talk.length && <div className="fp-ideas"><p className="cf-note">For example:</p>{ideas.map((text) => <button key={text} type="button" className="cf-pick" onClick={() => ask(text)} disabled={!!busy}><Sparkles size={14} aria-hidden="true" /> {text}</button>)}</div>}
      {talk.map((row, index) => row.me ? <p key={index} className="fp-me">{row.me}</p>
        : <div key={index} className="fp-ai"><p>{row.ai}</p>{row.changes.length > 0 && <ul>{row.changes.map((line, i) => <li key={i}>{line}</li>)}</ul>}</div>)}
      {busy === "ask" && <p className="fp-ai" aria-live="polite">Planning…</p>}
      {steps && <section className="fp-steps" aria-label="The planned steps"><h3>{steps.filter((step) => !step.parent).length} steps</h3>
        <ol>{steps.map((step, index) => <li key={step.id || index} data-branch={step.parent ? true : undefined}>
          <span className="fp-when">{step.parent ? (step.condition === "call_answered" ? "If they answer" : "If no answer") : when(step)}</span>
          <b>{step.label || KIND[step.kind] || step.kind}</b><small>{KIND[step.kind] || step.kind}{step.kind === "email" ? ` · ${step.sender === "platform" ? "SalesMars mail" : "your mailbox"}` : ""}{step.subject ? ` · ${step.subject}` : ""}</small>
          {step.message && <p>{step.message}</p>}</li>)}</ol></section>}
      <form className="fp-say" onSubmit={(event) => { event.preventDefault(); ask(); }}>
        <input className="cw-input" aria-label="Tell the AI what to plan" value={say} onChange={(event) => setSay(event.target.value)} maxLength={1000} placeholder={steps ? "Change anything… e.g. “make day 3 a call”" : "What should happen?"} disabled={!!busy} />
        <button type="submit" className="cw-btn" data-kind="primary" disabled={!!busy || !say.trim()}>Send</button>
      </form>
    </div>
  </Modal>;
}

const BY = { start: ["Start", "muted"], ai: ["Your crew", "ok"], you: ["Only you", "warn"] };

/** Every pipeline stage, how many leads sit there and what moves a lead into it. */
export function StageRules({ flow }) {
  const stageFlow = flow?.stage_flow;
  if (!stageFlow?.rows?.length) return null;
  return <section className="fp-card" aria-labelledby="fp-stages-h">
    <h3 id="fp-stages-h">How leads move between stages</h3>
    <p className="cf-note">{stageFlow.note}</p>
    <ol className="fp-stages">{stageFlow.rows.map((row) => { const [by, tone] = BY[row.by] || BY.you;
      return <li key={row.key} data-key={row.key}><div><b>{row.label}</b><span className="fp-count" title="Leads here now">{row.count}</span><span className="ca-tag" data-tone={tone}>{by}</span></div>
        {row.reached !== undefined && row.key !== "lost" && <p className="fp-badges"><span>{row.reached} reached</span>{row.dropped ? <span data-tone="bad">{row.dropped} later lost</span> : null}</p>}
        <p>{row.rule}</p></li>; })}</ol>
  </section>;
}

/** How follow-ups are planned: the calling retries, the follow-up automations and the daily plan on top. */
export function FollowUpPlan({ flow, strategist, onPlan, onStrategist }) {
  if (!flow) return null;
  const calling = flow.calling || {};
  const hours = (calling.retry_hours || []).map((h) => (h < 24 ? `${h} h` : `${Math.round(h / 24)} day${h >= 48 ? "s" : ""}`));
  const lanes = (flow.automations || []).filter((row) => row.branch === "no" || row.branch === "new");
  return <section className="fp-card" aria-labelledby="fp-follow-h">
    <h3 id="fp-follow-h">How follow-ups are planned</h3>
    <ol className="fp-layers">
      <li><b>1 · Calling again</b><p>{calling.mode === "manual" ? "Calls only go out when you press Call." : `No answer: the calling agent tries again after ${hours.slice(0, 4).join(", ")}${hours.length > 4 ? "…" : ""}, up to ${calling.max_attempts || 5} tries, inside ${calling.window?.start || "9:30"}–${calling.window?.end || "19:00"}.`} A call back the lead asks for is always kept.</p></li>
      <li><b>2 · Follow-up automations</b>{lanes.length ? <ul>{lanes.map((row) => <li key={row.id}>{row.name} · {row.enabled ? "on" : "off"} · {(row.steps || []).filter((step) => !step.parent).length} steps{row.agent?.agent_name ? ` · ${row.agent.agent_name}` : ""}</li>)}</ul>
        : <p>None yet. <button type="button" className="cw-add" onClick={() => onPlan("no")}>Plan one with AI</button></p>}</li>
      <li><b>3 · The daily plan</b><p>Every morning {strategist?.name || "the sales strategist"} reads every lead, the answers you gave and how earlier steps went, and adds the calls and emails that matter today. It never contacts Lost leads, junk or anyone who asked not to be called.</p>
        {onStrategist && <button type="button" className="cw-btn" data-size="sm" onClick={onStrategist}><Sparkles size={14} aria-hidden="true" /> Ask {strategist?.name || "the strategist"} to improve the flow</button>}</li>
    </ol>
  </section>;
}

/** One line above the canvas: every stage with how many leads are there now, how many ever reached it and how many of
    those were lost later. */
export function StageStrip({ flow }) {
  const rows = flow?.stage_flow?.rows || [];
  if (!rows.length) return null;
  return <ol className="fp-strip" aria-label="Leads by stage">{rows.map((row) => <li key={row.key} data-key={row.key}>
    <span className="fp-strip-label">{row.label}</span>
    <b title="Here now">{row.count}</b>
    {row.key !== "lost" && row.reached !== undefined && <small>{row.reached} reached{row.dropped ? <em> · {row.dropped} lost</em> : null}</small>}
  </li>)}</ol>;
}
