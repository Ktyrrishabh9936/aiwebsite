import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import SettingsNav from "../../components/SettingsNav";
import { moveLeadStateToPosition } from "../../lib/leadStates";

const FIELD_TYPES = { text: "Text", long_text: "Long text", email: "Email", phone: "Phone + country code", number: "Number", currency: "Amount", date: "Date", datetime: "Date and time", boolean: "Yes / no", select: "One choice", multi_select: "Several choices", url: "Link", json: "Data" };
const COLOURS = { blue: "Blue", cyan: "Teal", amber: "Amber", emerald: "Green", red: "Red", slate: "Grey" };
const TEMPLATE_TYPES = { receipt: "Payment receipt", invoice: "Invoice", document: "Other document" };
const ORG_FIELDS = [["company_name", "Legal name"], ["logo_url", "Logo link"], ["address", "Address"], ["phone", "Phone"], ["email", "Email"], ["website", "Website"], ["tax_number", "GSTIN or tax number"],
  ["bank_details", "Bank details"], ["authorized_signatory", "Authorised signatory"], ["receipt_prefix", "Receipt number prefix"], ["invoice_prefix", "Invoice number prefix"]];
const MAPPINGS = JSON.stringify({ workspace_id: "workspace_id", lead_id: "lead_id", session_id: "session.id", call_session_id: "session.id", to_number: "lead.phone", from_number: "agent.from_number",
  customer_name: "lead.full_name", lead_source: "lead.source", result_url: "callbacks.result_url", status_url: "callbacks.status_url", recording_url: "callbacks.recording_url" }, null, 2);
