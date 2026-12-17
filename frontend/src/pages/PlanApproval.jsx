import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2, Sparkles } from "lucide-react";
import api, { formatError } from "../lib/api";
import { SalesMarsLogo } from "../components/AuthLayout";
import "../styles/salesmars.css";
import "./PlanApproval.css";
import { Bone, Lines } from "../components/Skeleton";

const OPEN = ["awaiting_approval", "scheduled", "suggested"];

/** "2026-12-09" → "Wednesday, 9 December" (the plan's own day, not shifted by the reader's time zone). */
export function planDay(day) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || "");
  if (!match) return day || "";
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return `${date.toLocaleDateString("en-GB", { weekday: "long" })}, ${date.getDate()} ${date.toLocaleDateString("en-GB", { month: "long" })}`;
}

/** Opened from the daily plan email: review the plan, untick anything to leave out, approve once. No sign-in. */
export default function PlanApproval() {
  const token = useSearchParams()[0].get("t") || "";
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const [skip, setSkip] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    api.get(`/ai-ops/plan/${token}`).then(({ data }) => setPlan(data)).catch((err) => setError(formatError(err.response?.data?.detail)));
  }, [token]);

  const groups = useMemo(() => {
    const byAgent = new Map();
    (plan?.actions || []).filter((item) => OPEN.includes(item.status)).forEach((item) => {
      const name = item.agent_name || "For you and your team";
      byAgent.set(name, [...(byAgent.get(name) || []), item]);
    });
    return [...byAgent.entries()];
  }, [plan]);

  const approve = async () => {
    setBusy(true); setError("");
    try { const { data } = await api.post(`/ai-ops/plan/${token}/approve`, { skip: [...skip] }); setDone(data); }
    catch (err) { setError(formatError(err.response?.data?.detail)); }
    finally { setBusy(false); }
  };
  const toggle = (id) => setSkip((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const time = (value) => (value ? new Date(value).toLocaleTimeString(undefined, { timeZone: plan.timezone, hour: "numeric", minute: "2-digit" }) : "");

  const page = (children) => <main className="sm pa"><div className="pa-inner"><div className="pa-top"><SalesMarsLogo /></div>{children}</div></main>;
  if (error && !plan) return page(<div role="alert" className="pa-note" data-tone="bad"><b>This plan cannot be opened</b><span>{error}</span></div>);
  if (!plan) return page(<div className="sk-stack" role="status" aria-label="Loading the plan"><Bone w="60%" h={22} r={6} /><Lines count={5} /></div>);

  const waiting = plan.approval === "pending" && !plan.replaced && !done;
  const count = (plan.actions || []).filter((item) => item.status === "awaiting_approval" && !skip.has(item.id)).length;

  return page(<>
    <header className="pa-head">
      <p className="pa-eyebrow"><Sparkles size={14} aria-hidden="true" />Daily AI plan · {plan.business} · {planDay(plan.day)}</p>
      <h1>{plan.headline || "Today's plan"}</h1>
      {plan.summary && <p className="pa-summary">{plan.summary}</p>}
    </header>

    {done && <div role="status" className="pa-note" data-tone="ok"><CheckCircle2 size={18} aria-hidden="true" /><div><b>Plan approved</b><span>{done.approved} action{done.approved === 1 ? "" : "s"} will run at the planned times{done.removed ? `, ${done.removed} removed` : ""}. You can close this page.</span></div></div>}
    {!done && plan.replaced && <div role="status" className="pa-note">A newer plan has replaced this one. <a href={plan.app_url}>Open the latest plan</a></div>}
    {!done && !plan.replaced && plan.approval === "approved" && <div role="status" className="pa-note" data-tone="ok">This plan has already been approved and is running.</div>}

    {groups.length === 0 ? <p className="pa-note">There are no open actions in this plan.</p> : groups.map(([name, items]) => (
      <section key={name} className="pa-card">
        <h2>{name} <span>· {items.length}</span></h2>
        <ul>
          {items.map((item) => {
            const selectable = waiting && item.status === "awaiting_approval";
            return <li key={item.id}>
              <label data-selectable={selectable || undefined}>
                {selectable && <input type="checkbox" checked={!skip.has(item.id)} onChange={() => toggle(item.id)} aria-label={`Include ${item.purpose_label || item.kind} for ${item.lead_name}`} />}
                <span className="pa-item" data-skipped={skip.has(item.id) || undefined}>
                  <span className="pa-item-title">{item.purpose_label || item.kind} · {item.lead_name} <span>{item.stage_label}{item.kind !== "task" && time(item.scheduled_for) ? ` · ${time(item.scheduled_for)}` : ""}</span></span>
                  <span className="pa-item-reason">{item.reason}</span>
                  {item.subject && <span className="pa-item-subject">Email subject: {item.subject}</span>}
                </span>
              </label>
            </li>;
          })}
        </ul>
      </section>
    ))}

    {error && plan && <p role="alert" className="pa-note" data-tone="bad">{error}</p>}
    {waiting && (
      <div className="pa-bar">
        <p>Untick anything you want left out. Nothing runs until you approve.</p>
        <div className="pa-actions">
          <a href={plan.app_url} className="pa-btn">Edit in the app</a>
          <button type="button" onClick={approve} disabled={busy} className="pa-btn" data-kind="primary">
            {busy ? <Loader2 size={16} className="sm-spin" aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}Approve {count} action{count === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    )}
  </>);
}
