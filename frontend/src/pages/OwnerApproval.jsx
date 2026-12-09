import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2 } from "lucide-react";
import api, { formatError } from "../lib/api";
import { PlanSteps } from "../components/LeadPlanCard";
import { SalesMarsLogo } from "../components/AuthLayout";
import "../styles/salesmars.css";
import "../components/LeadPlan.css";

/** Opened from an approval email: approve a lead's plan or confirm a meeting time. No sign-in; the link works once. */
export default function OwnerApproval() {
  const token = useSearchParams()[0].get("t") || "";
  const [item, setItem] = useState(null);
  const [error, setError] = useState("");
  const [skip, setSkip] = useState(() => new Set());
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    api.get(`/ai-ops/approve/${token}`).then(({ data }) => setItem(data)).catch((err) => setError(formatError(err.response?.data?.detail) || "This link cannot be opened."));
  }, [token]);

  const act = async (verb) => {
    setBusy(verb); setError("");
    try { const { data } = await api.post(`/ai-ops/approve/${token}/${verb}`, verb === "approve" ? { skip: [...skip] } : {}); setItem(data); setDone(verb); }
    catch (err) { setError(formatError(err.response?.data?.detail) || "That did not work. Open the app instead."); }
    finally { setBusy(""); }
  };
  const toggle = (id) => setSkip((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  if (!item) return <main className="sm ljp-page"><div className="ljp-page-inner"><div className="ljp-page-top"><SalesMarsLogo /></div>
    {error ? <div role="alert" className="ljp-note" data-tone="bad"><b>This link cannot be opened</b><br />{error}</div> : <p aria-busy="true"><Loader2 size={18} className="sm-spin" /> Loading…</p>}</div></main>;

  const meeting = item.kind === "meeting";
  const open = item.open && !done && (meeting ? item.status === "proposed" : item.status === "pending");
  const when = meeting && item.start ? new Date(item.start).toLocaleString(undefined, { timeZone: item.timezone, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) : "";
  const kept = meeting ? 1 : (item.steps || []).filter((step) => !skip.has(step.id)).length;

  return (
    <main className="sm ljp-page"><div className="ljp-page-inner"><div className="ljp-page-top"><SalesMarsLogo /></div>
      <header><span className="ljp-eyebrow">{item.business} · {meeting ? "Meeting request" : "Lead plan"}</span>
        <h1>{meeting ? `${item.lead_name} asked for a meeting` : `Plan for ${item.lead_name}`}</h1></header>

      {done === "approve" && <div role="status" className="ljp-note" data-tone="ok"><CheckCircle2 size={16} aria-hidden="true" /> {meeting
        ? `Confirmed for ${when}. The lead is being told. You can close this page.` : `Approved. ${item.approved} step${item.approved === 1 ? "" : "s"} will run at the planned times. You can close this page.`}</div>}
      {done === "reject" && <div role="status" className="ljp-note">Rejected. Nothing will run for this lead. You can close this page.</div>}
      {!done && !open && <div role="status" className="ljp-note">This was already decided, or the link was used. <a href={item.app_url}>Open it in the app</a></div>}
      {error && <div role="alert" className="ljp-note" data-tone="bad">{error}</div>}

      {meeting ? <section className="sm ljp">
        <p><span className="ljp-label">Proposed time</span><b>{when || "No time set"}</b>{item.duration_minutes ? ` · ${item.duration_minutes} minutes` : ""}</p>
        {item.requested_text && <p><span className="ljp-label">They said</span>{item.requested_text}</p>}
        {item.topic && <p><span className="ljp-label">About</span>{item.topic}</p>}
        {item.call_summary && <p><span className="ljp-label">From the call</span>{item.call_summary}</p>}
      </section> : <section className="sm ljp">
        {item.insight && <div className="ljp-insight"><small>Insight from the call</small><span className="ljp-strong">{item.insight}</span></div>}
        {item.goal && <p><span className="ljp-label">Goal</span><b>{item.goal}</b></p>}
        <div><span className="ljp-label">Next steps{open ? " · untick anything to leave out" : ""}</span>
          <PlanSteps steps={item.steps || []} skip={skip} onToggle={toggle} selectable={open} /></div>
      </section>}

      {open && <div className="ljp-actions">
        <button type="button" className="ljp-btn" data-kind="primary" data-testid="owner-approve" disabled={!!busy || kept === 0} onClick={() => act("approve")}>
          {busy === "approve" && <Loader2 size={15} className="sm-spin" />}{meeting ? "Confirm this time" : `Approve ${kept} step${kept === 1 ? "" : "s"}`}</button>
        {!meeting && <button type="button" className="ljp-btn" data-testid="owner-reject" disabled={!!busy} onClick={() => act("reject")}>Reject</button>}
        <a className="ljp-btn" href={item.app_url}>{meeting ? "Choose another time in the app" : "Change it in the app"}</a>
      </div>}
    </div></main>
  );
}
