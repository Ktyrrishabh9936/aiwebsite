import { formatDate } from "../lib/timezone";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import { formatMoneyMinor } from "../lib/currency";
import PropertyPlan, { statusStyle } from "./PropertyPlan";
import "../styles/salesmars.css";
import "../pages/sections/Catalog.css";

const LIMIT = 25;

export default function PropertyUnits({ wsId, property, onClose }) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [currency, setCurrency] = useState("INR");
  const [tower, setTower] = useState("");
  const [bhk, setBhk] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("list");
  const [planItems, setPlanItems] = useState([]);
  const [planLoading, setPlanLoading] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState(null);
  const land = property.category === "land" || property.container_kind === "land";
  const unitLabel = land ? "block" : property.subtype === "Apartment" ? "flat" : "unit";
  const towers = [...new Set((property.inventory_setup?.unit_mix || []).map((row) => row.tower))];
  const bhks = [...new Set((property.inventory_setup?.unit_mix || []).map((row) => row.bhk))];

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.get(`/workspaces/${wsId}/properties/${property.id}/units`, { params: { tower, bhk, status, offset: page * LIMIT, limit: LIMIT } })
      .then(({ data }) => { if (active) { setItems(data.items || []); setTotal(data.total || 0); setCurrency(data.currency || "INR"); } })
      .catch((error) => { if (active) toast.error(formatError(error.response?.data?.detail)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [wsId, property.id, tower, bhk, status, page, revision]);

  useEffect(() => {
    if (view !== "plan") return undefined;
    let active = true;
    setPlanLoading(true);
    api.get(`/workspaces/${wsId}/properties/${property.id}/units/plan`)
      .then(({ data }) => { if (active) { setPlanItems(data.items || []); setCurrency(data.currency || "INR"); } })
      .catch((error) => { if (active) toast.error(formatError(error.response?.data?.detail)); })
      .finally(() => { if (active) setPlanLoading(false); });
    return () => { active = false; };
  }, [wsId, property.id, view, revision]);
  const visiblePlanItems = useMemo(() => planItems.filter((unit) => (!tower || unit.tower === tower) && (!bhk || unit.bhk === bhk) && (!status || unit.status === status)), [planItems, tower, bhk, status]);
  const selectedPlanUnit = visiblePlanItems.find((unit) => unit.id === selectedPlanId);

  return <section className="ct-inv" aria-label="Property inventory">
    <header className="ct-head"><div><button type="button" onClick={onClose} className="sm-link ct-back">← Properties</button><h1>{property.name}</h1><p>Choose a {unitLabel} to see its status or change its availability.</p></div>
      <div className="ct-seg" role="group" aria-label="Inventory view">
        <button type="button" onClick={() => setView("list")} aria-pressed={view === "list"}>List view</button>
        <button type="button" onClick={() => setView("plan")} aria-pressed={view === "plan"}>Plan view</button>
      </div></header>
    <div className="ct-filters">
      {!land && <Filter label="Tower" value={tower} onChange={(value) => { setTower(value); setPage(0); }} options={towers} />}
      {!land && <Filter label="BHK" value={bhk} onChange={(value) => { setBhk(value); setPage(0); }} options={bhks} />}
      <Filter label="Status" value={status} onChange={(value) => { setStatus(value); setPage(0); }} options={["available", "reserved", "sold", "rented", "inactive"]} />
    </div>
    {view === "list" ? <>
      {loading ? <p className="ct-muted">Loading units...</p> : items.length === 0 ? <p className="ct-muted">No units match these filters.</p> : <div className="ct-units">{items.map((unit) => <UnitCard key={unit.id} wsId={wsId} propertyId={property.id} unit={unit} unitLabel={unitLabel} currency={currency} onSaved={() => setRevision((value) => value + 1)} />)}</div>}
      <div className="ct-pager"><span>{total ? `${page * LIMIT + 1}-${Math.min((page + 1) * LIMIT, total)} of ${total}` : "0 units"}</span><div><button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="ct-btn">Previous</button><button type="button" disabled={(page + 1) * LIMIT >= total} onClick={() => setPage(page + 1)} className="ct-btn">Next</button></div></div>
    </> : planLoading ? <p className="ct-muted">Loading plan...</p> : <div className="ct-plan">
      <PropertyPlan property={property} units={planItems} visibleUnits={visiblePlanItems} selectedId={selectedPlanId} onSelect={setSelectedPlanId} />
    </div>}
    {selectedPlanUnit && <div className="sm ct-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedPlanId(null); }}>
      <div className="ct ct-dialog" role="dialog" aria-modal="true" aria-label="Selected unit details">
        <div className="ct-dialog-head"><h2>{selectedPlanUnit.unit_number}</h2><button type="button" className="ct-btn" onClick={() => setSelectedPlanId(null)}>Close</button></div>
        <div className="ct-units"><UnitCard key={selectedPlanUnit.id} wsId={wsId} propertyId={property.id} unit={selectedPlanUnit} unitLabel={unitLabel} currency={currency} onSaved={() => { setSelectedPlanId(null); setRevision((value) => value + 1); }} /></div>
      </div></div>}
  </section>;
}

function Filter({ label, value, onChange, options }) { return <label className="sm-field">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="sm-input"><option value="">All</option>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>; }

function UnitCard({ wsId, propertyId, unit, unitLabel, currency, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(String((unit.asking_price_minor || 0) / 100));
  const [listingType, setListingType] = useState(unit.listing_type || "sale");
  const [status, setStatus] = useState(unit.status);
  const [saving, setSaving] = useState(false);
  const occupied = unit.status === "sold" || unit.status === "rented";
  useEffect(() => {
    setPrice(String((unit.asking_price_minor || 0) / 100));
    setListingType(unit.listing_type || "sale");
    setStatus(unit.status);
  }, [unit.id, unit.updated_at, unit.asking_price_minor, unit.listing_type, unit.status]);
  const save = async () => {
    setSaving(true);
    try {
      await api.patch(`/workspaces/${wsId}/properties/${propertyId}/units/${unit.id}`, {
        asking_price: price, listing_type: listingType, status: occupied ? "available" : status,
        expected_updated_at: unit.updated_at,
      });
      toast.success(occupied ? `${unitLabel} active again` : `${unitLabel} updated`);
      setEditing(false);
      onSaved();
    } catch (error) { toast.error(formatError(error.response?.data?.detail)); }
    finally { setSaving(false); }
  };
  return <article className="ct-unit">
    <div className="ct-unit-row">
      <div><strong>{unitLabel === "block" ? unit.unit_number : `${unit.tower} · ${unit.unit_number}`}</strong><p>{unit.bhk} · {unit.listing_type === "rent" ? "Rent" : "Sale"}</p></div>
      <div><strong>{formatMoneyMinor(unit.asking_price_minor, currency)}</strong><p>Asking price</p></div>
      <span className="ct-status" data-status={unit.status}>{statusStyle[unit.status]?.label || unit.status}</span>
      <button type="button" onClick={() => setEditing((current) => !current)} className="ct-btn">{editing ? "Close" : occupied ? "Relist" : `Edit ${unitLabel}`}</button>
    </div>
    {editing && <div className="ct-group">
      {occupied && <p className="ct-muted">{unit.status === "rented" ? "Rent" : "Sold"} for {formatMoneyMinor(unit.sold_value_minor, currency)}. Relisting keeps the sale history.</p>}
      <div className="ct-fields" data-three>
        <label className="sm-field">Asking price ({currency})<input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} className="sm-input" /></label>
        <label className="sm-field">Listing<select value={listingType} onChange={(event) => setListingType(event.target.value)} className="sm-input"><option value="sale">For sale</option><option value="rent">For rent</option></select></label>
        {!occupied && <label className="sm-field">Availability<select value={status} onChange={(event) => setStatus(event.target.value)} className="sm-input"><option value="available">Available</option><option value="reserved">Reserved / locked</option><option value="inactive">Inactive</option></select></label>}
      </div>
      <div className="ct-card-actions"><button type="button" disabled={saving || !price} onClick={save} className="ct-btn" data-kind="primary">{occupied ? `Relist ${unitLabel}` : `Save ${unitLabel}`}</button><button type="button" onClick={() => setEditing(false)} className="ct-btn">Cancel</button></div>
      {!!unit.transactions?.length && <details className="ct-history"><summary>Sale and rental history ({unit.transactions.length})</summary><ul>{unit.transactions.map((entry, index) => <li key={index}>{entry.type === "rent" ? "Rented" : "Sold"} · {formatMoneyMinor(entry.value_minor, entry.currency || currency)} · {formatDate(entry.at)}</li>)}</ul></details>}
    </div>}
  </article>;
}
