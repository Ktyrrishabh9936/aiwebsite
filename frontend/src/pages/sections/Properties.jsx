import { useCallback, useEffect, useMemo, useState } from "react";
import { Building2, ChevronLeft, ChevronRight, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Link, useOutletContext } from "react-router-dom";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { formatMoney } from "../../lib/currency";
import { shortMoney } from "./ProductsServices";
import PropertyUnits from "../../components/PropertyUnits";
import "../../styles/salesmars.css";
import "./Catalog.css";
import { Card } from "../../components/Skeleton";

const SUBTYPES = {
  residential: ["Apartment", "Villa", "Farmhouse", "Independent House", "Plot", "Other"],
  commercial: ["Office", "Shop", "Showroom", "Mall / Retail Space", "Warehouse", "Commercial Building", "Other"],
  land: ["Residential Plot", "Commercial Plot", "Agricultural Land", "Industrial Land", "Other Land"],
  industrial: ["Warehouse", "Factory", "Industrial Plot", "Industrial Shed", "Other"],
  other: ["Custom Property"],
};
const CATEGORIES = [["residential", "Residential"], ["commercial", "Commercial"], ["land", "Land / plots"], ["industrial", "Industrial"], ["other", "Other"]];
const STEPS = ["Project details", "Property type", "Inventory"];
const EMPTY = {
  user_role: "developer", inventory_source: "own_inventory", container_kind: "project",
  category: "residential", subtype: "Apartment", structure: "tower", name: "", location: "",
  price: "", status: "available", inventory_owner: "", attributes: {},
  inventory_setup: { mode: "unit_mix", unit_mix: [{ tower: "Tower A", bhk: "2 BHK", count: "", start_number: "", price_min: "", price_max: "" }], total_units: 0 },
};

const isApartmentProject = (form) => form.category === "residential" && form.subtype === "Apartment" && form.container_kind === "project";
const positiveCount = (value) => /^\d+$/.test(String(value)) && Number(value) > 0 && Number(value) <= 5000;
const validPrice = (value) => /^\d+(\.\d{1,2})?$/.test(String(value));
const validMix = (rows, projectPrice) => rows.length > 0 && rows.every((row) => row.tower.trim() && row.bhk.trim() && positiveCount(row.count) &&
  /^[A-Za-z0-9_-]*\d+$/.test(row.start_number || "") && validPrice(row.price_min || projectPrice) &&
  (!row.price_max || (validPrice(row.price_max) && Number(row.price_max) >= Number(row.price_min || projectPrice)))) &&
  rows.every((row) => positiveCount(row.number_step ?? 1) && Number(row.number_step ?? 1) <= 1000) &&
  rows.length <= 100 && rows.reduce((sum, row) => sum + Number(row.count || 0), 0) <= 5000;