const NEW_AGENT = { display_name: "", flow_id: "", trigger_url: "", auth_type: "basic", auth_username: "", auth_password: "", bearer_token: "", from_number: "", qualification_config_id: "indian_real_estate_v1",
  enabled: true, is_default: false, input_variable_mappings_text: MAPPINGS, extra_payload_text: "{}" };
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
  const form = <form className="st-inline" onSubmit={submit}>
    <input className="sm-input" aria-label="Stage name" autoFocus required value={edit?.label || ""} onChange={(event) => setEdit({ ...edit, label: event.target.value })} placeholder="Stage name" />
    <span className="st-swatches" role="radiogroup" aria-label="Stage colour">{Object.entries(COLOURS).map(([key, name]) => <button key={key} type="button" role="radio" aria-checked={(edit?.color || "blue") === key} aria-label={name} title={name} className="st-dot" data-color={key} onClick={() => setEdit({ ...edit, color: key })} />)}</span>
    <button type="submit" className="st-btn" data-kind="primary" disabled={busy || !edit?.label.trim()}>{busy ? "Saving…" : "Save"}</button><button type="button" className="st-btn" onClick={() => setEdit(null)}>Cancel</button></form>;
  return <section className="st-card"><div className="st-head"><h2>Lead stages</h2><button type="button" className="sm-link" onClick={() => setEdit({ key: "", label: "", color: "blue" })}>+ Add stage</button></div>
    <p className="st-muted">New SalesMars workspaces start with six stages. Rename, recolour, drag to reorder or add your own — existing workspaces keep the stages they already have.</p>
    <ol className="st-stages">{states.map((state, index) => <li key={state.key} data-drag={drag === state.key || undefined} data-drop={(drag && drag !== state.key) || undefined}
      onDragOver={(event) => { if (drag) event.preventDefault(); }} onDrop={(event) => { event.preventDefault(); const key = drag; setDrag(""); if (key) move(key, index); }}>
      <span className="st-handle"><button type="button" className="st-grip" draggable={!busy && !edit} disabled={busy || Boolean(edit)} aria-label={`Drag ${state.label} to reorder`} onDragStart={(event) => { event.dataTransfer.setData("text/plain", state.key); event.dataTransfer.effectAllowed = "move"; setDrag(state.key); }} onDragEnd={() => setDrag("")}>⋮⋮</button>
        {/* Keyboard fallback for the drag handle: shown only while focused. */}
        <button type="button" className="st-mini st-kbd" aria-label={`Move ${state.label} up`} disabled={index === 0 || busy || Boolean(edit)} onClick={() => move(state.key, index - 1)}>↑</button>
        <button type="button" className="st-mini st-kbd" aria-label={`Move ${state.label} down`} disabled={index === states.length - 1 || busy || Boolean(edit)} onClick={() => move(state.key, index + 1)}>↓</button></span>
      <span className="st-dot" data-color={state.color} /><span>{state.label}</span>
      <button type="button" className="st-mini" aria-label={`Edit ${state.label}`} disabled={busy} onClick={() => setEdit({ key: state.key, label: state.label || "", color: state.color || "blue" })}>Edit</button>
      {edit?.key === state.key && form}</li>)}
      {edit && !edit.key && <li>{form}</li>}</ol></section>;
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
  const form = <form className="st-inline" onSubmit={submit}>
    <input className="sm-input" aria-label="Field name" autoFocus required value={edit?.label || ""} onChange={(event) => setEdit({ ...edit, label: event.target.value })} placeholder="Field name" />
    <select className="sm-input" aria-label="Field type" disabled={locked} value={edit?.type || "text"} onChange={(event) => setEdit({ ...edit, type: event.target.value })}>{Object.entries(FIELD_TYPES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
    <label className="st-check"><input type="checkbox" disabled={locked} checked={Boolean(edit?.required)} onChange={(event) => setEdit({ ...edit, required: event.target.checked })} />Required</label>
    <button type="submit" className="st-btn" data-kind="primary" disabled={busy || !edit?.label.trim()}>{busy ? "Saving…" : "Save"}</button>
    {edit?.key && !locked && <button type="button" className="st-btn" disabled={busy} onClick={() => remove(fields.find((field) => field.key === edit.key))}>Remove</button>}
    <button type="button" className="st-btn" onClick={() => setEdit(null)}>Cancel</button></form>;
  return <section className="st-card"><div className="st-head"><h2>Lead fields</h2><button type="button" className="sm-link" onClick={() => setEdit({ key: "", label: "", type: "text", required: false })}>+ Add field</button></div>
    <table className="st-fields"><tbody>{fields.map((field) => edit?.key === field.key ? <tr key={field.key}><td colSpan={4}>{form}</td></tr>
      : <tr key={field.key}><td>{field.label}</td><td>{FIELD_TYPES[field.type] || field.type}</td><td>{[field.required && "Required", (field.from_source || field.key === "source" || (field.system && field.key !== "phone" && !field.required)) && "From lead source"].filter(Boolean).join(" · ")}</td>
        <td><button type="button" className="st-mini" aria-label={`Edit ${field.label}`} onClick={() => setEdit({ key: field.key, label: field.label || "", type: field.type || "text", required: Boolean(field.required) })}>Edit</button></td></tr>)}
      {edit && !edit.key && <tr><td colSpan={4}>{form}</td></tr>}</tbody></table></section>;
}

function PlivoAgents({ base }) {
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`${base}/plivo/agents`).then(({ data }) => setState(data || { agents: [] })).catch((error) => { setState({ agents: [] }); failed(error); }), [base]);
  useEffect(() => { load(); }, [load]);
  const run = async (request, message) => {
    setBusy(true);
    try { await request(); await load(); toast.success(message); return true; } catch (error) { failed(error); return false; } finally { setBusy(false); }
  };
  const stored = draft?.id && draft.id !== "environment";
  const set = (key) => (value) => setDraft({ ...draft, [key]: value });
  const submit = async (event) => {
    event.preventDefault();
    let body;
    try {
      body = { display_name: draft.display_name, flow_id: draft.flow_id, trigger_url: draft.trigger_url, auth_type: draft.auth_type, from_number: draft.from_number, qualification_config_id: draft.qualification_config_id,
        enabled: draft.enabled, is_default: draft.is_default, input_variable_mappings: JSON.parse(draft.input_variable_mappings_text || "{}"), extra_payload: JSON.parse(draft.extra_payload_text || "{}") };
    } catch { toast.error("The variable mappings and extra payload must be valid JSON."); return; }
    if (draft.auth_type === "basic") { if (draft.auth_username?.trim()) body.auth_username = draft.auth_username.trim(); if (draft.auth_password?.trim()) body.auth_password = draft.auth_password.trim(); }
    if (draft.auth_type === "bearer" && draft.bearer_token?.trim()) body.bearer_token = draft.bearer_token.trim();
    if (await run(() => (stored ? api.patch(`${base}/plivo/agents/${draft.id}`, body) : api.post(`${base}/plivo/agents`, body)), stored ? "Agent saved" : "Agent connected")) setDraft(null);
  };
  const edit = (agent) => setDraft({ ...NEW_AGENT, id: agent.id, display_name: agent.display_name || "", flow_id: agent.flow_id || agent.provider_agent_id || "", trigger_url: agent.trigger_url || "", auth_type: agent.auth_type || "basic",
    from_number: agent.from_number || agent.authorized_calling_number || "", qualification_config_id: agent.qualification_config_id || NEW_AGENT.qualification_config_id, enabled: agent.enabled !== false, is_default: Boolean(agent.is_default),
    input_variable_mappings_text: JSON.stringify(agent.input_variable_mappings || JSON.parse(MAPPINGS), null, 2), extra_payload_text: JSON.stringify(agent.extra_payload || {}, null, 2) });
  if (!state) return <p className="st-muted" style={{ marginTop: 12 }}>Loading agents…</p>;
  const agents = [...(state.agents || []), ...(state.legacy_environment_agent ? [{ ...state.legacy_environment_agent, legacy_environment: true }] : [])];
  return <div style={{ marginTop: 14 }}>
    {agents.length === 0 ? <p className="st-muted">No Plivo agents connected.</p> : <ul className="st-list">{agents.map((agent) => { const ready = agent.readiness?.ready !== false; const chosen = state.selected_agent_config_id === agent.id || agent.is_default;
      return <li key={agent.id}><span><b>{agent.display_name || "Plivo agent"}</b><span>{agent.flow_id || "No flow ID"} · {agent.from_number || "No number"}{!ready && agent.readiness?.missing?.length ? ` · missing ${agent.readiness.missing.join(", ")}` : ""}</span></span>
        <span className="st-pill" data-tone={agent.enabled === false ? undefined : ready ? "ok" : "warn"}>{agent.enabled === false ? "Off" : !ready ? "Incomplete" : chosen ? "Default" : "Ready"}</span>
        {!agent.legacy_environment && <span className="st-actions">
          {!chosen && <button type="button" className="st-btn" disabled={busy || !ready || agent.enabled === false} onClick={() => run(() => api.post(`${base}/plivo/agents/${agent.id}/select`, {}), "Default agent selected")}>Make default</button>}
          <button type="button" className="st-btn" onClick={() => edit(agent)}>Edit</button>
          <button type="button" className="st-btn" disabled={busy} onClick={() => run(() => api.patch(`${base}/plivo/agents/${agent.id}`, { ...agent, enabled: agent.enabled === false }), agent.enabled === false ? "Agent switched on" : "Agent switched off")}>{agent.enabled === false ? "Switch on" : "Switch off"}</button></span>}</li>; })}</ul>}
    {!draft ? <button type="button" className="st-btn" style={{ marginTop: 14 }} onClick={() => setDraft({ ...NEW_AGENT })}>+ New agent</button> : <form onSubmit={submit}><div className="st-formgrid">
      <Text label="Name" value={draft.display_name} onChange={set("display_name")} required /><Text label="Flow ID" value={draft.flow_id} onChange={set("flow_id")} />
      <Text label="Trigger URL" wide value={draft.trigger_url} onChange={set("trigger_url")} required />
      <Text label="From number" value={draft.from_number} onChange={set("from_number")} required /><Text label="Qualification profile" value={draft.qualification_config_id} onChange={set("qualification_config_id")} />
      <label className="sm-field">Sign-in type<select className="sm-input" value={draft.auth_type} onChange={(event) => set("auth_type")(event.target.value)}><option value="basic">Auth ID and token</option><option value="bearer">Bearer token</option><option value="none">None</option></select></label>
      <span className="st-col" style={{ gap: 8, justifyContent: "center" }}><label className="st-check"><input type="checkbox" checked={draft.enabled} onChange={(event) => set("enabled")(event.target.checked)} />Switched on</label>
        <label className="st-check"><input type="checkbox" checked={draft.is_default} onChange={(event) => set("is_default")(event.target.checked)} />Default agent</label></span>
      {draft.auth_type === "basic" && <><Text label="Auth ID" value={draft.auth_username} onChange={set("auth_username")} /><Text label={stored ? "New auth token" : "Auth token"} type="password" autoComplete="new-password" value={draft.auth_password} onChange={set("auth_password")} /></>}
      {draft.auth_type === "bearer" && <Text label={stored ? "New bearer token" : "Bearer token"} wide type="password" autoComplete="new-password" value={draft.bearer_token} onChange={set("bearer_token")} />}
      <label className="sm-field st-wide">Variable mappings (JSON)<textarea className="sm-input" rows={8} value={draft.input_variable_mappings_text} onChange={(event) => set("input_variable_mappings_text")(event.target.value)} /></label>
      <label className="sm-field st-wide">Extra payload (JSON)<textarea className="sm-input" rows={3} value={draft.extra_payload_text} onChange={(event) => set("extra_payload_text")(event.target.value)} /></label></div>
      <div className="st-actions" style={{ marginTop: 12 }}><button type="submit" className="st-btn" data-kind="primary" disabled={busy || !draft.display_name.trim() || !draft.trigger_url.trim() || !draft.from_number.trim()}>{stored ? "Save agent" : "Connect agent"}</button>
        <button type="button" className="st-btn" onClick={() => setDraft(null)}>Cancel</button></div></form>}
  </div>;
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
  const toggle = (name) => setOpen(open === name ? "" : name);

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
          {open !== "org" ? <button type="button" className="st-btn" onClick={() => toggle("org")}>Edit details</button> : <form onSubmit={(event) => { event.preventDefault(); save(() => api.patch(`${base}/settings/organization`, org), "Organisation details saved"); }}>
            <div className="st-formgrid">{ORG_FIELDS.map(([key, label]) => <Text key={key} label={label} wide={["address", "bank_details"].includes(key)} value={org[key] || ""} onChange={(value) => setOrg({ ...org, [key]: value })} />)}</div>
            <div className="st-actions" style={{ marginTop: 12 }}><button type="submit" className="st-btn" data-kind="primary" disabled={busy}>Save details</button><button type="button" className="st-btn" onClick={() => setOpen("")}>Close</button></div></form>}</section>
        <section className="st-card"><h2>Receipt and invoice templates</h2><p className="st-muted">HTML templates for payment receipts and the final invoice.</p>
          {open !== "templates" ? <button type="button" className="st-btn" onClick={() => toggle("templates")}>Edit templates</button> : <form onSubmit={(event) => { event.preventDefault(); save(() => api.post(`${base}/settings/templates`, template), "Template saved"); }}>
            {templates.length > 0 && <div className="st-actions" style={{ marginTop: 12 }}>{templates.map((item) => <button key={item.id} type="button" className="st-btn" aria-pressed={template.id === item.id} onClick={() => setTemplate(item)}>{item.button_label || item.name}</button>)}
              <button type="button" className="st-btn" onClick={() => setTemplate(NEW_TEMPLATE)}>+ New template</button></div>}
            <div className="st-formgrid"><Text label="Template name" value={template.name || ""} onChange={(value) => setTemplate({ ...template, name: value })} required /><Text label="Button label" value={template.button_label || ""} onChange={(value) => setTemplate({ ...template, button_label: value })} />
              <label className="sm-field">Template type<select className="sm-input" value={template.type || "document"} onChange={(event) => setTemplate({ ...template, type: event.target.value })}>{Object.entries({ ...TEMPLATE_TYPES, ...(template.type && !TEMPLATE_TYPES[template.type] ? { [template.type]: template.type } : {}) }).map(([key, name]) => <option key={key} value={key} label={name} />)}</select></label>
              <label className="sm-field st-wide">HTML<textarea className="sm-input" rows={8} value={template.html || ""} onChange={(event) => setTemplate({ ...template, html: event.target.value })} /></label></div>
            <p className="st-muted" style={{ marginTop: 8 }}>Placeholders: {fields.slice(0, 8).map((field) => `{{${field.key}}}`).join(" ")} {"{{payment_plan.stages}}"}</p>
            <div className="st-actions" style={{ marginTop: 12 }}><button type="submit" className="st-btn" data-kind="primary" disabled={busy}>Save template</button>
              {template.id && <button type="button" className="st-btn" disabled={busy} onClick={() => { if (window.confirm(`Delete the “${template.name}” template? Leads will no longer show its button.`)) save(() => api.delete(`${base}/settings/templates/${template.id}`), "Template deleted").then(() => setTemplate(NEW_TEMPLATE)); }}>Delete template</button>}<button type="button" className="st-btn" onClick={() => setOpen("")}>Close</button></div></form>}</section>
        <section className="st-card"><h2>Legacy voice agents (Plivo)</h2><p className="st-muted">Plivo AI Studio agents with trigger URL and variable mappings. Credentials now live in <Link to={`/app/w/${ws.id}/settings/voice`}>Voice & channels</Link>.</p>
          <button type="button" className="st-btn" aria-expanded={open === "plivo"} onClick={() => toggle("plivo")}>{open === "plivo" ? "Close" : "Manage agents"}</button>
          {open === "plivo" && <PlivoAgents base={base} />}</section>
      </div>
    </div>
  </div>;
}
