import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useOutletContext, useParams } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import SettingsNav from "../../components/SettingsNav";
import { moveLeadStateToPosition } from "../../lib/leadStates";
import Modal from "../../components/Modal";
import CrmCalling from "./crm/CrmCalling";
import CrmQualification from "./crm/CrmQualification";
import CrmTags from "./crm/CrmTags";
import "./crm/CrmSettings.css";
import { Card } from "../../components/Skeleton";

const FIELD_TYPES = { text: "Text", long_text: "Long text", email: "Email", phone: "Phone + country code", number: "Number", currency: "Amount", date: "Date", datetime: "Date and time", boolean: "Yes / no", select: "One choice", multi_select: "Several choices", url: "Link", json: "Data" };
const COLOURS = { blue: "Blue", cyan: "Teal", amber: "Amber", emerald: "Green", red: "Red", slate: "Grey" };
const TEMPLATE_TYPES = { receipt: "Payment receipt", invoice: "Invoice", document: "Other document" };
const ORG_FIELDS = [["company_name", "Legal name"], ["logo_url", "Logo link"], ["address", "Address"], ["phone", "Phone"], ["email", "Email"], ["website", "Website"], ["tax_number", "GSTIN or tax number"],
  ["bank_details", "Bank details"], ["authorized_signatory", "Authorised signatory"], ["receipt_prefix", "Receipt number prefix"], ["invoice_prefix", "Invoice number prefix"]];
const DOC_COLOURS = [["document_accent_color", "Accent"], ["document_text_color", "Text"], ["document_muted_color", "Muted"], ["document_table_header_color", "Table header"]];
const hex = (value) => (/^#[0-9a-f]{6}$/i.test(value || "") ? value : "#000000");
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
  return <section className="st-card"><div className="st-head"><h2>Pipeline stages</h2><button type="button" className="sm-link" onClick={() => setEdit({ key: "", label: "", color: "blue" })}>+ Add stage</button></div>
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

export const CRM_SECTIONS = [["calling", "Calling"], ["qualification", "Qualification"], ["stages", "Pipeline stages"], ["fields", "Lead fields"], ["tags", "Lead tags"],
  ["organisation", "Organisation details"], ["templates", "Receipt and invoice templates"]];

function Organisation({ base, organization, onSettings }) {
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const filled = ORG_FIELDS.filter(([key]) => organization[key]);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true);
    try { const { data } = await api.patch(`${base}/settings/organization`, form); onSettings(data); toast.success("Organisation details saved"); setForm(null); } catch (e) { failed(e); } finally { setBusy(false); }
  };
  return <section className="st-card"><div className="st-head"><h2>Organisation details</h2><button type="button" className="sm-link" aria-haspopup="dialog" onClick={() => setForm({ ...organization })}>Edit details</button></div>
    <p className="st-muted">Shown on receipts and invoices.</p>
    {filled.length ? <dl className="cs-details">{filled.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{organization[key]}</dd></div>)}</dl>
      : <p className="st-muted">Nothing saved yet. Add your legal name, address and GSTIN before sending a receipt.</p>}
    {form && <Modal as="form" size="lg" bodyClassName="st" title="Organisation details" subtitle="Shown on receipts and invoices." onClose={() => setForm(null)} locked={busy} onSubmit={submit}
      footer={<><button type="button" className="st-btn" onClick={() => setForm(null)}>Cancel</button><button type="submit" className="st-btn" data-kind="primary" disabled={busy}>{busy ? "Saving…" : "Save details"}</button></>}>
      <div className="st-formgrid" style={{ marginTop: 0 }}>{ORG_FIELDS.map(([key, label]) => <Text key={key} label={label} wide={["address", "bank_details"].includes(key)} value={form[key] || ""} onChange={(value) => setForm({ ...form, [key]: value })} />)}</div>
      <div className="sm-field" style={{ marginTop: 14 }}>Document colours<span className="st-doc-colours" style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 6 }}>{DOC_COLOURS.map(([key, label]) => <label key={key} style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input type="color" aria-label={`${label} colour`} value={hex(form[key])} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />{label}</label>)}</span></div></Modal>}
  </section>;
}

