import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import { Download, Loader2 } from "lucide-react";
import api, { formatError } from "../../lib/api";
import { moneyIn, openBillingPortal } from "../../lib/checkout";
import { useAuth } from "../../context/AuthContext";
import SettingsNav, { canManage } from "../../components/SettingsNav";
import SupportCard from "../../components/SupportCard";
import Modal from "../../components/Modal";
import "./SettingsBilling.css";
import { Card } from "../../components/Skeleton";

const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const longDay = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "");
const countryName = (code) => {
  if (!code) return "—";
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code; } catch { return code; }
};
// Payment status → pill colour. Paid is green, money that did not arrive is red, the rest stays neutral.
const PAYMENT_TONE = { paid: "ok", failed: "error", processing: "warn", cancelled: "muted", refunded: "muted", partly_refunded: "warn" };

export async function downloadInvoice(paymentId) {
  try {
    const { data } = await api.get(`/plans/invoices/${paymentId}/pdf`, { responseType: "blob" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(data); link.download = `salesmars-invoice-${paymentId}.pdf`; link.click(); URL.revokeObjectURL(link.href);
  } catch { toast.error("The invoice could not be downloaded. Try again in a minute."); }
}

function Subscription({ billing, ws, busy, onCancel, onResume }) {
  const { subscription: sub, granted } = billing;
  const plansLink = `/app/plans?ws=${ws.id}`;
  if (sub) {
    const renewing = sub.auto_renew && !sub.cancel_at_period_end;
    return <section className="st-card sb-sub" aria-label="Subscription">
      <div className="sb-sub-top">
        <div><p className="st-label">SUBSCRIPTION</p><h2>{sub.plan_name}</h2></div>
        <span className="st-pill" data-tone={sub.tone}>{sub.status_text}</span>
      </div>
      <dl className="sb-facts">
        <div><dt>Amount</dt><dd>{sub.amount ? <>{moneyIn(sub.amount.currency, sub.amount.total)}<small> / month{sub.amount.tax ? `, incl. ${moneyIn(sub.amount.currency, sub.amount.tax)} tax` : ""}</small></> : "—"}</dd></div>
        <div><dt>{renewing ? "Next charge" : sub.status === "active" ? "Plan ends" : "Paid until"}</dt><dd>{longDay(sub.period_end) || "—"}</dd></div>
        <div><dt>Started</dt><dd>{longDay(sub.started_at) || "—"}</dd></div>
        {sub.coupon && <div><dt>Coupon</dt><dd>{sub.coupon.code}<small>{sub.coupon.label}{sub.coupon.cycles_left ? ` · ${sub.coupon.cycles_left} more month${sub.coupon.cycles_left === 1 ? "" : "s"}` : ""}</small></dd></div>}
      </dl>
      {sub.cancel_at_period_end && <p className="sb-note">Your subscription is cancelled and will not renew. {sub.plan_name} stays on until {longDay(sub.period_end)}; after that your account moves to the Free plan. Your leads and settings stay.</p>}
      {["on_hold", "past_due", "failed"].includes(sub.status) && <p className="sb-note" data-tone="error">The last payment did not go through. Update your payment method so your plan keeps running.</p>}
      <div className="st-actions">
        <Link className="st-btn" data-kind="primary" to={plansLink}>Change plan</Link>
        {sub.can_manage && <button type="button" className="st-btn" onClick={() => openBillingPortal().catch((e) => toast.error(e.message))}>Update payment method</button>}
        {sub.cancel_at_period_end ? <button type="button" className="st-btn" onClick={onResume} disabled={busy}>{busy ? <><Loader2 size={14} className="sm-spin" />Resuming…</> : "Resume subscription"}</button>
          : sub.status === "active" && <button type="button" className="st-btn sb-quiet" onClick={onCancel} disabled={busy}>Cancel subscription</button>}
      </div>
    </section>;
  }
  if (granted) {
    return <section className="st-card sb-sub" aria-label="Plan">
      <div className="sb-sub-top"><div><p className="st-label">PLAN</p><h2>{granted.plan_name}</h2></div><span className="st-pill" data-tone="ok">Active</span></div>
      <p className="st-muted">Set up for you by the SalesMars team{granted.period_end ? `, until ${longDay(granted.period_end)}` : ""}. No card is charged for it. To keep the plan after that date, choose it on the Plans page and it renews every month.</p>
      <div className="st-actions" style={{ marginTop: 14 }}><Link className="st-btn" data-kind="primary" to={plansLink}>See plans</Link></div>
    </section>;
  }
  return <section className="st-card sb-sub sb-empty" aria-label="Subscription">
    <p className="st-label">SUBSCRIPTION</p><h2>You’re on the Free plan</h2>
    <p className="st-muted">There is no paid subscription on this account. Choose Growth or Growth Pro to let your AI call new leads and follow up. You pay by card{billing.billing?.country === "IN" ? " or UPI" : ""} on a secure payment page, and the plan renews every month until you cancel.</p>
    <div className="st-actions" style={{ marginTop: 14 }}><Link className="st-btn" data-kind="primary" to={plansLink}>Choose a plan</Link></div>
  </section>;
}

export default function SettingsBilling() {
  const { ws } = useOutletContext();
  const { user } = useAuth();
  const [billing, setBilling] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const owner = canManage(ws, user);

  const load = useCallback(() => api.get("/plans/billing").then(({ data }) => { setBilling(data); setError(""); })
    .catch((e) => setError(formatError(e.response?.data?.detail || e.message))), []);
  useEffect(() => { if (owner) load(); }, [owner, load]);

  const change = async (action) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/plans/subscription/${action}`, {});
      setBilling(data); setConfirm(false);
      toast.success(action === "cancel" ? "Subscription cancelled. Your plan stays on until the end of the paid month." : "Subscription resumed. It renews every month again.");
    } catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(false); }
  };

  const nav = <SettingsNav ws={ws} current="billing" />;
  if (!owner) return <div className="sm st">{nav}<section className="st-card"><h2>Billing</h2><p className="st-muted">Billing, payments and invoices are managed by the owner of this workspace. Ask them if you need a copy of an invoice.</p></section></div>;
  if (!billing) return <div className="sm st">{nav}{error ? <p role="alert" className="sm-alert">{error}</p> : <div className="sk-stack" role="status" aria-label="Loading billing"><Card height={150} lines={3} /><Card height={120} lines={2} /><Card height={260} lines={6} /></div>}</div>;

  const { payment_method: method, billing: details, payments, subscription } = billing;
  return <div className="sm st sb">
    {nav}
    <div className="st-split">
      <div className="st-col">
        <Subscription billing={billing} ws={ws} busy={busy} onCancel={() => setConfirm(true)} onResume={() => change("resume")} />
        <section className="st-card" aria-labelledby="sb-history">
          <div className="st-head"><h2 id="sb-history">Payment history</h2>{payments.length > 0 && <span>{payments.length} payment{payments.length === 1 ? "" : "s"}</span>}</div>
          {payments.length === 0 ? <p className="st-muted">No payments yet. Each payment appears here with its status and a downloadable invoice as soon as it is made.</p>
            : <div className="st-scroll"><table className="sb-table">
              <thead><tr><th scope="col">Date</th><th scope="col">Description</th><th scope="col">Method</th><th scope="col" data-num>Amount</th><th scope="col">Status</th><th scope="col"><span className="sb-hidden">Invoice</span></th></tr></thead>
              <tbody>{payments.map((payment) => <tr key={payment.payment_id}>
                <td>{day(payment.date)}</td>
                <td>{payment.description}{payment.error && <small data-tone="error">{payment.error}</small>}</td>
                <td>{payment.method_label || "—"}</td>
                <td data-num>{moneyIn(payment.currency, payment.total)}{payment.tax ? <small>incl. {moneyIn(payment.currency, payment.tax)} tax</small> : null}</td>
                <td><span className="st-pill" data-tone={PAYMENT_TONE[payment.status] || "muted"}>{payment.status_text}</span></td>
                <td>{payment.invoice ? <button type="button" className="sb-link" onClick={() => downloadInvoice(payment.payment_id)} aria-label={`Download invoice for ${payment.description}`}><Download size={14} aria-hidden="true" />Invoice</button> : <span className="st-muted">—</span>}</td>
              </tr>)}</tbody>
            </table></div>}
          <p className="st-muted sb-foot">Invoices are issued by Dodo Payments, our payment partner and merchant of record, and show the tax for your country{details?.country === "IN" ? " (GST)" : ""}.</p>
        </section>
      </div>
      <div className="st-col">
        <section className="st-card" aria-labelledby="sb-method"><h2 id="sb-method">Payment method</h2>
          {method ? <div className="sb-method"><span className="sb-card-mark" aria-hidden="true">{method.kind === "upi" ? "UPI" : (method.brand || "Card").slice(0, 4).toUpperCase()}</span><b>{method.label}</b></div>
            : <p className="st-muted">No payment method on file yet. It is saved when you pay for a plan.</p>}
          {subscription?.can_manage && <button type="button" className="st-btn sb-gap" onClick={() => openBillingPortal().catch((e) => toast.error(e.message))}>Update payment method</button>}
        </section>
        <section className="st-card" aria-labelledby="sb-details"><h2 id="sb-details">Billing details</h2>
          <dl className="sb-details">
            <div><dt>Name</dt><dd>{details?.name || "—"}</dd></div>
            <div><dt>Email</dt><dd>{details?.email || "—"}</dd></div>
            <div><dt>Country</dt><dd>{countryName(details?.country)}</dd></div>
            {details?.zipcode && <div><dt>Postcode</dt><dd>{details.zipcode}</dd></div>}
          </dl>
          <p className="st-muted sb-gap">{subscription?.can_manage ? "Change these details, or add a tax number, in Update payment method. New invoices use them from the next payment." : "Saved from your payment. They are used on every invoice."}</p>
        </section>
        <SupportCard subject="SalesMars billing" text="A question about a payment, an invoice or a refund? Write to the SalesMars team and we reply within one working day." />
      </div>
    </div>
    {confirm && subscription && <Modal title="Cancel your subscription?" onClose={() => setConfirm(false)} locked={busy}
      footer={<><button type="button" className="st-btn" onClick={() => setConfirm(false)} disabled={busy}>Keep subscription</button>
        <button type="button" className="st-btn" data-kind="primary" onClick={() => change("cancel")} disabled={busy}>{busy ? <><Loader2 size={14} className="sm-spin" />Cancelling…</> : "Cancel subscription"}</button></>}>
      <div className="sb-confirm">
        <p>Your <b>{subscription.plan_name}</b> plan stays on until <b>{longDay(subscription.period_end)}</b>. You will not be charged again.</p>
        <ul><li>After that date your account moves to the Free plan.</li><li>Your leads, pipeline and settings stay.</li><li>AI calls and automated follow-ups stop.</li></ul>
        <p className="st-muted">You can resume the subscription any time before {longDay(subscription.period_end)}.</p>
      </div>
    </Modal>}
  </div>;
}
