import { Loader2 } from "lucide-react";
import AdminLayout, { shortDay, sums, useAdminData } from "../components/AdminLayout";
import { moneyIn } from "../lib/checkout";
import "../styles/salesmars.css";
import "./AdminCoupons.css";
import "./AdminPricing.css";
import "./AdminMetrics.css";

// Paid is green; refunds and failures are called out so nobody counts them as income.
const STATUS = { paid: "active", processing: "pending", partly_refunded: "pending" };

export default function AdminInvoices() {
  const [data, error] = useAdminData("/admin/invoices");
  return <AdminLayout current="Invoices & GST" title="Invoices & GST" subtitle="Subscription payments the app has received through Dodo Payments.">
    {data && !data.payments_enabled && <p className="ad-info" data-tone="warn">Online payment is not switched on in this environment, so no new payment will appear here.</p>}
    <p className="ad-info">Dodo Payments is the <b>merchant of record</b>: it issues the tax invoice to the customer, collects GST or VAT and pays SalesMars out. Amounts here are <b>what the customer paid, tax included</b>, less refunds. Payouts and disputes are in the Dodo Payments dashboard (search by payment id).</p>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!data && !error && <p className="ad-info"><Loader2 size={16} className="sm-spin" /> Loading payments…</p>}
    {data && <>
      <div className="ac-stats"><div><p>Received this month</p><p>{sums(data.this_month)}</p></div><div><p>Received in total</p><p>{sums(data.total)}</p></div>
        <div><p>Tax collected</p><p>{sums(data.tax_total)}</p></div><div><p>Failed this month</p><p>{data.failed_this_month || 0}</p></div></div>
      <p className="ad-info">{data.payers} account{data.payers === 1 ? " has" : "s have"} paid · auto-renewing now: {data.subscriptions.growth} Growth · {data.subscriptions.growth_pro} Growth Pro</p>
      <section className="ax-wide"><div className="ax-scroll"><table>
        <thead><tr><th scope="col">Date</th><th scope="col">Customer</th><th scope="col">For</th><th scope="col">Method</th><th scope="col">Amount (incl. tax)</th><th scope="col">Status</th></tr></thead>
        <tbody>{data.payments.map((payment) => <tr key={payment.payment_id}><td>{shortDay(payment.date)}</td><th scope="row">{payment.name || "—"}<small>{payment.email}</small></th>
          <td>{payment.description}<small><code>{payment.payment_id}</code></small></td><td>{payment.method_label || "—"}</td>
          <td>{moneyIn(payment.currency, payment.total)}{payment.tax ? <small>tax {moneyIn(payment.currency, payment.tax)}</small> : null}</td>
          <td><span className="ac-pill" data-status={STATUS[payment.status] || (payment.status === "paid" ? "active" : "off")}>{payment.status_text}</span></td></tr>)}</tbody>
      </table></div>{data.payments.length === 0 && <p className="ax-empty">No payment has been received yet.</p>}</section>
    </>}
  </AdminLayout>;
}
