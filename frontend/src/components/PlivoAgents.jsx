import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import Modal from "./Modal";

const MAPPINGS = JSON.stringify({ workspace_id: "workspace_id", lead_id: "lead_id", session_id: "session.id", call_session_id: "session.id", to_number: "lead.phone", from_number: "agent.from_number",
  customer_name: "lead.full_name", lead_source: "lead.source", result_url: "callbacks.result_url", status_url: "callbacks.status_url", recording_url: "callbacks.recording_url" }, null, 2);
const NEW_AGENT = { display_name: "", flow_id: "", trigger_url: "", auth_type: "basic", auth_username: "", auth_password: "", bearer_token: "", from_number: "", qualification_config_id: "indian_real_estate_v1",
  enabled: true, is_default: false, input_variable_mappings_text: MAPPINGS, extra_payload_text: "{}" };
const failed = (error) => toast.error(formatError(error.response?.data?.detail || error.message));
const Text = ({ label, value, onChange, wide, ...rest }) => <label className={`sm-field${wide ? " st-wide" : ""}`}>{label}<input className="sm-input" value={value} onChange={(event) => onChange(event.target.value)} {...rest} /></label>;

/** Plivo AI Studio agents of a workspace: trigger URL, number and variable mappings. Shown in Settings › Voice and channels. */
export default function PlivoAgents({ base }) {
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
    <button type="button" className="st-btn" style={{ marginTop: 14 }} aria-haspopup="dialog" onClick={() => setDraft({ ...NEW_AGENT })}>+ New agent</button>
    {draft && <Modal as="form" size="lg" bodyClassName="st" title={stored ? "Edit Plivo agent" : "New Plivo agent"} subtitle="One Plivo AI Studio flow: its trigger URL, calling number and variable mappings." onClose={() => setDraft(null)} locked={busy} onSubmit={submit}
      footer={<><button type="button" className="st-btn" onClick={() => setDraft(null)}>Cancel</button>
        <button type="submit" className="st-btn" data-kind="primary" disabled={busy || !draft.display_name.trim() || !draft.trigger_url.trim() || !draft.from_number.trim()}>{stored ? "Save agent" : "Connect agent"}</button></>}>
      <div className="st-formgrid" style={{ marginTop: 0 }}>
      <Text label="Name" value={draft.display_name} onChange={set("display_name")} required /><Text label="Flow ID" value={draft.flow_id} onChange={set("flow_id")} />
      <Text label="Trigger URL" wide value={draft.trigger_url} onChange={set("trigger_url")} required />
      <Text label="From number" value={draft.from_number} onChange={set("from_number")} required /><Text label="Qualification profile" value={draft.qualification_config_id} onChange={set("qualification_config_id")} />
      <label className="sm-field">Sign-in type<select className="sm-input" value={draft.auth_type} onChange={(event) => set("auth_type")(event.target.value)}><option value="basic">Auth ID and token</option><option value="bearer">Bearer token</option><option value="none">None</option></select></label>
      <span className="st-col" style={{ gap: 8, justifyContent: "center" }}><label className="st-check"><input type="checkbox" checked={draft.enabled} onChange={(event) => set("enabled")(event.target.checked)} />Switched on</label>
        <label className="st-check"><input type="checkbox" checked={draft.is_default} onChange={(event) => set("is_default")(event.target.checked)} />Default agent</label></span>
      {draft.auth_type === "basic" && <><Text label="Auth ID" value={draft.auth_username} onChange={set("auth_username")} /><Text label={stored ? "New auth token" : "Auth token"} type="password" autoComplete="new-password" value={draft.auth_password} onChange={set("auth_password")} /></>}
      {draft.auth_type === "bearer" && <Text label={stored ? "New bearer token" : "Bearer token"} wide type="password" autoComplete="new-password" value={draft.bearer_token} onChange={set("bearer_token")} />}
      <label className="sm-field st-wide">Variable mappings (JSON)<textarea className="sm-input" rows={8} value={draft.input_variable_mappings_text} onChange={(event) => set("input_variable_mappings_text")(event.target.value)} /></label>
      <label className="sm-field st-wide">Extra payload (JSON)<textarea className="sm-input" rows={3} value={draft.extra_payload_text} onChange={(event) => set("extra_payload_text")(event.target.value)} /></label></div></Modal>}
  </div>;
}
