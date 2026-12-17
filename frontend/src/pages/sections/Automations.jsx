import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import "../../styles/salesmars.css";
import "./Automations.css";
import { Rows } from "../../components/Skeleton";

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const KIND_LABELS = { email: "Email", whatsapp: "WhatsApp", call: "AI call", notify: "Notify you" };
export const WHATSAPP_NOTE = "You send it: opens WhatsApp";
export const problem = (e) => formatError(e.response?.data?.detail || e.message);

/** "19:00" → "7 pm". */
export const clock = (text) => { const [hour, minute] = String(text || "0:0").split(":").map(Number); return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""} ${hour < 12 ? "am" : "pm"}`; };
export const hoursText = (rules) => `${clock(rules.calling_hours.start)} – ${clock(rules.calling_hours.end)}`;
export const daysOffText = (rules) => (rules.days_off.length ? rules.days_off.map((day) => DAYS[day]).join(", ") : "None");

export function Chip({ kind, children }) { return <span className="am-chip" data-kind={kind}>{children}</span>; }

export function Dialog({ label, children, onClose, onSubmit }) {
  useEffect(() => { const key = (event) => { if (event.key === "Escape") onClose(); }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key); }, [onClose]);
  const Box = onSubmit ? "form" : "div";
  return <div className="sm am-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <Box className="am-dialog" role="dialog" aria-modal="true" aria-label={label} onSubmit={onSubmit ? (event) => { event.preventDefault(); onSubmit(); } : undefined}>{children}</Box>
  </div>;
}

/** Switching on is the moment real calls and emails start, so the owner confirms it in plain words. */
export function SwitchOnDialog({ name, busy, onCancel, onConfirm }) {
  return <Dialog label={`Switch on ${name}`} onClose={onCancel}>
    <h2>Switch on “{name}”?</h2>
    <p>From now on, every lead that matches this automation gets its AI calls and emails for real. Leads already in your list before now are not contacted.</p>
    <p>WhatsApp steps are not sent by the app: each one comes to you with the message ready, and you send it.</p>
    <div className="am-dialog-actions"><button type="button" className="am-btn" onClick={onCancel}>Not now</button>
      <button type="button" className="am-btn" data-kind="primary" disabled={busy} onClick={onConfirm}>{busy ? "Switching on…" : "Switch on"}</button></div>
  </Dialog>;
}

export function RulesDialog({ wsId, rules, onClose, onSaved }) {
  const [form, setForm] = useState({ ...rules, calling_hours: { ...rules.calling_hours } });
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`/workspaces/${wsId}/automations/rules`, { calling_hours: form.calling_hours, days_off: form.days_off, max_calls_per_lead_per_day: Number(form.max_calls_per_lead_per_day),
        stop_on_reply: form.stop_on_reply, handover: form.handover, send_notes: form.send_notes });
      toast.success("Rules saved"); onSaved(data);
    } catch (e) { toast.error(problem(e)); } finally { setBusy(false); }
  };
  return <Dialog label="Rules for every automation" onClose={onClose} onSubmit={save}>
    <h2>Rules for every automation</h2>
    <div className="am-label">Calling hours ({rules.timezone})
      <div className="am-row"><input className="am-input" type="time" aria-label="Calls start" value={form.calling_hours.start} onChange={(event) => set("calling_hours", { ...form.calling_hours, start: event.target.value })} required />
        <span>to</span><input className="am-input" type="time" aria-label="Calls end" value={form.calling_hours.end} onChange={(event) => set("calling_hours", { ...form.calling_hours, end: event.target.value })} required /></div></div>
    <div className="am-label">Days with no calls
      <div className="am-days" role="group" aria-label="Days with no calls">{DAYS.map((day, index) => <button key={day} type="button" aria-pressed={form.days_off.includes(index)}
        onClick={() => set("days_off", form.days_off.includes(index) ? form.days_off.filter((item) => item !== index) : [...form.days_off, index].sort())}>{day.slice(0, 3)}</button>)}</div></div>
    <label className="am-label">Calls to one lead in a day, at most
      <select className="am-select" value={form.max_calls_per_lead_per_day} onChange={(event) => set("max_calls_per_lead_per_day", Number(event.target.value))}>{[1, 2, 3, 4, 5].map((count) => <option key={count} value={count}>{count}</option>)}</select></label>
    <label className="am-check"><input type="checkbox" checked={form.stop_on_reply} onChange={(event) => set("stop_on_reply", event.target.checked)} />Stop the flow when a lead answers a call or calls back</label>
    <label className="am-label">What the AI may share with leads
      <textarea className="am-input" rows={2} maxLength={500} value={form.send_notes} onChange={(event) => set("send_notes", event.target.value)} placeholder="e.g. the brochure and the booking link" /></label>
    <label className="am-label">When you take over
      <textarea className="am-input" rows={2} maxLength={500} value={form.handover} onChange={(event) => set("handover", event.target.value)} placeholder="e.g. when they ask for a discount" /></label>
    <p className="am-small">Do-not-call and no-contact choices on a lead are always respected. The AI voice agent is told both notes on every automation call.</p>
    <div className="am-dialog-actions"><button type="button" className="am-btn" onClick={onClose}>Cancel</button><button className="am-btn" data-kind="primary" disabled={busy}>{busy ? "Saving…" : "Save rules"}</button></div>
  </Dialog>;
}

function NewDialog({ templates, busy, onPick, onClose }) {
  return <Dialog label="New automation" onClose={onClose}>
    <h2>New automation</h2>
    <p>Pick a starting point. It is saved switched off, so nothing is sent until you switch it on.</p>
    <ul className="am-pick">{templates.map((item) => <li key={item.key}><button type="button" disabled={busy} onClick={() => onPick(item.key)}>{item.name}<span>{item.trigger_text} · {item.summary}</span></button></li>)}
      <li><button type="button" disabled={busy} onClick={() => onPick("blank")}>Start from nothing<span>Choose when it starts and add your own steps</span></button></li></ul>
    <div className="am-dialog-actions"><button type="button" className="am-btn" onClick={onClose}>Cancel</button></div>
  </Dialog>;
}

/** AI crew › Automations: every follow-up flow, the rules they all follow and what each plan includes. */
export default function Automations() {
  const { ws } = useOutletContext();
  const navigate = useNavigate();
  const base = `/app/w/${ws.id}/agents`;
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState(null);   // "new" | "rules" | {on: automation}
  const [busy, setBusy] = useState("");
  const [why, setWhy] = useState(false);
  const [hideTip, setHideTip] = useState(false);

  const load = useCallback(() => api.get(`/workspaces/${ws.id}/automations`).then(({ data: page }) => { setData(page); setError(""); }).catch((e) => setError(problem(e))), [ws.id]);
  useEffect(() => { load(); }, [load]);

  const toggle = async (item, enabled) => {
    setBusy(item.id);
    try { await api.post(`/workspaces/${ws.id}/automations/${item.id}/toggle`, { enabled }); toast.success(enabled ? `${item.name} is on` : `${item.name} is paused. Steps still waiting were cancelled.`); setDialog(null); await load(); }
    catch (e) { toast.error(problem(e)); setDialog(null); } finally { setBusy(""); }
  };
  const create = async (template) => {
    setBusy("new");
    try { const { data: made } = await api.post(`/workspaces/${ws.id}/automations`, { template }); navigate(`${base}/automations/${made.id}`); }
    catch (e) { toast.error(problem(e)); } finally { setBusy(""); }
  };
  const joined = async (run, value) => {
    try { await api.post(`/workspaces/${ws.id}/automations/outbox/${run.id}/joined`, { joined: value }); toast.success(value ? "Good. The no-show step was skipped." : "The no-show step runs now."); await load(); } catch (e) { toast.error(problem(e)); }
  };
  const applyTip = async () => {
    const tip = data.suggestion; setBusy("tip");
    try { await api.post(`/workspaces/${ws.id}/automations/${tip.automation_id}/suggestion`, { key: tip.key, step_id: tip.step_id }); toast.success("Timing updated"); await load(); }
    catch (e) { toast.error(problem(e)); } finally { setBusy(""); }
  };
  const sent = async (run) => {
    try { await api.post(`/workspaces/${ws.id}/automations/outbox/${run.id}/sent`); await load(); } catch (e) { toast.error(problem(e)); }
  };

  const crumb = <p className="am-crumb"><Link to={base}>AI crew</Link> › Automations</p>;
  const head = <header className="am-head"><div><h1>Automations</h1><p>When the AI calls, messages and reminds, by stage. Ping runs them.</p></div>
    <div className="am-actions"><button type="button" className="am-btn" disabled={!data} onClick={() => setDialog("new")}>+ New automation</button>
      <Link className="am-btn" data-kind="primary" to={`${base}/automations/setup`}>Set up with AI Manager</Link></div></header>;
  if (!data) return <div className="sm am">{crumb}{head}{error ? <p role="alert" className="sm-alert">{error}</p> : <div className="sk-stack" role="status" aria-label="Loading"><div className="sk-card"><Rows count={4} rowHeight={64} /></div></div>}</div>;

  const { stats, rules, plan } = data;
  const questions = data.outbox.filter((run) => run.ask === "no_show"), toSend = data.outbox.filter((run) => !run.ask);
  return <div className="sm am">
    {crumb}{head}
    <section className="am-stats" aria-label="Automation figures">
      <div className="am-stat"><span>Active automations</span><strong data-testid="am-active">{stats.active} <small>of {stats.limit ?? "unlimited"}</small></strong></div>
      <div className="am-stat"><span>Touches sent this week</span><strong>{stats.touches_week}</strong></div>
      <div className="am-stat"><span>Leads who answered a call</span><strong>{stats.replied} {stats.reply_rate !== null && stats.reply_rate !== undefined && <small>{stats.reply_rate}%</small>}</strong></div>
      <div className="am-stat" data-text><span>Best touch</span><strong>{stats.best_touch ? <>{stats.best_touch.label} <small>{stats.best_touch.replies} answered {stats.best_touch.replies === 1 ? "call" : "calls"}</small></> : <small>No answered calls yet</small>}</strong></div>
    </section>

    {data.suggestion && !hideTip && <section className="am-tip" aria-label="Suggested timing change">
      <p><b>Pulse:</b> {data.suggestion.text} <span>{data.suggestion.action}</span>{" "}
        <button type="button" className="am-text" disabled={busy === "tip"} onClick={applyTip}>Apply</button> · <button type="button" className="am-text" aria-expanded={why} onClick={() => setWhy(!why)}>See why</button> · <button type="button" className="am-text" onClick={() => setHideTip(true)}>Not now</button></p>
      {why && <p className="am-small">{data.suggestion.why} Applying changes only that step’s time of day; the automation stays {data.automations.find((item) => item.id === data.suggestion.automation_id)?.enabled ? "on" : "off"}.</p>}
    </section>}

    {questions.length > 0 && <section className="am-card" data-tone="warm" aria-label="Did the lead join?">
      <h2>Did the lead join the meeting?</h2>
      <ul className="am-outbox">{questions.map((run) => <li key={run.id}><div><strong>{run.lead_name}</strong><p>{run.message}</p></div>
        <div className="am-actions"><button type="button" className="am-btn" data-size="sm" data-kind="primary" onClick={() => joined(run, false)}>Nobody joined</button>
          <button type="button" className="am-btn" data-size="sm" onClick={() => joined(run, true)}>They joined</button></div></li>)}</ul>
    </section>}

    {toSend.length > 0 && <section className="am-card" data-tone="warm" aria-label="WhatsApp messages for you to send">
      <h2>WhatsApp messages for you to send</h2>
      <ul className="am-outbox">{toSend.map((run) => <li key={run.id}><div><strong>{run.lead_name}</strong><p>{run.message}</p></div>
        <div className="am-actions"><a className="am-btn" data-size="sm" data-kind="primary" href={run.wa_link} target="_blank" rel="noreferrer">Open WhatsApp</a>
          <button type="button" className="am-btn" data-size="sm" onClick={() => sent(run)}>Mark as sent</button></div></li>)}</ul>
    </section>}

    <div className="am-split">
      <div className="am-col">
        {data.automations.length === 0 && <div className="am-empty"><h3>No automations yet</h3>
          <p className="am-muted">Answer four short questions and the AI Manager drafts your new-lead follow-up. Nothing is sent until you switch it on.</p>
          <Link className="am-btn" data-kind="primary" to={`${base}/automations/setup`}>Set up with AI Manager</Link></div>}
        {data.automations.map((item) => <article key={item.id} className="am-card am-auto" data-testid={`automation-${item.id}`}>
          <div className="am-auto-top"><div><h3><Link to={`${base}/automations/${item.id}`}>{item.name}</Link></h3><p>{item.trigger_text}</p></div>
            <span className="am-onoff" data-on={item.enabled}>{item.enabled ? "On" : "Paused"}
              <button type="button" role="switch" className="am-tg" aria-checked={item.enabled} aria-label={`${item.name} on or off`} disabled={busy === item.id}
                onClick={() => (item.enabled ? toggle(item, false) : setDialog({ on: item }))} /></span></div>
          <div className="am-chips">{item.steps.filter((row) => !row.parent).map((row) => <Chip key={row.id} kind={row.kind}>{row.kind_label} · {row.when}</Chip>)}
            {item.steps.length === 0 && <span className="am-small">No steps yet</span>}</div>
          <div className="am-auto-foot"><span>{item.summary}</span>
            <span>{item.stats.leads} {item.stats.leads === 1 ? "lead" : "leads"} in it{item.stats.reply_rate !== null && item.stats.reply_rate !== undefined ? ` · ${item.stats.reply_rate}% answered a call` : ""}
              <Link className="am-text" to={`${base}/automations/${item.id}`}>Edit</Link></span></div>
        </article>)}
      </div>
      <aside className="am-col">
        <section className="am-card"><h2>Rules for every automation</h2>
          <dl className="am-rules">
            <div><dt>Calling hours</dt><dd>{hoursText(rules)}, {rules.timezone} time</dd></div>
            <div><dt>Days off</dt><dd>{daysOffText(rules)}</dd></div>
            <div><dt>Calls per lead</dt><dd>At most {rules.max_calls_per_lead_per_day} a day</dd></div>
            <div><dt>When a lead answers</dt><dd>{rules.stop_on_reply ? "The flow stops (answered call or call back)" : "The flow goes on"}</dd></div>
            <div><dt>Opt-out / DND</dt><dd>Always respected</dd></div>
            <div><dt>Hand to a human</dt><dd>You get an alert{rules.handover ? `. Your note: ${rules.handover}` : ""}</dd></div>
          </dl>
          <button type="button" className="am-btn" data-size="sm" onClick={() => setDialog("rules")}>Edit rules</button>
        </section>
        <section className="am-card"><h2>Automations by plan</h2>
          <ul className="am-plans">{data.plans.map((item) => <li key={item.id} data-current={item.id === plan.id ? "" : undefined}>
            <div>{item.name}{item.id === plan.id ? " · your plan" : ""}<span>{item.limit === null ? "Unlimited" : `${item.limit} automation`}</span></div>{item.note}</li>)}</ul>
          <p className="am-small">All plans: stop when a lead answers, calling hours, DND. WhatsApp steps are always sent by you.</p>
        </section>
      </aside>
    </div>

    {dialog === "new" && <NewDialog templates={data.templates} busy={busy === "new"} onPick={create} onClose={() => setDialog(null)} />}
    {dialog === "rules" && <RulesDialog wsId={ws.id} rules={rules} onClose={() => setDialog(null)} onSaved={(saved) => { setData((current) => ({ ...current, rules: saved })); setDialog(null); }} />}
    {dialog?.on && <SwitchOnDialog name={dialog.on.name} busy={busy === dialog.on.id} onCancel={() => setDialog(null)} onConfirm={() => toggle(dialog.on, true)} />}
  </div>;
}
