import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { formatMoney } from "../../lib/currency";
import "../../styles/salesmars.css";
import "./Catalog.css";
import { Rows } from "../../components/Skeleton";

const EMPTY = { kind: "service", name: "", description: "", sku: "", price: "", price_max: "", price_period: "", stock_quantity: 0, status: "active", timeline: "" };
const PERIODS = [["", "One-time"], ["month", "Per month"], ["quarter", "Per quarter"], ["year", "Per year"], ["hour", "Per hour"], ["day", "Per day"]];

/** Short money as the board writes it: 180000 -> ₹1.8L, 15000 -> ₹15K. */
export function shortMoney(value, currency = "INR") {
  const amount = Number(value || 0);
  const trim = (number) => String(Math.round(number * 10) / 10);
  if (currency === "INR") {
    if (amount >= 1e7) return `₹${trim(amount / 1e7)}Cr`;
    if (amount >= 1e5) return `₹${trim(amount / 1e5)}L`;
    if (amount >= 1e3) return `₹${trim(amount / 1e3)}K`;
    return `₹${trim(amount)}`;
  }
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(amount); }
  catch { return formatMoney(amount, currency); }
}
/** "₹1.8L – ₹3L" for a range, "₹15K / month" for a repeating price. */
export function priceText(item, currency) {
  const top = Number(item.details?.price_max || 0);
  const range = top > Number(item.price || 0) ? `${shortMoney(item.price, currency)} – ${shortMoney(top, currency)}` : shortMoney(item.price, currency);
  return item.details?.price_period ? `${range} / ${item.details.price_period}` : range;
}
const fail = (error) => toast.error(formatError(error.response?.data?.detail || error.message));
const STATUS = { active: "Active", inactive: "Inactive", sold_out: "Sold out" };

