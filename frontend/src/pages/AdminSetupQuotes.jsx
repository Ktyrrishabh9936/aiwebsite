import { useState } from "react";
import { Loader2 } from "lucide-react";
import api, { formatError } from "../lib/api";
import AdminLayout, { shortDay, useAdminData } from "../components/AdminLayout";
import "../styles/salesmars.css";
import "./AdminCoupons.css";
import "./AdminPricing.css";
import "./AdminMetrics.css";

const STATUS = { new: "New", contacted: "Contacted", quoted: "Quote sent", won: "Won", closed: "Closed" };
const KIND = { setup_quote: "Setup quote", custom: "Custom plan", upgrade: "Upgrade" };
const PLAN = { free: "Free", growth: "Growth", growth_pro: "Growth Pro" };

function Row({ item, onChange }) {
  const [note, setNote] = useState(item.admin_note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (status) => {
    setBusy(true); setError("");
    try { onChange((await api.put(`/admin/setup-quotes/${item.id}`, { status, admin_note: note })).data); }
    catch (e) { setError(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(false); }
  };
  return <tr>
    <th scope="row">{item.name || "—"}<small>{item.email}</small></th>
    <td>{KIND[item.kind] || item.title}<small>{[PLAN[item.plan], item.region, item.workspace].filter(Boolean).join(" · ")}</small></td>
    <td style={{ maxWidth: 260, whiteSpace: "normal" }}>{item.note || "—"}</td>
    <td>{shortDay(item.created_at)}</td>
    <td><select className="sm-input ax-in" aria-label={`Status for ${item.email}`} value={item.status} disabled={busy} onChange={(event) => save(event.target.value)}>{Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></td>
    <td><input className="sm-input ax-in" style={{ width: 200 }} aria-label={`Note for ${item.email}`} placeholder="Price quoted, next step…" value={note} maxLength={2000} onChange={(event) => setNote(event.target.value)} onBlur={() => { if (note !== item.admin_note) save(item.status); }} />
      {error && <small role="alert" style={{ color: "var(--sm-warning)" }}>{error}</small>}</td>
  </tr>;
}

export default function AdminSetupQuotes() {
  const [data, error, setData] = useAdminData("/admin/setup-quotes");
  const [only, setOnly] = useState("open");
  const list = (data?.requests || []).filter((item) => only === "all" || ["new", "contacted", "quoted"].includes(item.status));
  const change = (next) => setData((current) => { const requests = current.requests.map((item) => (item.id === next.id ? { ...item, ...next, workspace: item.workspace } : item));
    return { ...current, requests, open: requests.filter((item) => ["new", "contacted", "quoted"].includes(item.status)).length }; });
  const prices = Object.entries(data?.setup_prices || {});

  return <AdminLayout current="Setup quotes" title="Setup quotes" subtitle="Done-for-you setup, custom plan and upgrade requests sent from the Plans page.">
    {prices.length > 0 && <p className="ad-info"><b>Internal setup prices</b> (Free / Growth / Growth Pro, per campaign): {prices.map(([code, text]) => `${code} ${text}`).join(" · ")}. Customers only ever see “Get a quote”.</p>}
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!data && !error && <p className="ad-info"><Loader2 size={16} className="sm-spin" /> Loading requests…</p>}
    {data && <>
      <div className="ax-bar"><div role="group" aria-label="Show"><button type="button" className="ax-tab" aria-pressed={only === "open"} onClick={() => setOnly("open")}>Open · {data.open}</button>
        <button type="button" className="ax-tab" aria-pressed={only === "all"} onClick={() => setOnly("all")}>All · {data.requests.length}</button></div></div>
      <section className="ax-wide"><div className="ax-scroll"><table>
        <thead><tr><th scope="col">Person</th><th scope="col">Request</th><th scope="col">Their note</th><th scope="col">Sent</th><th scope="col">Status</th><th scope="col">Your note</th></tr></thead>
        <tbody>{list.map((item) => <Row key={item.id} item={item} onChange={change} />)}</tbody>
      </table></div>{list.length === 0 && <p className="ax-empty">{data.requests.length ? "No open request. Switch to All to see the closed ones." : "No request has been sent yet."}</p>}</section>
      <p className="ad-foot">Each request is also emailed to the SalesMars team when it is sent. The status and your note are only visible here.</p>
    </>}
  </AdminLayout>;
}