export default function Properties() {
  const { ws } = useOutletContext();
  const [properties, setProperties] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currency, setCurrency] = useState(ws.currency || "INR");
  const [linked, setLinked] = useState({});
  const enabled = ws.modules?.real_estate !== false;

  const load = useCallback(async () => {
    if (!enabled) { setLoading(false); return; }
    try {
      // The project list and the linked counts are asked for together; the last list shows while they load.
      const list = cachedGet(`/workspaces/${ws.id}/properties`, { params: { search } }, (data) => {
        setProperties(data.items || []);
        setCurrency(data.currency || ws.currency || "INR");
        setLoading(false);
      });
      cachedGet(`/workspaces/${ws.id}/catalog/linked-properties`, undefined, (data) => setLinked(data?.counts || {})).catch(() => {});
      await list;
    } catch (error) { toast.error(formatError(error.response?.data?.detail)); }
    finally { setLoading(false); }
  }, [enabled, search, ws.currency, ws.id]);

  useEffect(() => { load(); }, [load]);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const setAttribute = (key, value) => setForm((current) => ({ ...current, attributes: { ...current.attributes, [key]: value } }));
  const setCategory = (category) => setForm((current) => {
    const subtype = SUBTYPES[category][0];
    const container_kind = category === "land" ? "land" : subtype === "Apartment" ? "project" : "individual";
    return { ...current, category, subtype, container_kind, structure: subtype === "Apartment" ? "tower" : category === "land" ? "plot" : container_kind === "project" ? "multiple" : "single" };
  });
  const setSubtype = (subtype) => setForm((current) => {
    const container_kind = subtype === "Apartment" ? "project" : current.category === "land" ? "land" : "individual";
    return { ...current, subtype, container_kind, structure: subtype === "Apartment" ? "tower" : current.category === "land" ? "plot" : container_kind === "project" ? "multiple" : "single" };
  });
  const setContainer = (container_kind) => setForm((current) => ({ ...current, container_kind, structure: container_kind === "project" ? current.subtype === "Apartment" ? "tower" : "multiple" : container_kind === "land" ? "plot" : "single" }));
  const setInventory = (key, value) => setForm((current) => ({ ...current, inventory_setup: { ...current.inventory_setup, [key]: value } }));
  const setMixRow = (index, key, value) => setForm((current) => ({
    ...current,
    inventory_setup: { ...current.inventory_setup, unit_mix: current.inventory_setup.unit_mix.map((row, rowIndex) => rowIndex === index ? { ...row, [key]: value } : row) },
  }));
  const addMixRow = () => setForm((current) => ({
    ...current,
    inventory_setup: { ...current.inventory_setup, unit_mix: [...current.inventory_setup.unit_mix, { tower: current.inventory_setup.unit_mix.at(-1)?.tower || "Tower A", bhk: "1 BHK", count: "", start_number: "", price_min: "", price_max: "" }] },
  }));
  const removeMixRow = (index) => setForm((current) => ({
    ...current,
    inventory_setup: { ...current.inventory_setup, unit_mix: current.inventory_setup.unit_mix.length > 1 ? current.inventory_setup.unit_mix.filter((_, rowIndex) => rowIndex !== index) : current.inventory_setup.unit_mix },
  }));
  const startNew = () => { setEditingId(null); setForm(EMPTY); setStep(0); setOpen(true); };
  const startEdit = (property) => {
    const setup = property.inventory_setup || {};
    setEditingId(property.id);
    setForm({ ...EMPTY, ...property, inventory_setup: {
      ...EMPTY.inventory_setup, ...setup,
      unit_mix: setup.unit_mix?.length ? setup.unit_mix : [{ tower: "Tower A", bhk: "2 BHK", count: "", start_number: "", price_min: "", price_max: "" }],
    } });
    setStep(0);
    setOpen(true);
  };
  const close = () => { setOpen(false); setEditingId(null); setStep(0); setForm(EMPTY); };
  const apartment = isApartmentProject(form);
  const totalUnits = useMemo(() => apartment
    ? form.inventory_setup.unit_mix.reduce((sum, row) => sum + (Number(row.count) || 0), 0)
    : Number(form.inventory_setup.total_units) || 0, [apartment, form.inventory_setup]);
  const canContinue = step === 0 ? Boolean(form.name.trim() && form.location.trim()) :
    step === 1 ? Boolean(form.category && form.subtype) : apartment ? validMix(form.inventory_setup.unit_mix, form.price) : positiveCount(form.inventory_setup.total_units);

  const create = async (event) => {
    event.preventDefault();
    if (step < 2) { if (canContinue) setStep(step + 1); return; }
    if (!canContinue || saving) return;
    setSaving(true);
    const previousSetup = { ...form.inventory_setup };
    delete previousSetup.unit_mix;
    const inventory_setup = apartment
      ? { mode: "unit_mix", unit_mix: form.inventory_setup.unit_mix.map((row) => ({
          tower: row.tower.trim(), bhk: row.bhk.trim(), count: Number(row.count),
          start_number: row.start_number.trim(), price_min: row.price_min || form.price, price_max: row.price_max || row.price_min || form.price,
          number_step: Number(row.number_step ?? 1),
        })), total_units: totalUnits }
      : { ...previousSetup, mode: previousSetup.mode === "unit_mix" ? "manual" : previousSetup.mode || "manual", total_units: totalUnits };
    try {
      if (editingId) await api.patch(`/workspaces/${ws.id}/properties/${editingId}`, { ...form, inventory_setup });
      else await api.post(`/workspaces/${ws.id}/properties`, { ...form, inventory_setup });
      toast.success(editingId ? "Property updated" : "Property added");
      close();
      load();
    } catch (error) { toast.error(formatError(error.response?.data?.detail)); }
    finally { setSaving(false); }
  };
  const remove = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api.delete(`/workspaces/${ws.id}/properties/${deleteTarget.id}`);
      setProperties((items) => items.filter((item) => item.id !== deleteTarget.id));
      if (selectedProperty?.id === deleteTarget.id) setSelectedProperty(null);
      toast.success(`${deleteTarget.name} deleted`);
      setDeleteTarget(null);
      setDeleteError("");
    } catch (error) { setDeleteError(formatError(error.response?.data?.detail)); }
    finally { setDeleting(false); }
  };
  const generate = async (property) => {
    try {
      const { data } = await api.post(`/workspaces/${ws.id}/properties/${property.id}/generate-units`);
      toast.success(`${data.generated_units} units ready to manage`);
      await load();
      setSelectedProperty(property);
    } catch (error) { toast.error(formatError(error.response?.data?.detail)); }
  };

  if (!enabled) return <div className="sm ct"><div className="ct-empty"><Building2 className="hidden" /><h1>Properties is not active</h1><p className="ct-muted">Turn on Real Estate under Settings › Workspace › Business type to manage projects, towers and units.</p><Link to={`/app/w/${ws.id}/settings/workspace`} className="ct-btn ct-pri ct-lg">Open settings</Link></div></div>;
  return <div className="sm ct">
    {!selectedProperty && <><header className="ct-head"><div><div className="hidden"><Building2 className="w-4 h-4" /> Property management</div><h1 className="ct-title">Properties</h1><p className="ct-sub">Your inventory, linked to the leads who want it.</p></div><button onClick={startNew} className="ct-btn ct-pri ct-lg"><Plus className="w-4 h-4" /> Add property</button></header>
    <p className="ct-intro">What you sell. The AI uses these to answer pricing questions and match leads to the right offer. Open a property to manage its units and plan.</p>
    <div className="ct-searchbox"><Search size={16} aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search properties" placeholder="Search properties or locations" className="sm-input" /></div>
    {loading ? <div className="ct-grid ct-grid-2" role="status" aria-label="Loading properties"><Card height={220} lines={4} /><Card height={220} lines={4} /></div> : properties.length === 0 ? <EmptyState onAdd={startNew} /> : <div className="ct-grid ct-grid-2">{properties.map((property) => <PropertyCard key={property.id} property={property} currency={currency} linked={linked[property.id] || 0} onEdit={startEdit} onManage={setSelectedProperty} onGenerate={generate} onDelete={(item) => { setDeleteError(""); setDeleteTarget(item); }} />)}</div>}</>}
    {selectedProperty && <PropertyUnits wsId={ws.id} property={selectedProperty} onClose={() => setSelectedProperty(null)} />}
    {deleteTarget && <div className="sm ct-veil" role="dialog" aria-modal="true" aria-label="Delete property"><div className="ct ct-dialog"><h2>Delete {deleteTarget.name}?</h2><p className="ct-muted">This removes the project and its {deleteTarget.generated_units || 0} generated {deleteTarget.category === "land" ? "blocks" : deleteTarget.subtype === "Apartment" ? "flats" : "units"}. Units linked to leads or with sale history are protected.</p>{deleteError && <p role="alert" className="sm-alert">{deleteError}</p>}<div className="ct-dialog-actions"><span /><div><button type="button" onClick={() => setDeleteTarget(null)} disabled={deleting} className="ct-btn">Cancel</button><button onClick={remove} disabled={deleting} className="ct-btn ct-danger">{deleting ? "Deleting..." : `Delete project and ${deleteTarget.category === "land" ? "blocks" : deleteTarget.subtype === "Apartment" ? "flats" : "units"}`}</button></div></div></div></div>}
    {open && <div className="sm ct-veil" role="dialog" aria-modal="true" aria-label={editingId ? "Edit property" : "Add property"}><form onSubmit={create} className="ct ct-dialog ct-dialog-wide">
      <div className="ct-dialog-head"><div><div className="ct-eyebrow">{editingId ? "Edit" : "Add"} property · Step {step + 1} of 3</div><h2>{STEPS[step]}</h2></div><button type="button" onClick={close} className="ct-btn">Close</button></div>
      <div className="ct-steps">{STEPS.map((label, index) => <span key={label} data-on={index === step || undefined}>{index + 1}. {label}</span>)}</div>
      {step === 0 && <section className="ct-stack"><p className="ct-muted">Add the building or project once. Flats can be entered together in the inventory step.</p><div className="ct-fields"><Field label="Apartment / project name" value={form.name} onChange={(value) => set("name", value)} required /><Field label="Location" value={form.location} onChange={(value) => set("location", value)} required /><Field label="Builder / owner" value={form.inventory_owner} onChange={(value) => set("inventory_owner", value)} /><Field label="Starting price (optional)" value={form.price} onChange={(value) => set("price", value)} /></div><label className="sm-field">Inventory source<select value={form.inventory_source} onChange={(event) => set("inventory_source", event.target.value)} className="sm-input"><option value="own_inventory">My inventory</option><option value="builder_inventory">Builder inventory</option><option value="third_party">Third party inventory</option><option value="existing_inventory">Assigned inventory</option></select></label></section>}
      {step === 1 && <section className="ct-stack"><p className="ct-muted">Choose the property type. Apartment projects use tower-wise flat counts automatically.</p><div className="ct-fields"><SelectField label="Category" value={form.category} onChange={setCategory} options={CATEGORIES} /><SelectField label="Property type" value={form.subtype} onChange={setSubtype} options={SUBTYPES[form.category].map((type) => [type, type])} /></div>{form.subtype !== "Apartment" && form.category !== "land" && <SelectField label="Listing type" value={form.container_kind} onChange={setContainer} options={[["individual", "Individual property"], ["project", "Project with multiple units"]]} />}{apartment && <div className="ct-note">One apartment project can contain multiple towers and BHK types.</div>}</section>}
      {step === 2 && (apartment ? <section className="ct-stack">
        <div><h3>Flats by tower and BHK</h3><p className="ct-muted">One row generates numbered flats with the chosen price range. You can edit any flat afterward.</p></div>
        {form.inventory_setup.unit_mix.map((row, index) => <div key={index} className="ct-group">
          <div className="ct-group-head"><strong>Flat group {index + 1}</strong><button type="button" title={form.inventory_setup.unit_mix.length === 1 ? "Delete the project to remove its last group" : "Remove this flat group"} aria-label={`Remove inventory row ${index + 1}`} disabled={form.inventory_setup.unit_mix.length === 1} onClick={() => removeMixRow(index)} className="ct-btn ct-icon"><Trash2 className="w-4 h-4" /></button></div>
          <div className="ct-fields" data-three>
            <Field label="Tower / block" value={row.tower} onChange={(value) => setMixRow(index, "tower", value)} required />
            <SelectField label="Flat type" value={row.bhk} onChange={(value) => setMixRow(index, "bhk", value)} options={["Studio", "1 BHK", "2 BHK", "3 BHK", "4 BHK", "5+ BHK"].map((type) => [type, type])} />
            <NumberField label="Number of flats" value={row.count} onChange={(value) => setMixRow(index, "count", value)} />
            <Field label="First flat number" value={row.start_number || ""} onChange={(value) => setMixRow(index, "start_number", value)} required />
            <NumberField label="Number increment" value={row.number_step ?? 1} onChange={(value) => setMixRow(index, "number_step", value)} />
            <Field label={`Price from (${currency})`} value={row.price_min || ""} onChange={(value) => setMixRow(index, "price_min", value)} />
            <Field label={`Price up to (${currency})`} value={row.price_max || ""} onChange={(value) => setMixRow(index, "price_max", value)} />
          </div><p className="ct-muted">Start 101, increment 1: 101, 102, 103. Increment 100: 101, 201, 301. Prefixes such as A-101 are supported. Each flat starts at the minimum asking price; edit it in Manage flats.</p>
        </div>)}
        <button type="button" onClick={addMixRow} className="ct-btn"><Plus className="w-4 h-4" /> Add another tower or BHK</button>
        <div className="ct-note"><b>Total: {totalUnits} flats</b></div>
        {!validMix(form.inventory_setup.unit_mix, form.price) && <p className="ct-muted">Each row needs a tower, flat type, count, first number and price. Maximum 5,000 flats and 100 groups. Flat number ranges within a tower cannot overlap.</p>}
      </section> : <section className="ct-stack"><h3>How many {form.category === "land" ? "blocks" : "units"} are in this property?</h3><p className="ct-muted">Each {form.category === "land" ? "block" : "unit"} will have its own availability and place in the plan view. Up to 5,000 units.</p>{form.category === "land" && <p className="ct-muted">The starting price is used for each block. The site area describes the whole site.</p>}<div className="ct-fields"><NumberField label={form.category === "land" ? "Number of blocks" : "Total units"} value={form.inventory_setup.total_units || ""} onChange={(value) => setInventory("total_units", value)} />{form.category === "land" && <label className="sm-field"><span>Site area (sq ft, optional)</span><input type="number" min="0" step="0.01" value={form.attributes?.area_sqft || ""} onChange={(event) => setAttribute("area_sqft", event.target.value)} className="sm-input" /></label>}</div></section>)}
      <div className="ct-foot"><button type="button" onClick={() => setStep((current) => Math.max(0, current - 1))} disabled={step === 0} className="ct-btn ct-lg"><ChevronLeft className="w-4 h-4" /> Back</button>{step < 2 ? <button type="button" onClick={() => setStep((current) => current + 1)} disabled={!canContinue} className="ct-btn ct-pri ct-lg">Continue <ChevronRight className="w-4 h-4" /></button> : <button type="submit" disabled={!canContinue || saving} className="ct-btn ct-pri ct-lg">{saving && <Loader2 className="w-4 h-4 animate-spin" />} {editingId ? "Save changes" : "Create property"}</button>}</div>
    </form></div>}
  </div>;
}

