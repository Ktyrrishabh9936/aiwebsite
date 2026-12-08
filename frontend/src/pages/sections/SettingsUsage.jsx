import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { money, openBillingPortal, startCheckout } from "../../lib/checkout";
import { useAuth } from "../../context/AuthContext";
import SettingsNav, { canManage } from "../../components/SettingsNav";
import Modal from "../../components/Modal";
import AIUsageDashboard from "../../components/AIUsageDashboard";
import BillingDashboard from "../../components/BillingDashboard";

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
  const navigate = useNavigate();
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [detail, setDetail] = useState(false);
  const { user } = useAuth();
  const load = useCallback(() => api.get("/plans", { params: { workspace_id: ws.id } }).then(({ data }) => setPlan(data)).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  useEffect(() => { load(); }, [load]);

  const plansLink = `/app/plans?ws=${ws.id}`;
  const add = async (addon) => {
    if (!plan.billing_country) { navigate(plansLink); return; }
    setBusy(addon.id);
    try {
      const result = await startCheckout({ addon: addon.id }, plan.billing_country);
      if (result.status === "active") { setPlan(result.plan); toast.success(`${addon.label.replace("+", "")} added to your plan.`); }
      else if (result.status === "unavailable") toast.message(result.message);
    } catch (e) { toast.error(e.message); }
    finally { setBusy(""); }
  };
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
        </div><p className="st-muted" style={{ marginTop: 16 }}>{paid ? "AI calls run on your own connected voice agent and are billed by that provider." : "AI calls during the trial run on Arevei’s voice agent."}</p></section>
      </div>
      <div className="st-col">
        <section className="st-card"><h2>Add-ons</h2>
          {addons.length === 0 ? <p className="st-muted">Add-ons for extra leads and team members come with the Growth and Growth Pro plans.</p>
            : <ul className="st-rows">{addons.map((addon) => <li key={addon.id}><span>{addon.label}<span>{money(region, addon.price)}/month{tax}</span></span><button type="button" className="st-btn" disabled={Boolean(busy)} onClick={() => add(addon)}>{busy === addon.id ? "Adding…" : "Add"}</button></li>)}</ul>}</section>
        <section className="st-card"><h2>Invoices</h2>
          {plan.invoices.length === 0 ? <p className="st-muted">Invoices appear here after your first payment.</p> : <table className="st-table"><tbody>{plan.invoices.map((invoice) => <tr key={invoice.number}>
            <td>{day(invoice.date)}</td><td>{invoice.description}</td><td>{money({ symbol: { INR: "₹", USD: "$", GBP: "£", EUR: "€" }[invoice.currency] || `${invoice.currency} `, code: invoice.currency === "INR" ? "IN" : "" }, invoice.amount)}</td>
            <td>{invoice.payment_id ? <button type="button" className="sm-link" onClick={() => download(invoice)}>{invoice.currency === "INR" ? "GST invoice" : "Invoice"}</button> : "—"}</td></tr>)}</tbody></table>}</section>
      </div>
    </div>
    <section className="st-card"><div className="st-head"><h2>AI usage detail</h2><button type="button" className="sm-link" aria-haspopup="dialog" onClick={() => setDetail(true)}>Show</button></div>
      <p className="st-muted">Tokens, calls and cost by AI process and model{canManage(ws, user) ? ", and this workspace’s AI billing" : ""}.</p></section>
    {detail && <Modal size="full" title="AI usage detail" subtitle={`${ws.name} · what the AI used and what it cost`} bodyClassName="st" onClose={() => setDetail(false)}>{canManage(ws, user) && <BillingDashboard wsId={ws.id} />}<AIUsageDashboard wsId={ws.id} /></Modal>}
  </div>;
}
