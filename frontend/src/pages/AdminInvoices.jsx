import { Loader2 } from "lucide-react";
import AdminLayout, { shortDay, sums, useAdminData } from "../components/AdminLayout";
import "../styles/salesmars.css";
import "./AdminCoupons.css";
import "./AdminPricing.css";
import "./AdminMetrics.css";

export default function AdminInvoices() {
  const [data, error] = useAdminData("/admin/invoices");
  return <AdminLayout current="Invoices & GST" title="Invoices & GST" subtitle="Subscription payments the app has received through Dodo Payments.">
    {data && !data.payments_enabled && <p className="ad-info" data-tone="warn">Online payment is not switched on in this environment, so no new payment will appear here.</p>}
    <p className="ad-info">Dodo Payments is the <b>merchant of record</b>: it issues the tax invoice to the customer, collects GST or VAT and pays SalesMars out. Amounts here are <b>before tax</b>. Tax collected, refunds, payouts and the invoice PDFs are in the Dodo Payments dashboard (search by payment id); the app does not store them.</p>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!data && !error && <p className="ad-info"><Loader2 size={16} className="sm-spin" /> Loading payments…</p>}
    {data && <>
      <div className="ac-stats"><div><p>Received this month</p><p>{sums(data.this_month)}</p></div><div><p>Received in total</p><p>{sums(data.total)}</p></div>
        <div><p>Accounts that have paid</p><p>{data.payers}</p></div><div><p>Auto-renewing now</p><p>{data.subscriptions.growth} Growth · {data.subscriptions.growth_pro} Pro</p></div></div>
      <section className="ax-wide"><div className="ax-scroll"><table>
        <thead><tr><th scope="col">Date</th><th scope="col">Customer</th><th scope="col">For</th><th scope="col">Amount (before tax)</th><th scope="col">Payment id</th></tr></thead>
        <tbody>{data.invoices.map((invoice) => <tr key={invoice.number}><td>{shortDay(invoice.date)}</td><th scope="row">{invoice.name || "—"}<small>{invoice.email}</small></th><td>{invoice.description}</td>
          <td>{sums({ [invoice.currency]: invoice.amount })}{invoice.tax_inclusive && <small>price includes tax</small>}</td>
          <td>{invoice.payment_id ? <code className="ac-code" style={{ cursor: "text" }}>{invoice.payment_id}</code> : "—"}</td></tr>)}</tbody>
      </table></div>{data.invoices.length === 0 && <p className="ax-empty">No payment has been received yet.</p>}</section>
    </>}
  </AdminLayout>;
}