function Field({ label, value, onChange, required }) { return <label className="sm-field"><span>{label}</span><input required={required} value={value} onChange={(event) => onChange(event.target.value)} className="sm-input" /></label>; }
function NumberField({ label, value, onChange }) { return <label className="sm-field"><span>{label}</span><input type="number" min="1" max="100000" step="1" value={value} onChange={(event) => onChange(event.target.value)} className="sm-input" /></label>; }
function SelectField({ label, value, onChange, options }) { return <label className="sm-field"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className="sm-input">{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>; }
function EmptyState({ onAdd }) { return <div className="ct-empty"><Building2 className="hidden" /><h2>No properties yet</h2><p className="ct-muted">Add a project, individual property, or land parcel to begin.</p><button onClick={onAdd} className="ct-btn ct-pri ct-lg"><Plus className="w-4 h-4" /> Add property</button></div>; }
function PropertyCard({ property, currency, linked = 0, onEdit, onManage, onGenerate, onDelete }) {
  const numericPrice = Number(String(property.price || "").replaceAll(",", ""));
  const unitMix = property.inventory_setup?.unit_mix || [];
  const generatedUnits = property.generated_units || 0;
  const plannedUnits = property.inventory_setup?.total_units || 0;
  const numbered = unitMix.length > 0 && unitMix.every((row) => row.start_number);
  const allGenerated = generatedUnits >= plannedUnits;
  const towers = new Set(unitMix.map((row) => row.tower)).size;
  const unitNoun = property.subtype === "Apartment" ? "flats" : property.category === "land" ? "blocks" : "units";
  const action = generatedUnits > 0 && allGenerated ? "View inventory" : numbered || (!unitMix.length && plannedUnits > 0) ? `Generate ${plannedUnits} ${unitNoun}` : "Set flat numbers & prices";
  const openInventory = () => generatedUnits > 0 && allGenerated ? onManage(property) : numbered || (!unitMix.length && plannedUnits > 0) ? onGenerate(property) : onEdit(property);
  return <article className="ct-card">
    <div className="ct-card-head"><div><h2>{property.name}</h2><p className="ct-muted">{property.location || "Location not set"}</p></div><span className="ct-pill" data-tone={property.status === "available" ? "ok" : undefined}>{property.status}</span></div>
    <dl><dt>Type</dt><dd>{property.subtype || property.category}</dd>
      {property.price && Number.isFinite(numericPrice) && <><dt>Price</dt><dd title={formatMoney(numericPrice, currency)}>From {shortMoney(numericPrice, currency)}</dd></>}
      {plannedUnits > 0 && <><dt>Inventory</dt><dd>{generatedUnits} of {plannedUnits} {unitMix.length ? "flats" : unitNoun} ready{unitMix.length > 0 && ` · ${towers} ${towers === 1 ? "tower" : "towers"}`}</dd></>}
      {property.inventory_owner && <><dt>Builder</dt><dd>{property.inventory_owner}</dd></>}
      <dt>Linked</dt><dd data-linked={linked > 0 || undefined}>{linked} {linked === 1 ? "lead" : "leads"}</dd></dl>
    {unitMix.length > 0 && <div className="ct-chips">{unitMix.map((row, index) => <span key={`${row.tower}-${row.bhk}-${index}`}>{row.tower} · {row.bhk} · {row.count}</span>)}</div>}
    <div className="ct-card-actions">{plannedUnits > 0 && <button type="button" onClick={openInventory} className="ct-btn ct-pri">{action}</button>}<button type="button" onClick={() => onEdit(property)} className="ct-btn">Edit project</button><button type="button" onClick={() => onDelete(property)} className="ct-btn ct-danger" style={{ marginLeft: "auto" }}><Trash2 size={16} aria-hidden="true" /> Delete project</button></div>
  </article>;
}
