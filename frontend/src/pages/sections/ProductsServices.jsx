import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { formatMoney } from "../../lib/currency";
import "../../styles/salesmars.css";
import "./Catalog.css";

const EMPTY = { kind: "service", name: "", description: "", sku: "", price: "", stock_quantity: 0, status: "active", timeline: "" };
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
  const enabled = ws.modules?.agency === true;
  const title = enabled ? "Projects" : "Products & services";

  const load = useCallback(async () => {
    if (!enabled) { setLoading(false); return; }
    try {
      const { data } = await api.get(`/workspaces/${ws.id}/catalog`);
      setItems(data.items || []);
      setCurrency(data.currency || ws.currency || "INR");
    } catch (error) { fail(error); }
    finally { setLoading(false); }
    api.get(`/workspaces/${ws.id}/catalog/linked`).then(({ data }) => setLinked(data.counts || {})).catch(() => {});
  }, [enabled, ws.currency, ws.id]);
  useEffect(() => { load(); }, [load]);

  const close = () => { setOpen(false); setEditing(null); setForm(EMPTY); };
  const edit = (item) => {
    setEditing(item);
    setForm({ kind: item.kind, name: item.name, description: item.description || "", sku: item.sku || "", price: item.price || "", stock_quantity: item.stock_quantity || 0, status: item.status || "active", timeline: item.details?.timeline || "" });
    setOpen(true);
  };
  const save = async (event) => {
    event.preventDefault(); setSaving(true);
    const { timeline, ...rest } = form;
    const body = { ...rest, details: { ...(editing?.details || {}), timeline: timeline.trim() } };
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
    <div className="ct-empty"><h2>The catalogue is switched off for this workspace</h2><p>Turn on the Agency module to list your products and services. Real estate workspaces use Properties instead.</p>
      <Link className="ct-btn" data-kind="primary" data-size="lg" to={`/app/w/${ws.id}/settings/workspace`}>Open workspace settings</Link></div></div>;

  return <div className="sm ct">
    <header className="ct-head"><div><h1>{title}</h1><p>Your services, linked to the leads who want them.</p></div>
      <div className="ct-head-actions"><button type="button" className="ct-btn" data-kind="primary" data-size="lg" onClick={() => setOpen(true)}>+ Add project</button></div></header>
    <p className="ct-intro">What you sell. The AI uses these to answer pricing questions and match leads to the right offer. Real estate workspaces see <b>Properties</b> here; other businesses see <b>Products & services</b>.</p>
    {loading ? <p className="ct-muted">Loading…</p> : !items.length ? <div className="ct-empty"><h2>Nothing listed yet</h2><p>Add the first product or service your team can attach to a lead.</p>
      <button type="button" className="ct-btn" data-kind="primary" data-size="lg" onClick={() => setOpen(true)}>+ Add project</button></div>
      : <div className="ct-grid">{items.map((item) => { const count = linked[item.id] || 0; return <article key={item.id} className="ct-card">
        <div className="ct-card-head"><h2>{item.name}</h2>{item.status !== "active" && <span className="ct-pill" data-tone="warn">{STATUS[item.status] || item.status}</span>}</div>
        {item.description && <p>{item.description}</p>}
        <dl><dt>Price</dt><dd>{formatMoney(item.price, currency)}</dd>
          <dt>Timeline</dt><dd>{item.details?.timeline || "—"}</dd>
          {item.kind === "product" && <><dt>Stock</dt><dd>{item.stock_quantity}{item.sku ? ` · ${item.sku}` : ""}</dd></>}
          <dt>Linked</dt><dd data-linked={count > 0 || undefined}>{count} {count === 1 ? "lead" : "leads"}</dd></dl>
        <div className="ct-card-actions"><button type="button" className="ct-btn" aria-label={`Edit ${item.name}`} onClick={() => edit(item)}>Edit</button></div>
      </article>; })}</div>}

    {open && <div className="sm ct-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <form className="ct ct-dialog" role="dialog" aria-modal="true" aria-label={editing ? "Edit project" : "Add project"} onSubmit={save}>
        <div className="ct-dialog-head"><h2>{editing ? "Edit project" : "Add project"}</h2><button type="button" className="ct-btn" onClick={close}>Close</button></div>
        <div className="ct-fields">
          <label className="sm-field ct-span">Name<input className="sm-input" required autoFocus value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label className="sm-field">Type<select className="sm-input" value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}><option value="service">Service</option><option value="product">Product</option></select></label>
          <label className="sm-field">Status<select className="sm-input" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option>{form.kind === "product" && <option value="sold_out">Sold out</option>}</select></label>
          <label className="sm-field">Price ({currency})<input className="sm-input" required type="number" min="0" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
          <label className="sm-field">Timeline<input className="sm-input" placeholder="6–8 weeks" maxLength={60} value={form.timeline} onChange={(event) => setForm({ ...form, timeline: event.target.value })} /></label>
          {form.kind === "product" && <><label className="sm-field">SKU<input className="sm-input" value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} /></label>
            <label className="sm-field">Stock quantity<input className="sm-input" type="number" min="0" step="1" value={form.stock_quantity} onChange={(event) => setForm({ ...form, stock_quantity: event.target.value })} /></label></>}
          <label className="sm-field ct-span">Description<textarea className="sm-input" rows={4} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        </div>
        <div className="ct-dialog-actions">{editing ? <button type="button" className="ct-btn" data-kind="danger" disabled={saving} onClick={remove}>Delete</button> : <span />}
          <div><button type="button" className="ct-btn" onClick={close}>Cancel</button><button type="submit" className="ct-btn" data-kind="primary" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Add project"}</button></div></div>
      </form></div>}
  </div>;
}
