import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import api, { formatError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import AdminLayout from "../components/AdminLayout";
import "./AdminCoupons.css";

const PLAN_NAMES = { growth: "Growth", growth_pro: "Growth Pro" };
const EMPTY = { code: "", discount: "", months: 1, plans: "all", partner: "", max_uses: "", expires: "", countries: [], active: true };
const DURATIONS = [1, 2, 3, 6, 12];
const SYMBOLS = { INR: "₹", USD: "$", GBP: "£", EUR: "€" };
// Expiry is stored as the end of that day in UTC; show the day the admin picked, whatever their timezone.
const shortDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const discountText = (coupon) => (coupon.kind === "percent" ? `${coupon.value}% off` : `${coupon.value.toLocaleString("en-IN")} off`);
const plansText = (coupon) => (!coupon.plans?.length || coupon.plans.length === 2 ? (coupon.plans?.length ? "Growth, Growth Pro" : "All paid") : PLAN_NAMES[coupon.plans[0]]);
const durationText = (months) => (months === 1 ? "First month" : `${months} months`);
/** ₹1.9L style totals for India, plain amounts elsewhere. */
export function compactMoney(currency, amount) {
  const symbol = SYMBOLS[currency] || `${currency} `;
  if (currency === "INR" && amount >= 100000) return `${symbol}${(amount / 100000).toFixed(1).replace(/\.0$/, "")}L`;
  if (amount >= 1000) return `${symbol}${(amount / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return `${symbol}${amount.toLocaleString()}`;
}
const toForm = (coupon) => ({ code: coupon.code, discount: coupon.kind === "percent" ? `${coupon.value}%` : String(coupon.value), months: coupon.months || 1,
  plans: coupon.plans?.length === 1 ? coupon.plans[0] : "all", partner: coupon.partner || "", max_uses: coupon.max_uses || "", expires: coupon.expires_at ? coupon.expires_at.slice(0, 10) : "",
  countries: coupon.countries || [], active: coupon.active !== false });

function exportCsv(coupons) {
  const rows = [["Code", "Discount", "Plans", "Duration", "Source", "Used", "Max uses", "Expires", "Regions", "Status"],
    ...coupons.map((c) => [c.code, discountText(c), plansText(c), durationText(c.months || 1), c.partner || "SalesMars offer", c.used || 0, c.max_uses || "", c.expires_at ? c.expires_at.slice(0, 10) : "", (c.countries || []).join(" ") || "All", c.status])];
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = "salesmars-coupons.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

export default function AdminCoupons() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [regions, setRegions] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const isAdmin = user?.role === "admin";

  const load = useCallback(() => api.get("/plans/admin/coupons").then((r) => setData(r.data)).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), []);
  useEffect(() => {
    if (!isAdmin) return;
    load();
    api.get("/plans/admin/regions").then((r) => setRegions(r.data.regions.filter((region) => region.active !== false))).catch(() => {});
  }, [isAdmin, load]);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const toggleRegion = (code) => setForm((current) => ({ ...current, countries: current.countries.includes(code) ? current.countries.filter((c) => c !== code) : [...current.countries, code] }));
  const edit = (coupon) => { setEditing(coupon.code); setForm(toForm(coupon)); setError(""); setNotice(""); };
  const reset = () => { setEditing(""); setForm(EMPTY); };
  const submit = async (event) => {
    event.preventDefault();
    const text = form.discount.trim();
    const value = Number(text.replace(/[^0-9.]/g, ""));
    if (!value) { setError("Enter the discount, for example 30% or 500"); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      await api.put("/plans/admin/coupons", {
        code: form.code, kind: text.endsWith("%") ? "percent" : "fixed", value, months: Number(form.months), plans: form.plans === "all" ? [] : [form.plans],
        partner: form.partner, max_uses: form.max_uses ? Number(form.max_uses) : null, expires_at: form.expires ? `${form.expires}T23:59:59+00:00` : null, countries: form.countries, active: form.active });
      setNotice(`${form.code.toUpperCase()} is ${editing ? "updated" : "live"}. It applies at checkout from now.`);
      reset(); await load();
    } catch (e) { setError(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(false); }
  };

  const stats = data?.stats;
  const given = Object.entries(stats?.discount_given || {});
  return <AdminLayout current="Coupons & offers" title="Coupons & offers" subtitle="Partner codes and SalesMars offers. Changes apply at checkout immediately."
    actions={<button type="button" className="al-btn" disabled={!data?.coupons.length} onClick={() => exportCsv(data.coupons)}>Export</button>}>
    <div className="ac-stats">
      <div><p>ACTIVE CODES</p><p>{stats ? stats.active : "…"}</p></div>
      <div><p>REDEMPTIONS THIS MONTH</p><p>{stats ? stats.redemptions_this_month : "…"}</p></div>
      <div><p>PARTNER SIGNUPS</p><p>{stats ? stats.partner_signups : "…"}</p></div>
      <div><p>DISCOUNT GIVEN</p><p>{!stats ? "…" : given.length ? given.map(([currency, amount]) => compactMoney(currency, amount)).join(" · ") : "₹0"}</p></div>
    </div>
    <div className="ac-split">
      <section className="ac-list" aria-label="Coupons"><div className="ac-scroll"><table>
        <thead><tr><th scope="col">Code</th><th scope="col">Discount</th><th scope="col">Plans</th><th scope="col">Duration</th><th scope="col">Source</th><th scope="col">Used</th><th scope="col">Expires</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {data?.coupons.map((coupon) => <tr key={coupon.code} data-on={editing === coupon.code || undefined}>
            <td><button type="button" className="ac-code" onClick={() => edit(coupon)} aria-label={`Edit ${coupon.code}`}>{coupon.code}</button></td>
            <td>{discountText(coupon)}</td><td data-muted>{plansText(coupon)}</td><td data-muted>{durationText(coupon.months || 1)}</td>
            <td>{coupon.partner ? `${coupon.partner} (partner)` : "SalesMars offer"}{coupon.countries?.length > 0 && <span className="ac-regions"> · {coupon.countries.join(", ")}</span>}</td>
            <td data-num>{coupon.used || 0}{coupon.max_uses ? ` / ${coupon.max_uses}` : ""}</td><td data-muted>{coupon.expires_at ? shortDate(coupon.expires_at) : "—"}</td>
            <td><span className="ac-pill" data-status={coupon.status}>{coupon.status === "active" ? "Active" : coupon.status === "off" ? "Off" : "Ended"}</span></td>
          </tr>)}
          {data && data.coupons.length === 0 && <tr><td colSpan={8} data-muted>No coupons yet. Create the first one on the right.</td></tr>}
          {!data && <tr><td colSpan={8} data-muted>{error || "Loading coupons…"}</td></tr>}
        </tbody>
      </table></div></section>

      <form className="ac-new" aria-label={editing ? "Edit coupon" : "New coupon"} onSubmit={submit}>
        <h2>{editing ? `Edit ${editing}` : "New coupon"}</h2>
        <label className="sm-field">Code<input className="sm-input ac-upper" value={form.code} onChange={set("code")} placeholder="AGENCY30" maxLength={40} readOnly={Boolean(editing)} required /></label>
        <div className="ac-two">
          <label className="sm-field">Discount<input className="sm-input" value={form.discount} onChange={set("discount")} placeholder="30%" required /></label>
          <label className="sm-field">For how long<select className="sm-input" value={form.months} onChange={set("months")}>{DURATIONS.map((months) => <option key={months} value={months}>{durationText(months)}</option>)}</select></label>
        </div>
        <label className="sm-field">Plans<select className="sm-input" value={form.plans} onChange={set("plans")}><option value="all">Growth, Growth Pro</option><option value="growth">Growth</option><option value="growth_pro">Growth Pro</option></select></label>
        <label className="sm-field">Partner (tracks their users)<input className="sm-input" value={form.partner} onChange={set("partner")} placeholder="None — SalesMars offer" maxLength={120} /></label>
        <div className="ac-two">
          <label className="sm-field">Max uses<input className="sm-input" type="number" min="1" value={form.max_uses} onChange={set("max_uses")} placeholder="No limit" /></label>
          <label className="sm-field">Expires<input className="sm-input" type="date" value={form.expires} onChange={set("expires")} /></label>
        </div>
        <fieldset className="ac-countries"><legend>Countries</legend>
          <label><input type="checkbox" checked={form.countries.length === 0} onChange={() => setForm((current) => ({ ...current, countries: [] }))} />All</label>
          {regions.map((region) => <label key={region.code}><input type="checkbox" checked={form.countries.includes(region.code)} onChange={() => toggleRegion(region.code)} />{region.name}</label>)}
        </fieldset>
        <p className="ac-hint">Write the discount as a percentage (30%) or a fixed amount (500). A fixed amount is taken in the customer’s own currency, so use a percentage for codes that work in several countries.</p>
        {editing && <label className="ac-check"><input type="checkbox" checked={form.active} onChange={set("active")} />Active. Switch off to stop new uses; customers already using it keep their months.</label>}
        {error && data && <p role="alert" className="sm-alert">{error}</p>}
        {notice && <p role="status" className="ac-ok">{notice}</p>}
        <button type="submit" className="al-btn" data-kind="primary" disabled={busy}>{busy ? <><Loader2 size={16} className="sm-spin" />Saving…</> : editing ? "Save coupon" : "Create coupon"}</button>
        {editing && <button type="button" className="al-btn" onClick={reset}>Cancel</button>}
      </form>
    </div>
  </AdminLayout>;
}
