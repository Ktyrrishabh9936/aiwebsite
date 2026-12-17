import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import api from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import "../../styles/salesmars.css";
import "./Leads.css";
import "./FollowUps.css";
import { Bone } from "../../components/Skeleton";

const searchIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B9A99C" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>;
const SYMBOLS = { INR: "₹", USD: "$", GBP: "£", EUR: "€", AED: "AED " };
/** ₹2.4L / ₹90K / $1.2K: short money for tiles and table cells. */
export function shortMoney(value, currency = "INR") {
  const amount = Number(value || 0);
  const symbol = SYMBOLS[currency] || `${currency} `;
  const trim = (number) => number.toFixed(1).replace(/\.0$/, "");
  if (currency === "INR" && amount >= 100000) return `${symbol}${trim(amount / 100000)}L`;
  if (amount >= 1000000) return `${symbol}${trim(amount / 1000000)}M`;
  if (amount >= 10000) return `${symbol}${trim(amount / 1000)}K`;
  return `${symbol}${amount.toLocaleString(currency === "INR" ? "en-IN" : "en-US")}`;
}

export default function Customers() {
  const { ws } = useOutletContext();
  const nav = useNavigate();
  const [data, setData] = useState(null), [error, setError] = useState(""), [page, setPage] = useState(1);
  const [search, setSearch] = useState(""), [selected, setSelected] = useState(null);
  const [request, setRequest] = useState(""), [kind, setKind] = useState("upsell"), [busy, setBusy] = useState(false);
  const currency = ws.currency || "INR";
  const money = (value) => shortMoney(value, currency);
  const full = (value) => `${SYMBOLS[currency] || `${currency} `}${Number(value || 0).toLocaleString(currency === "INR" ? "en-IN" : "en-US")}`;
  useEffect(() => {
    const controller = new AbortController(); setData(null); setSelected(null); setError("");
    cachedGet(`/workspaces/${ws.id}/crm/customers`, { params: { page, search }, signal: controller.signal }, (result) => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load customers. Try again."); });
    return () => controller.abort();
  }, [ws.id, page, search]);
  const removeCustomer = async (customer) => {
    if (!window.confirm(`Delete ${customer.name} from the customer list? CRM deals and payment history will be preserved.`)) return;
    setBusy(true); setError("");
    try { await api.delete(`/workspaces/${ws.id}/crm/customers/${customer.id}`); setData((current) => ({ ...current, total: current.total - 1, items: current.items.filter((item) => item.id !== customer.id) })); setSelected(null); }
    catch { setError("Could not delete customer. Try again."); }
    finally { setBusy(false); }
  };
  const repeat = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try { const { data: lead } = await api.post(`/workspaces/${ws.id}/crm/customers/${selected.id}/opportunities`, { request, kind }); nav(`/app/w/${ws.id}/leads/${lead.id}`); }
    catch (err) { setError(typeof err.response?.data?.detail === "string" ? err.response.data.detail : "Could not create this opportunity."); }
    finally { setBusy(false); }
  };
  const open = (customer) => { setSelected(customer); setRequest(""); setKind("upsell"); };
  const items = data?.items || [];
  // Collected and outstanding are totals over every customer, added up by the server; a page of rows is never summed here.
  const total = (value) => (value == null ? "—" : money(value));
  const bought = (customer) => (customer.deals || []).filter((deal) => deal.status === "won" || deal.kind === "initial").map((deal) => deal.product || deal.request).filter(Boolean).filter((name, index, all) => all.indexOf(name) === index).slice(0, 3).join(" · ") || "—";

  return <div className="sm ld cu">
    <header className="ld-head"><div><h1>Customers</h1><p>Customer relationships, lifetime value and repeat opportunities.</p></div>
      <div className="ld-head-actions"><label className="ld-search"><span className="ld-hidden">Search customers</span><span className="ld-search-icon">{searchIcon}</span><input type="search" aria-label="Search customers" placeholder="Search name, phone or email" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label></div></header>
    <nav aria-label="Leads and customers" className="ld-switch"><Link to={`/app/w/${ws.id}/leads`}>Leads</Link><Link to={`/app/w/${ws.id}/customers`} aria-current="page">Customers</Link></nav>
    <div className="cu-stats">
      <div><p>CUSTOMERS</p><p>{data ? data.total : "…"}</p></div>
      <div><p>COLLECTED</p><p>{data ? total(data.collected_total) : "…"}</p></div>
      <div><p>OUTSTANDING</p><p>{data ? total(data.outstanding_total) : "…"}</p></div>
      <div><p>OPEN UPSELLS</p><p>{data ? data.open_upsells ?? "—" : "…"}</p></div>
    </div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <section aria-label="Customers" className="ld-list"><div className="ld-scroll"><table>
      <thead><tr><th scope="col">Customer</th><th scope="col">Collected LTV</th><th scope="col">Bought</th><th scope="col">Opportunities</th><th scope="col"><span className="ld-hidden">Actions</span></th></tr></thead>
      <tbody>
        {items.map((customer) => <tr key={customer.id}>
          <td><button type="button" className="ld-name" onClick={() => open(customer)}>{customer.name}</button><div>{[customer.company || customer.email || customer.phone, customer.lifecycle === "customer" ? "fully paid" : "payment pending", customer.archived ? "archived" : ""].filter(Boolean).join(" · ")}</div></td>
          <td><p><b>{money(customer.ltv)}</b>{customer.capped ? "+" : ""}</p>{Number(customer.outstanding) > 0 && <p><span data-tone="warn">{money(customer.outstanding)} due</span></p>}</td>
          <td><p className="ld-muted">{bought(customer)}</p></td>
          <td><p>{customer.open_opportunities ? `${customer.open_opportunities} open` : "—"}</p></td>
          <td><div className="cu-row-actions"><button type="button" className="ld-mini" onClick={() => open(customer)}>{customer.archived ? "View lifecycle" : "Lifecycle and upsell"}</button></div></td>
        </tr>)}
        {data && items.length === 0 && <tr><td colSpan={5} className="ld-none">{search ? "No customers match." : "No customers yet. A lead becomes a customer when you mark it Won."}</td></tr>}
        {!data && !error && Array.from({ length: 6 }, (_, i) => <tr key={`wait${i}`} className="ld-row-wait" aria-hidden="true"><td><Bone w={`${60 - (i % 3) * 10}%`} h={13} /><Bone w="40%" h={11} style={{ marginTop: 6 }} /></td><td><Bone w="60%" h={12} /></td><td><Bone w="50%" h={12} /></td><td><Bone w="45%" h={12} /></td><td><Bone w={72} h={28} r={8} /></td></tr>)}
      </tbody></table></div></section>
    {data && data.total > (data.limit || 25) && <nav className="ld-pager" aria-label="Pages"><button type="button" className="ld-mini" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page}</span><button type="button" className="ld-mini" disabled={page * (data.limit || 25) >= data.total} onClick={() => setPage(page + 1)}>Next</button></nav>}

    {selected && <section className="cu-life" aria-label={`${selected.name} lifecycle`}>
      <div className="cu-life-head"><h2>{selected.name} · lifecycle</h2><button type="button" className="ld-mini" onClick={() => setSelected(null)}>Close</button></div>
      <p className="ld-muted">Collected LTV: <b>{full(selected.ltv)}</b>{Number(selected.outstanding) > 0 ? ` · ${full(selected.outstanding)} outstanding` : ""}</p>
      <ul className="cu-deals">{(selected.deals || []).map((deal) => <li key={deal.id}><Link to={`/app/w/${ws.id}/leads/${deal.id}`}>{deal.request}</Link>
        {String(deal.kind).replace(/_/g, " ")} · {deal.status} · Collected {full(deal.paid)} · Due {full(deal.due)}{deal.archived ? " · archived" : ""}{Number(deal.due) > 0 && !deal.archived ? <> · <Link className="cu-pay" to={`/app/w/${ws.id}/leads/${deal.id}`}>Record a payment</Link></> : null}</li>)}</ul>
      {!selected.archived && <form onSubmit={repeat}><h3>New product or service request</h3>
        <label className="sm-field">Type<select aria-label="Opportunity type" className="sm-input" value={kind} onChange={(event) => setKind(event.target.value)}><option value="upsell">Upsell</option><option value="cross_sell">Cross-sell</option><option value="repeat_purchase">Repeat purchase</option></select></label>
        <label className="sm-field">What do they want?<textarea className="sm-input" required value={request} onChange={(event) => setRequest(event.target.value)} placeholder="Describe what the customer has requested" /></label>
        <div><button type="submit" className="ld-btn" data-kind="primary" disabled={busy}>Create linked lead</button></div></form>}
      <button type="button" className="cu-danger" disabled={busy} onClick={() => removeCustomer(selected)}>Delete customer</button>
    </section>}
    <p className="ld-foot">Won and converted leads appear here. An upsell, cross-sell or repeat-purchase lead is linked to the customer and isn’t called automatically.</p>
  </div>;
}
