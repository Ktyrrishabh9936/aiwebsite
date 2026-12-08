import { useCallback, useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import SettingsNav from "../../components/SettingsNav";
import { moveLeadStateToPosition } from "../../lib/leadStates";
import Modal from "../../components/Modal";

const FIELD_TYPES = { text: "Text", long_text: "Long text", email: "Email", phone: "Phone + country code", number: "Number", currency: "Amount", date: "Date", datetime: "Date and time", boolean: "Yes / no", select: "One choice", multi_select: "Several choices", url: "Link", json: "Data" };
const COLOURS = { blue: "Blue", cyan: "Teal", amber: "Amber", emerald: "Green", red: "Red", slate: "Grey" };
const TEMPLATE_TYPES = { receipt: "Payment receipt", invoice: "Invoice", document: "Other document" };
const ORG_FIELDS = [["company_name", "Legal name"], ["logo_url", "Logo link"], ["address", "Address"], ["phone", "Phone"], ["email", "Email"], ["website", "Website"], ["tax_number", "GSTIN or tax number"],
  ["bank_details", "Bank details"], ["authorized_signatory", "Authorised signatory"], ["receipt_prefix", "Receipt number prefix"], ["invoice_prefix", "Invoice number prefix"]];
const NEW_TEMPLATE = { name: "Receipt", type: "receipt", button_label: "Download Receipt", active: true, html: "<h1>Receipt</h1><p>{{full_name}}</p><p>{{email}}</p><table>{{payment_plan.stages}}</table>" };
const failed = (error) => toast.error(formatError(error.response?.data?.detail || error.message));
const Text = ({ label, value, onChange, wide, ...rest }) => <label className={`sm-field${wide ? " st-wide" : ""}`}>{label}<input className="sm-input" value={value} onChange={(event) => onChange(event.target.value)} {...rest} /></label>;

function Stages({ states, save }) {
  const [edit, setEdit] = useState(null); // { key, label, color } of the stage being edited; key "" is a new stage
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState("");
  const run = async (next, message) => {
    setBusy(true);
    try { await save(next); toast.success(message); setEdit(null); } catch (error) { failed(error); } finally { setBusy(false); }
  };
  const move = (key, target) => { const next = moveLeadStateToPosition(states, key, target); if (next !== states && !busy) run(next, "Stage order saved"); };
  const submit = (event) => {
    event.preventDefault();
    if (edit.key) run(states.map((state) => (state.key === edit.key ? { ...state, label: edit.label.trim(), color: edit.color } : state)), "Stage saved");
    else run([...states, { label: edit.label.trim(), key: "", color: edit.color, order: states.length + 1 }], "Stage added");
  };
  const form = edit && <Modal as="form" bodyClassName="st" title={edit.key ? "Edit stage" : "Add stage"} onClose={() => setEdit(null)} locked={busy} onSubmit={submit}
    footer={<><button type="button" className="st-btn" onClick={() => setEdit(null)}>Cancel</button><button type="submit" className="st-btn" data-kind="primary" disabled={busy || !edit.label.trim()}>{busy ? "Saving…" : "Save"}</button></>}>
    <label className="sm-field">Stage name<input className="sm-input" aria-label="Stage name" required value={edit.label || ""} onChange={(event) => setEdit({ ...edit, label: event.target.value })} placeholder="Stage name" /></label>
    <div className="sm-field">Colour<span className="st-swatches" role="radiogroup" aria-label="Stage colour">{Object.entries(COLOURS).map(([key, name]) => <button key={key} type="button" role="radio" aria-checked={(edit.color || "blue") === key} aria-label={name} title={name} className="st-dot" data-color={key} onClick={() => setEdit({ ...edit, color: key })} />)}</span></div></Modal>;
  return <section className="st-card"><div className="st-head"><h2>Lead stages</h2><button type="button" className="sm-link" onClick={() => setEdit({ key: "", label: "", color: "blue" })}>+ Add stage</button></div>
    <p className="st-muted">New SalesMars workspaces start with six stages. Rename, recolour, drag to reorder or add your own — existing workspaces keep the stages they already have.</p>
    <ol className="st-stages">{states.map((state, index) => <li key={state.key} data-drag={drag === state.key || undefined} data-drop={(drag && drag !== state.key) || undefined}
      onDragOver={(event) => { if (drag) event.preventDefault(); }} onDrop={(event) => { event.preventDefault(); const key = drag; setDrag(""); if (key) move(key, index); }}>
      <span className="st-handle"><button type="button" className="st-grip" draggable={!busy && !edit} disabled={busy || Boolean(edit)} aria-label={`Drag ${state.label} to reorder`} onDragStart={(event) => { event.dataTransfer.setData("text/plain", state.key); event.dataTransfer.effectAllowed = "move"; setDrag(state.key); }} onDragEnd={() => setDrag("")}>⋮⋮</button>
        {/* Keyboard fallback for the drag handle: shown only while focused. */}
        <button type="button" className="st-mini st-kbd" aria-label={`Move ${state.label} up`} disabled={index === 0 || busy || Boolean(edit)} onClick={() => move(state.key, index - 1)}>↑</button>
        <button type="button" className="st-mini st-kbd" aria-label={`Move ${state.label} down`} disabled={index === states.length - 1 || busy || Boolean(edit)} onClick={() => move(state.key, index + 1)}>↓</button></span>
      <span className="st-dot" data-color={state.color} /><span>{state.label}</span>
      <button type="button" className="st-mini" aria-label={`Edit ${state.label}`} disabled={busy} onClick={() => setEdit({ key: state.key, label: state.label || "", color: state.color || "blue" })}>Edit</button></li>)}</ol>{form}</section>;
}

function Fields({ base, fields, onSettings }) {
  const [edit, setEdit] = useState(null); // { key, label, type, required }; key "" is a new field
  const [busy, setBusy] = useState(false);
  const run = async (request, message) => {
    setBusy(true);
    try { const { data } = await request(); onSettings(data); toast.success(message); setEdit(null); } catch (error) { failed(error); } finally { setBusy(false); }
  };
  const submit = (event) => {
    event.preventDefault();
    const body = { label: edit.label.trim(), type: edit.type, required: edit.required };
    if (edit.key) run(() => api.patch(`${base}/settings/fields/${edit.key}`, body), "Field saved");
    else run(() => api.post(`${base}/settings/fields`, { ...body, key: "", options: [] }), "Field added");
  };
  const remove = (field) => { if (window.confirm(`Remove the “${field.label}” field? Values already saved on leads are kept.`)) run(() => api.delete(`${base}/settings/fields/${field.key}`), "Field removed"); };
  const locked = edit?.key === "phone";
  const form = edit && <Modal as="form" bodyClassName="st" title={edit.key ? "Edit field" : "Add field"} onClose={() => setEdit(null)} locked={busy} onSubmit={submit}
    footer={<><button type="button" className="st-btn" onClick={() => setEdit(null)}>Cancel</button>
      {edit.key && !locked && <button type="button" className="st-btn" disabled={busy} onClick={() => remove(fields.find((field) => field.key === edit.key))}>Remove</button>}
      <button type="submit" className="st-btn" data-kind="primary" disabled={busy || !edit.label.trim()}>{busy ? "Saving…" : "Save"}</button></>}>
    <label className="sm-field">Field name<input className="sm-input" aria-label="Field name" required value={edit.label || ""} onChange={(event) => setEdit({ ...edit, label: event.target.value })} placeholder="Field name" /></label>
    <label className="sm-field">Field type<select className="sm-input" aria-label="Field type" disabled={locked} value={edit.type || "text"} onChange={(event) => setEdit({ ...edit, type: event.target.value })}>{Object.entries(FIELD_TYPES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
    <label className="st-check"><input type="checkbox" disabled={locked} checked={Boolean(edit.required)} onChange={(event) => setEdit({ ...edit, required: event.target.checked })} />Required</label></Modal>;
  return <section className="st-card"><div className="st-head"><h2>Lead fields</h2><button type="button" className="sm-link" onClick={() => setEdit({ key: "", label: "", type: "text", required: false })}>+ Add field</button></div>
    <table className="st-fields"><tbody>{fields.map((field) => <tr key={field.key}><td>{field.label}</td><td>{FIELD_TYPES[field.type] || field.type}</td><td>{[field.required && "Required", (field.from_source || field.key === "source" || (field.system && field.key !== "phone" && !field.required)) && "From lead source"].filter(Boolean).join(" · ")}</td>
        <td><button type="button" className="st-mini" aria-label={`Edit ${field.label}`} onClick={() => setEdit({ key: field.key, label: field.label || "", type: field.type || "text", required: Boolean(field.required) })}>Edit</button></td></tr>)}</tbody></table>{form}</section>;
}

export default function SettingsCrm() {
  const { ws } = useOutletContext();
  const base = `/workspaces/${ws.id}/crm`;
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(""); // "org" | "templates" | "plivo"
  const [org, setOrg] = useState({});
  const [template, setTemplate] = useState(NEW_TEMPLATE);
  const [busy, setBusy] = useState(false);
  const apply = useCallback((data) => { setSettings((current) => ({ templates: [], organization: {}, ...current, ...data })); if (data.organization) setOrg(data.organization); }, []);
  useEffect(() => { api.get(`${base}/settings`).then(({ data }) => apply(data)).catch((e) => setError(formatError(e.response?.data?.detail || e.message))); }, [base, apply]);

  const saveStates = async (states) => { const { data } = await api.put(`${base}/settings/states`, { states }); apply(data); window.dispatchEvent(new Event("arevei:manager-changed")); };
  const save = async (request, message) => {
    setBusy(true);
    try { const { data } = await request(); apply(data); toast.success(message); } catch (e) { failed(e); } finally { setBusy(false); }
  };

  if (!settings) return <div className="sm st"><SettingsNav ws={ws} current="crm" />{error ? <p role="alert" className="sm-alert">{error}</p> : <p className="st-muted">Loading your CRM setup…</p>}</div>;
  const fields = (settings.fields || []).filter((field) => field.active !== false);
  const templates = settings.templates || [];
  return <div className="sm st">
    <SettingsNav ws={ws} current="crm" />
    <div className="st-two">
      <Stages states={settings.states || []} save={saveStates} />
      <div className="st-col">
        <Fields base={base} fields={fields} onSettings={apply} />
        <section className="st-card"><h2>Organisation details</h2><p className="st-muted">Shown on receipts and invoices: legal name, address, GSTIN, logo.</p>
          <button type="button" className="st-btn" aria-haspopup="dialog" onClick={() => setOpen("org")}>Edit details</button></section>
        <section className="st-card"><h2>Receipt and invoice templates</h2><p className="st-muted">HTML templates for payment receipts and the final invoice.</p>
          <button type="button" className="st-btn" aria-haspopup="dialog" onClick={() => setOpen("templates")}>Edit templates</button></section>
      </div>
    </div>
    {open === "org" && <Modal as="form" size="lg" bodyClassName="st" title="Organisation details" subtitle="Shown on receipts and invoices." onClose={() => setOpen("")} locked={busy}
      onSubmit={(event) => { event.preventDefault(); save(() => api.patch(`${base}/settings/organization`, org), "Organisation details saved"); }}
      footer={<><button type="button" className="st-btn" onClick={() => setOpen("")}>Close</button><button type="submit" className="st-btn" data-kind="primary" disabled={busy}>Save details</button></>}>
      <div className="st-formgrid" style={{ marginTop: 0 }}>{ORG_FIELDS.map(([key, label]) => <Text key={key} label={label} wide={["address", "bank_details"].includes(key)} value={org[key] || ""} onChange={(value) => setOrg({ ...org, [key]: value })} />)}</div></Modal>}
    {open === "templates" && <Modal as="form" size="lg" bodyClassName="st" title="Receipt and invoice templates" subtitle="HTML templates for payment receipts and the final invoice." onClose={() => setOpen("")} locked={busy}
      onSubmit={(event) => { event.preventDefault(); save(() => api.post(`${base}/settings/templates`, template), "Template saved"); }}
      footer={<><button type="button" className="st-btn" onClick={() => setOpen("")}>Close</button>
        {template.id && <button type="button" className="st-btn" disabled={busy} onClick={() => { if (window.confirm(`Delete the “${template.name}” template? Leads will no longer show its button.`)) save(() => api.delete(`${base}/settings/templates/${template.id}`), "Template deleted").then(() => setTemplate(NEW_TEMPLATE)); }}>Delete template</button>}
        <button type="submit" className="st-btn" data-kind="primary" disabled={busy}>Save template</button></>}>
      {templates.length > 0 && <div className="st-actions">{templates.map((item) => <button key={item.id} type="button" className="st-btn" aria-pressed={template.id === item.id} onClick={() => setTemplate(item)}>{item.button_label || item.name}</button>)}
        <button type="button" className="st-btn" onClick={() => setTemplate(NEW_TEMPLATE)}>+ New template</button></div>}
      <div className="st-formgrid" style={{ marginTop: 0 }}><Text label="Template name" value={template.name || ""} onChange={(value) => setTemplate({ ...template, name: value })} required /><Text label="Button label" value={template.button_label || ""} onChange={(value) => setTemplate({ ...template, button_label: value })} />
        <label className="sm-field">Template type<select className="sm-input" value={template.type || "document"} onChange={(event) => setTemplate({ ...template, type: event.target.value })}>{Object.entries({ ...TEMPLATE_TYPES, ...(template.type && !TEMPLATE_TYPES[template.type] ? { [template.type]: template.type } : {}) }).map(([key, name]) => <option key={key} value={key} label={name} />)}</select></label>
        <label className="sm-field st-wide">HTML<textarea className="sm-input" rows={8} value={template.html || ""} onChange={(event) => setTemplate({ ...template, html: event.target.value })} /></label></div>
      <p className="st-muted">Placeholders: {fields.slice(0, 8).map((field) => `{{${field.key}}}`).join(" ")} {"{{payment_plan.stages}}"}</p></Modal>}
  </div>;
}