function Templates({ base, templates, fields, onSettings }) {
  const [template, setTemplate] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (request, message) => {
    setBusy(true);
    try { const { data } = await request(); onSettings(data); toast.success(message); setTemplate(null); } catch (e) { failed(e); } finally { setBusy(false); }
  };
  const remove = () => { if (window.confirm(`Delete the “${template.name}” template? Leads will no longer show its button.`)) run(() => api.delete(`${base}/settings/templates/${template.id}`), "Template deleted"); };
  return <section className="st-card"><div className="st-head"><h2>Receipt and invoice templates</h2><button type="button" className="sm-link" aria-haspopup="dialog" onClick={() => setTemplate(NEW_TEMPLATE)}>+ New template</button></div>
    <p className="st-muted">HTML templates for payment receipts and the final invoice. Each one adds a button on the lead.</p>
    {templates.length ? <table className="st-fields"><tbody>{templates.map((item) => <tr key={item.id}><td>{item.name}</td><td>{TEMPLATE_TYPES[item.type] || item.type}</td>
      <td>{item.button_label ? `Button: ${item.button_label}` : ""}{item.active === false ? " · Off" : ""}</td>
      <td><button type="button" className="st-mini" aria-label={`Edit ${item.name}`} onClick={() => setTemplate(item)}>Edit</button></td></tr>)}</tbody></table>
      : <p className="st-muted">No templates yet.</p>}
    {template && <Modal as="form" size="lg" bodyClassName="st" title={template.id ? "Edit template" : "New template"} subtitle="HTML for a payment receipt or invoice." onClose={() => setTemplate(null)} locked={busy}
      onSubmit={(event) => { event.preventDefault(); run(() => api.post(`${base}/settings/templates`, template), "Template saved"); }}
      footer={<><button type="button" className="st-btn" onClick={() => setTemplate(null)}>Cancel</button>
        {template.id && <button type="button" className="st-btn" disabled={busy} onClick={remove}>Delete template</button>}
        <button type="submit" className="st-btn" data-kind="primary" disabled={busy}>{busy ? "Saving…" : "Save template"}</button></>}>
      <div className="st-formgrid" style={{ marginTop: 0 }}><Text label="Template name" value={template.name || ""} onChange={(value) => setTemplate({ ...template, name: value })} required /><Text label="Button label" value={template.button_label || ""} onChange={(value) => setTemplate({ ...template, button_label: value })} />
        <label className="sm-field">Template type<select className="sm-input" value={template.type || "document"} onChange={(event) => setTemplate({ ...template, type: event.target.value })}>{Object.entries({ ...TEMPLATE_TYPES, ...(template.type && !TEMPLATE_TYPES[template.type] ? { [template.type]: template.type } : {}) }).map(([key, name]) => <option key={key} value={key} label={name} />)}</select></label>
        <label className="sm-field st-wide">HTML<textarea className="sm-input" rows={8} value={template.html || ""} onChange={(event) => setTemplate({ ...template, html: event.target.value })} /></label></div>
      <p className="st-muted">Placeholders: {fields.slice(0, 8).map((field) => `{{${field.key}}}`).join(" ")} {"{{payment_plan.stages}}"}</p></Modal>}
  </section>;
}

/** Settings › CRM settings: one section at a time, each at settings/crm/<section>. */
export default function SettingsCrm() {
  const { ws, refresh } = useOutletContext();
  const { section = "calling" } = useParams();
  const base = `/workspaces/${ws.id}/crm`;
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const nav = useRef(null);
  // On phone the sections are a scrolling chip row: keep the open one in view.
  useEffect(() => { nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }, [section]);
  const apply = useCallback((data) => setSettings((current) => ({ templates: [], organization: {}, ...current, ...data })), []);
  const needsSettings = ["stages", "fields", "organisation", "templates"].includes(section);
  useEffect(() => { if (needsSettings && !settings) api.get(`${base}/settings`).then(({ data }) => apply(data)).catch((e) => setError(formatError(e.response?.data?.detail || e.message))); }, [base, apply, needsSettings, settings]);
  if (!CRM_SECTIONS.some(([key]) => key === section)) return <Navigate to={`/app/w/${ws.id}/settings/crm/calling`} replace />;

  const saveStates = async (states) => { const { data } = await api.put(`${base}/settings/states`, { states }); apply(data); window.dispatchEvent(new Event("arevei:manager-changed")); };
  const fields = (settings?.fields || []).filter((field) => field.active !== false);
  let content;
  if (section === "calling") content = <CrmCalling base={base} />;
  else if (section === "qualification") content = <CrmQualification ws={ws} refresh={refresh} />;
  else if (section === "tags") content = <CrmTags base={base} />;
  else if (!settings) content = error ? <p role="alert" className="sm-alert">{error}</p> : <div className="sk-stack" role="status" aria-label="Loading your CRM setup"><Card height={320} lines={7} /></div>;
  else if (section === "stages") content = <Stages states={settings.states || []} save={saveStates} />;
  else if (section === "fields") content = <Fields base={base} fields={fields} onSettings={apply} />;
  else if (section === "organisation") content = <Organisation base={base} organization={settings.organization || {}} onSettings={apply} />;
  else content = <Templates base={base} templates={settings.templates || []} fields={fields} onSettings={apply} />;

  return <div className="sm st">
    <SettingsNav ws={ws} current="crm" />
    <div className="cs-layout">
      <nav ref={nav} className="cs-nav" aria-label="CRM settings">{CRM_SECTIONS.map(([key, label]) =>
        <Link key={key} to={`/app/w/${ws.id}/settings/crm/${key}`} aria-current={key === section ? "page" : undefined}>{label}</Link>)}</nav>
      <div className="cs-main">{content}</div>
    </div>
  </div>;
}
