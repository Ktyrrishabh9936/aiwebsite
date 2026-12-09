import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import api, { formatError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import AdminLayout from "../components/AdminLayout";
import { money } from "../lib/checkout";
import "../styles/salesmars.css";
import "./AdminPricing.css";

const EMPTY = { code: "", name: "", currency: "", symbol: "", growth: "", growth_pro: "", tax_rate: 0, tax_name: "", multiplier: 3, setup: "", countries: "", active: true };
const toForm = (region) => ({ ...EMPTY, ...region, countries: (region.countries || []).join(", ") });

function RegionForm({ region, onClose, onSaved }) {
  const [form, setForm] = useState(() => (region ? toForm(region) : EMPTY));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const fixed = region?.code === "IN" || region?.code === "ROW";
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const body = { ...form, growth: Number(form.growth), growth_pro: Number(form.growth_pro), tax_rate: Number(form.tax_rate || 0), multiplier: Number(form.multiplier || 1),
        countries: form.countries.split(/[\s,]+/).filter(Boolean) };
      delete body.builtin;
      onSaved((await api.put("/plans/admin/regions", body)).data);
    } catch (e) { setError(formatError(e.response?.data?.detail || e.message)); setBusy(false); }
  };
  const field = (key, label, props = {}) => <label className="sm-field">{label}<input className="sm-input" value={form[key]} onChange={set(key)} {...props} /></label>;
  return <div className="sm ad-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="ad-dialog" role="dialog" aria-modal="true" aria-labelledby="ad-region-title" onSubmit={submit}>
      <h2 id="ad-region-title">{region ? `Edit ${region.name}` : "Add region"}</h2>
      <div className="ad-fields">
        {field("name", "Region name", { required: true, placeholder: "Eurozone" })}
        {field("code", "Short code", { required: true, placeholder: "EU", maxLength: 3, readOnly: Boolean(region) })}
        {field("currency", "Currency code", { required: true, placeholder: "EUR", maxLength: 3 })}
        {field("symbol", "Currency symbol", { required: true, placeholder: "€", maxLength: 6 })}
        {field("growth", "Growth / month", { required: true, type: "number", min: "0", step: "any" })}
        {field("growth_pro", "Growth Pro / month", { required: true, type: "number", min: "0", step: "any" })}
        {field("tax_rate", "Tax %", { type: "number", min: "0", max: "40", step: "any" })}
        {field("tax_name", "Tax name", { placeholder: "VAT", maxLength: 12 })}
        {field("multiplier", "× India (for your reference)", { type: "number", min: "0", step: "any" })}
        {field("setup", "Setup prices (internal)", { placeholder: "Quote", maxLength: 60 })}
      </div>
      {region?.code !== "ROW" && <label className="sm-field">Countries billed in this region (two-letter codes)
        <input className="sm-input" value={form.countries} onChange={set("countries")} placeholder="DE, FR, NL, ES, IT" /></label>}
      <p className="ad-note">Setup prices are for the SalesMars team only; customers always see “Get a quote”. Add-on prices (extra leads, extra members) follow the Growth price automatically. The tax is added on top of these prices at checkout and shown on the invoice.</p>
      {!fixed && <label className="ad-check"><input type="checkbox" checked={form.active} onChange={set("active")} />Active. When switched off, these countries see Rest of world prices.</label>}
      {error && <p role="alert" className="sm-alert">{error}</p>}
      <div className="ad-actions"><button type="button" className="sm-sec" onClick={onClose}>Cancel</button><button type="submit" className="sm-pri" disabled={busy}>{busy ? <><Loader2 size={16} className="sm-spin" />Saving…</> : "Save region"}</button></div>
    </form>
  </div>;
}

export default function AdminPricing() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // a region, or "new"
  const isAdmin = user?.role === "admin";
  useEffect(() => {
    if (!isAdmin) return;
    api.get("/plans/admin/regions").then((r) => setData(r.data)).catch((e) => setError(formatError(e.response?.data?.detail || e.message)));
  }, [isAdmin]);

  return <AdminLayout current="Region pricing" title="Region pricing" subtitle="Plan prices by country. Edit a row to change what visitors there see."
    actions={<button type="button" className="al-btn" data-kind="primary" onClick={() => setEditing("new")}>+ Add region</button>}>
    <p className="ad-info">Visitors see prices for the country of their IP address. Checkout confirms the country from the <b>billing address</b>, so a VPN can’t unlock India pricing. Setup prices are internal and always shown as “Get a quote”.</p>
    {data && !data.payments_enabled && <p className="ad-info" data-tone="warn">Online payment is not switched on yet (the Dodo Payments keys and product ids are missing). Customers in every region can send an upgrade request, but cannot pay in the app.</p>}
    <p className="ad-info">These are the prices the app shows. The amount actually charged, and the tax, come from the Growth and Growth Pro products in Dodo Payments, so keep the price for each country the same there (Products › Localized pricing).</p>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!data && !error && <p className="ad-info"><Loader2 size={16} className="sm-spin" /> Loading regions…</p>}
    {data && <div className="ad-scroll"><table className="ad-table">
      <thead><tr><th scope="col">Region</th><th scope="col">Currency</th><th scope="col">× India</th><th scope="col">Growth / month</th><th scope="col">Growth Pro / month</th><th scope="col">Tax</th><th scope="col">Setup (internal)</th><th scope="col"><span className="ad-hidden">Edit</span></th></tr></thead>
      <tbody>{data.regions.map((region) => <tr key={region.code} data-off={region.active === false || undefined}>
        <th scope="row">{region.name}{region.active === false && <span className="ad-tag">Off</span>}</th>
        <td>{region.symbol.trim()} {region.currency}</td><td>{region.multiplier}×</td>
        <td>{money(region, region.growth)}</td><td>{money(region, region.growth_pro)}</td>
        <td>{region.tax_rate ? `+${region.tax_rate}% ${region.tax_name}` : "None"}</td>
        <td>{region.setup || "Quote"}</td>
        <td><button type="button" className="ad-edit" aria-label={`Edit ${region.name}`} onClick={() => setEditing(region)}>Edit</button></td>
      </tr>)}</tbody>
    </table></div>}
    <p className="ad-foot">Add-on prices (extra leads, extra members) follow the same multiplier. Non-India figures are examples for you to set.</p>
    {editing && <RegionForm region={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(next) => { setData(next); setEditing(null); }} />}
  </AdminLayout>;
}