/** Projects (agency) or Products & services: what the workspace sells, linked to the leads who want it. */
export default function ProductsServices() {
  const { ws } = useOutletContext();
  const [items, setItems] = useState([]);
  const [linked, setLinked] = useState({});
  const [currency, setCurrency] = useState(ws.currency || "INR");
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const agency = ws.modules?.agency === true;
  // Agencies list projects; a business that is neither an agency nor real estate lists products and services.
  const enabled = agency || !ws.modules?.real_estate;
  const title = agency ? "Projects" : "Products & services";
  const noun = agency ? "project" : "item";

  const load = useCallback(async () => {
    if (!enabled) { setLoading(false); return; }
    try {
      // The list and the linked counts are asked for together; the last list shows while they load.
      const list = cachedGet(`/workspaces/${ws.id}/catalog`, undefined, (data) => {
        setItems(data.items || []);
        setCurrency(data.currency || ws.currency || "INR");
        setLoading(false);
      });
      cachedGet(`/workspaces/${ws.id}/catalog/linked`, undefined, (data) => setLinked(data.counts || {})).catch(() => {});
      await list;
    } catch (error) { fail(error); }
    finally { setLoading(false); }
  }, [enabled, ws.currency, ws.id]);
  useEffect(() => { load(); }, [load]);

  const close = () => { setOpen(false); setEditing(null); setForm(EMPTY); };
  const edit = (item) => {
    setEditing(item);
    setForm({ kind: item.kind, name: item.name, description: item.description || "", sku: item.sku || "", price: item.price || "", price_max: item.details?.price_max || "", price_period: item.details?.price_period || "", stock_quantity: item.stock_quantity || 0, status: item.status || "active", timeline: item.details?.timeline || "" });
    setOpen(true);
  };
  const save = async (event) => {
    event.preventDefault(); setSaving(true);
    const { timeline, price_max, price_period, ...rest } = form;
    const body = { ...rest, details: { ...(editing?.details || {}), timeline: timeline.trim(), price_max: String(price_max || "").trim(), price_period } };
    try {
      if (editing) await api.patch(`/workspaces/${ws.id}/catalog/${editing.id}`, body);
      else await api.post(`/workspaces/${ws.id}/catalog`, body);
      toast.success(editing ? "Saved" : "Added"); close(); await load();
    } catch (error) { fail(error); }
    finally { setSaving(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${editing.name}?`)) return;
    setSaving(true);
    try { await api.delete(`/workspaces/${ws.id}/catalog/${editing.id}`); setItems((current) => current.filter((row) => row.id !== editing.id)); close(); }
    catch (error) { fail(error); }
    finally { setSaving(false); }
  };

  if (!enabled) return <div className="sm ct"><header className="ct-head"><div><h1>{title}</h1><p>What you sell, linked to the leads who want it.</p></div></header>
    <div className="ct-empty"><h2>This workspace lists properties</h2><p>Real estate workspaces keep their projects and flats under Properties. Turn on Agency under Settings › Workspace › Business type if you also sell services.</p>
      <Link className="ct-btn" data-kind="primary" data-size="lg" to={`/app/w/${ws.id}/properties`}>Open Properties</Link>
      <Link className="ct-btn" to={`/app/w/${ws.id}/settings/workspace`}>Workspace settings</Link></div></div>;

  return <div className="sm ct">
    <header className="ct-head"><div><h1>{title}</h1><p>{agency ? "Your services, linked to the leads who want them." : "Your products and services, linked to the leads who want them."}</p></div>
      <div className="ct-head-actions"><button type="button" className="ct-btn" data-kind="primary" data-size="lg" onClick={() => setOpen(true)}>+ Add {noun}</button></div></header>
    <p className="ct-intro">What you sell. You link these to leads, the AI Manager chat can read and update them, and the sales strategy is built from them. The calling agent does not read this list: it speaks from your business brain and qualification profile. Real estate workspaces see <b>Properties</b> here; other businesses see <b>Products & services</b>.</p>
    {loading ? <div className="sk-stack" role="status" aria-label="Loading"><div className="sk-card"><Rows count={4} rowHeight={60} avatar={false} /></div></div> : !items.length ? <div className="ct-empty"><h2>Nothing listed yet</h2><p>Add the first product or service your team can attach to a lead.</p>
      <button type="button" className="ct-btn" data-kind="primary" data-size="lg" onClick={() => setOpen(true)}>+ Add {noun}</button></div>
      : <div className="ct-grid">{items.map((item) => { const count = linked[item.id] || 0; return <article key={item.id} className="ct-card">
        <div className="ct-card-head"><h2>{item.name}</h2>{item.status !== "active" && <span className="ct-pill" data-tone="warn">{STATUS[item.status] || item.status}</span>}</div>
        {item.description && <p>{item.description}</p>}
        <dl><dt>Price</dt><dd title={formatMoney(item.price, currency)}>{priceText(item, currency)}</dd>
          <dt>Timeline</dt><dd>{item.details?.timeline || "—"}</dd>
          {item.kind === "product" && <><dt>Stock</dt><dd>{item.stock_quantity}{item.sku ? ` · ${item.sku}` : ""}</dd></>}
          <dt>Linked</dt><dd data-linked={count > 0 || undefined}>{count} {count === 1 ? "lead" : "leads"}</dd></dl>
        <div className="ct-card-actions"><button type="button" className="ct-btn" aria-label={`Edit ${item.name}`} onClick={() => edit(item)}>Edit</button></div>
      </article>; })}</div>}

    {open && <div className="sm ct-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <form className="ct ct-dialog" role="dialog" aria-modal="true" aria-label={editing ? `Edit ${noun}` : `Add ${noun}`} onSubmit={save}>
        <div className="ct-dialog-head"><h2>{editing ? `Edit ${noun}` : `Add ${noun}`}</h2><button type="button" className="ct-btn" onClick={close}>Close</button></div>
        <div className="ct-fields">
          <label className="sm-field ct-span">Name<input className="sm-input" required autoFocus value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label className="sm-field">Type<select className="sm-input" value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}><option value="service">Service</option><option value="product">Product</option></select></label>
          <label className="sm-field">Status<select className="sm-input" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option>{form.kind === "product" && <option value="sold_out">Sold out</option>}</select></label>
          <label className="sm-field">Price from ({currency})<input className="sm-input" required type="number" min="0" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
          <label className="sm-field">Price up to <span className="sm-field-hint">optional, for a range</span><input className="sm-input" type="number" min="0" step="0.01" value={form.price_max} onChange={(event) => setForm({ ...form, price_max: event.target.value })} /></label>
          <label className="sm-field">Charged<select className="sm-input" aria-label="Charged" value={form.price_period} onChange={(event) => setForm({ ...form, price_period: event.target.value })}>{PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="sm-field">Timeline<input className="sm-input" placeholder="6–8 weeks" maxLength={60} value={form.timeline} onChange={(event) => setForm({ ...form, timeline: event.target.value })} /></label>
          {form.kind === "product" && <><label className="sm-field">SKU<input className="sm-input" value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} /></label>
            <label className="sm-field">Stock quantity<input className="sm-input" type="number" min="0" step="1" value={form.stock_quantity} onChange={(event) => setForm({ ...form, stock_quantity: event.target.value })} /></label></>}
          <label className="sm-field ct-span">Description<textarea className="sm-input" rows={4} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        </div>
        <div className="ct-dialog-actions">{editing ? <button type="button" className="ct-btn" data-kind="danger" disabled={saving} onClick={remove}>Delete</button> : <span />}
          <div><button type="button" className="ct-btn" onClick={close}>Cancel</button><button type="submit" className="ct-btn" data-kind="primary" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : `Add ${noun}`}</button></div></div>
      </form></div>}
  </div>;
}
