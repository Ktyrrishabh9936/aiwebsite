import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { money, openBillingPortal } from "../../lib/checkout";
import { useAuth } from "../../context/AuthContext";
import SettingsNav, { canManage } from "../../components/SettingsNav";
import AIUsageDashboard from "../../components/AIUsageDashboard";
import BillingDashboard from "../../components/BillingDashboard";

import SupportCard, { SUPPORT_EMAIL, supportLink } from "../../components/SupportCard";

// Add-ons are arranged by the team for now: desktop opens Gmail compose, phones open the mail app.
const onPhone = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const longDay = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

// The bar turns amber from 80%, as in the design, so the owner sees a limit coming.
function Meter({ label, used, limit, text, note }) {
  const share = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return <div><div className="st-meter-top"><span>{label}</span><span><b>{text || used.toLocaleString()}</b>{limit ? <span> of {typeof limit === "number" ? limit.toLocaleString() : limit}</span> : null}</span></div>
    {limit ? <div className="st-track" role="progressbar" aria-label={label} aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} data-over={share >= 80 || undefined}><div style={{ width: `${share}%` }} /></div> : null}
    {note && <p className="st-muted">{note}</p>}</div>;
}

export default function SettingsUsage() {
  const { ws } = useOutletContext();
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const { user } = useAuth();
  const load = useCallback(() => api.get("/plans", { params: { workspace_id: ws.id } }).then(({ data }) => setPlan(data)).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  useEffect(() => { load(); }, [load]);

  const plansLink = `/app/plans?ws=${ws.id}`;
  const download = async (invoice) => {
    try {
      const { data } = await api.get(`/plans/invoices/${invoice.payment_id}/pdf`, { responseType: "blob" });
      const link = document.createElement("a"); link.href = URL.createObjectURL(data); link.download = `salesmars-${invoice.number}.pdf`; link.click(); URL.revokeObjectURL(link.href);
    } catch { toast.error("The invoice could not be downloaded. Try again from Manage billing."); }
  };

  if (!plan) return <div className="sm st"><SettingsNav ws={ws} current="usage" />{error ? <p role="alert" className="sm-alert">{error}</p> : <p className="st-muted">Loading your plan…</p>}</div>;
  const { region, current, limits, usage, trial, subscription } = plan;
  const paid = current.plan !== "free";
  const tax = region.tax_rate ? ` + ${region.tax_name}` : "";
  const addons = plan.addons.filter((addon) => addon.plan === current.plan);
  const credits = plan.ai_credits;
  const creditNote = credits && `${credits.state === "out" ? "All of this month’s credits are used. Your AI keeps working: extra use is not charged yet."
    : credits.state === "low" ? `${credits.percent}% used. Nothing stops when they run out: extra use is not charged yet.`
      : `${credits.left.toLocaleString()} left.`} Credits cover the AI Manager, business brain, daily plan and qualification across your workspaces (1 credit = ${credits.tokens_per_credit.toLocaleString()} tokens of AI work) and reset on ${longDay(credits.resets_on)}.`;
  const leadShare = limits.leads ? Math.round((usage.leads / limits.leads) * 100) : null;

  return <div className="sm st">
    <SettingsNav ws={ws} current="usage" />
    <div className="st-split">
      <div className="st-col">
        <section className="st-card st-plan"><div><p>CURRENT PLAN</p>
          <p>{paid ? `${current.name} · ${money(region, current.price)}/month${tax}` : trial && trial.status === "active" ? `Free trial · ${trial.calls_left} of ${trial.calls_total} AI calls left` : "Free"}</p>
          <p>{paid ? `${subscription?.auto_renew ? "Renews" : "Paid until"} ${longDay(current.period_end)} · ${region.name} pricing` : trial && trial.status === "active" ? `${trial.days_left} day${trial.days_left === 1 ? "" : "s"} left · then the Free plan, without AI calls` : "CRM and AI Manager, without AI calls"}</p></div>
          <div className="st-actions"><Link className="st-btn" to={plansLink}>{paid ? "Change plan" : "See plans"}</Link>
            {current.plan !== "growth_pro" && <Link className="st-btn" data-kind="primary" to={plansLink}>{paid ? "Upgrade to Growth Pro" : "Choose a plan"}</Link>}
            {subscription?.can_manage && <button type="button" className="st-btn" onClick={() => openBillingPortal().catch((e) => toast.error(e.message))}>Manage billing</button>}</div></section>
        <section className="st-card"><h2>This month</h2><div className="st-meters">
          <Meter label="Leads" used={usage.leads} limit={limits.leads} note={limits.leads ? `${leadShare}% used. Over ${limits.leads.toLocaleString()}, you get a ${plan.grace_days}-day grace period to add leads or upgrade.` : "No monthly lead limit on this plan."} />
          <Meter label="Team members" used={usage.team} limit={limits.team} />
          <Meter label="Workspaces" used={usage.workspaces} limit={limits.workspaces} note={limits.workspaces ? null : "Several workspaces are included in this plan."} />
          {credits && <Meter label="AI credits" used={credits.used} limit={credits.limit} note={creditNote} />}
        </div><p className="st-muted" style={{ marginTop: 16 }}>{paid ? "AI calls run on your own connected voice agent and are billed by that provider." : "AI calls during the trial run on the SalesMars voice agent."}</p></section>
      </div>
      <div className="st-col">
        <section className="st-card" aria-label="More leads or team members"><h2>More leads or team members</h2>
          <p className="st-muted">Need extra leads or seats on your plan? Write to us and we will add them for you.</p>
          {addons.length > 0 && <ul className="st-rows st-addons">{addons.map((addon) => <li key={addon.id}><span>{addon.label}</span><span className="st-price">{money(region, addon.price)}<small>/month{tax}</small></span></li>)}</ul>}
          <div className="st-contact"><a className="st-btn" data-kind="primary" href={supportLink("More leads or team members")} target={onPhone() ? undefined : "_blank"} rel="noreferrer">Contact us</a>
            <span className="st-muted">or email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></span></div></section>
        <section className="st-card"><h2>Invoices</h2>
          {plan.invoices.length === 0 ? <p className="st-muted">Invoices appear here after your first payment.</p> : <table className="st-table"><tbody>{plan.invoices.map((invoice) => <tr key={invoice.number}>
            <td>{day(invoice.date)}</td><td>{invoice.description}</td><td>{money({ symbol: { INR: "₹", USD: "$", GBP: "£", EUR: "€" }[invoice.currency] || `${invoice.currency} `, code: invoice.currency === "INR" ? "IN" : "" }, invoice.amount)}</td>
            <td>{invoice.payment_id ? <button type="button" className="sm-link" onClick={() => download(invoice)}>{invoice.currency === "INR" ? "GST invoice" : "Invoice"}</button> : "—"}</td></tr>)}</tbody></table>}</section>
      </div>
    </div>
    <section className="st-card" id="ai-usage"><div className="st-head"><h2>AI usage detail</h2></div>
      <p className="st-muted">Tokens, calls and cost by AI process and model{canManage(ws, user) ? ", and this workspace’s AI billing" : ""}.</p>
      <div className="st-usage-detail">{canManage(ws, user) && <BillingDashboard wsId={ws.id} />}<AIUsageDashboard wsId={ws.id} /></div></section>
    <SupportCard subject="SalesMars plan and billing" text="Questions about your plan, a payment or an invoice? Write to the SalesMars team and we reply within one working day." />
  </div>;
}
