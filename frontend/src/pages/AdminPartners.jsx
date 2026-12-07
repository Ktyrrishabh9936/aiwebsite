import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import AdminLayout, { sums, useAdminData } from "../components/AdminLayout";
import "../styles/salesmars.css";
import "./AdminCoupons.css";
import "./AdminPricing.css";
import "./AdminMetrics.css";

export default function AdminPartners() {
  const [data, error] = useAdminData("/admin/partners");
  return <AdminLayout current="Partners" title="Partners" subtitle="A partner is anyone who has a coupon code in their name. This shows who used each partner’s codes."
    actions={<Link className="al-btn" data-kind="primary" to="/app/admin/coupons">+ New partner code</Link>}>
    <p className="ad-info">To add a partner, create a coupon in <b>Coupons & offers</b> and fill in “Partner”. One partner can have several codes. “Used the code” counts accounts that applied it on the Plans page; “Paid” counts those that then paid.</p>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!data && !error && <p className="ad-info"><Loader2 size={16} className="sm-spin" /> Loading partners…</p>}
    {data && <>
      <div className="ac-stats"><div><p>Partners</p><p>{data.totals.partners}</p></div><div><p>Partner codes</p><p>{data.totals.codes}</p></div>
        <div><p>Accounts that used a code</p><p>{data.totals.users}</p></div><div><p>Of them, paid</p><p>{data.totals.paid_users}</p></div></div>
      <section className="ax-wide"><div className="ax-scroll"><table>
        <thead><tr><th scope="col">Partner</th><th scope="col">Codes</th><th scope="col">Used the code</th><th scope="col">Paid</th><th scope="col">Discount given</th></tr></thead>
        <tbody>{data.partners.map((partner) => <tr key={partner.partner}><th scope="row">{partner.partner}</th>
          <td>{partner.codes.map((code) => <span key={code.code} style={{ display: "block" }}><span className="ac-code" style={{ cursor: "default" }}>{code.code}</span> <small style={{ display: "inline" }}>{code.label} · {code.paid_users} paid</small> <span className="ac-pill" data-status={code.status}>{code.status === "active" ? "Active" : "Ended"}</span></span>)}</td>
          <td>{partner.users}</td><td>{partner.paid_users}</td><td>{sums(partner.discount)}</td></tr>)}</tbody>
      </table></div>{data.partners.length === 0 && <p className="ax-empty">No coupon has a partner name yet.</p>}</section>
      <p className="ad-foot">Partner commission and payouts are not tracked in the app. Sign-ups that came from a partner without using a code cannot be attributed.</p>
    </>}
  </AdminLayout>;
}
