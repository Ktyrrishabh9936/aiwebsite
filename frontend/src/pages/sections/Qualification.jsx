import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api from "../../lib/api";
import "../../styles/salesmars.css";
import "./Crew.css";

const inputClass = "cw-input";
const buttonClass = "cw-btn";
const ruleGroups = { mandatory_qualification_criteria: "Mandatory rules (all must pass)", disqualification_criteria: "Disqualifying rules (any match stops qualification)", qualification_criteria: "Product fit criteria", special_rules: "Additional mandatory rules" };
const sample = { product_fit: true, eligibility: true, buying_intent: "high", purchase_timeline: "immediate", decision_maker_status: "decision_maker" };
const profileDraft = (catalog, profile) => Object.fromEntries(Object.keys(catalog.template).map((key) => [key, profile?.[key] ?? catalog.template[key]]));
export function qualificationError(error) {
  const detail = error.response?.data?.detail;
  return Array.isArray(detail) ? detail.map((e) => `${e.loc?.slice(1).join(".")}: ${e.msg}`).join("; ") : typeof detail === "string" ? detail : error.message || "Request failed";
}
function Field({ label, children }) { return <label className="cw-label"><span>{label}</span>{children}</label>; }
function RuleList({ title, rules, onChange }) {
  const set = (index, field, value) => onChange(rules.map((r, i) => i === index ? { ...r, [field]: value } : r));
  return <section className="ql-stack"><h3 className="ql-h3">{title}</h3>{rules.map((rule, i) => <div key={i} className="ql-rule cw-g3">
    <Field label="Fact"><input className={inputClass} value={rule.field} placeholder="budget.value or attributes.seats" onChange={(e) => set(i, "field", e.target.value)} /></Field>
    <Field label="Comparison"><select className={inputClass} value={rule.operator} onChange={(e) => set(i, "operator", e.target.value)}>{["eq", "ne", "gte", "lte", "gt", "lt", "contains", "in", "exists"].map((op) => <option key={op}>{op}</option>)}</select></Field>
    <Field label="Value (text, number, true/false or JSON list)"><input className={inputClass} value={typeof rule.value === "string" ? rule.value : JSON.stringify(rule.value)} onChange={(e) => { let v = e.target.value; try { v = JSON.parse(v); } catch {} set(i, "value", v); }} /></Field>
    <Field label="Reason"><input className={inputClass} value={rule.reason || ""} onChange={(e) => set(i, "reason", e.target.value)} /></Field><button type="button" className="cw-btn" style={{ alignSelf: "end" }} onClick={() => onChange(rules.filter((_, j) => j !== i))}>Remove rule</button>
  </div>)}<button type="button" className={buttonClass} onClick={() => onChange([...rules, { field: "product_fit", operator: "eq", value: true, reason: "" }])}>Add rule</button></section>;
}

export default function Qualification() {
  const { ws, refresh } = useOutletContext();
  const base = `/workspaces/${ws.id}/crm/qualification`;
  const [catalog, setCatalog] = useState(null);
  const [draft, setDraft] = useState(null);
  const [selected, setSelected] = useState("");
  const [callingSettings, setCallingSettings] = useState({ call_mode: "manual", initial_delay_seconds: 300, timezone: "Asia/Kolkata", calling_window: { start: "09:30", end: "19:00" } });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [facts, setFacts] = useState(JSON.stringify(sample, null, 2));
  const [outcome, setOutcome] = useState("CONNECTED");
  const [preview, setPreview] = useState(null);
  const load = useCallback(async () => {
    try { const { data } = await api.get(`${base}/profiles`); setCatalog(data); return data; }
    catch (e) { setError(qualificationError(e)); return null; }
  }, [base]);
  useEffect(() => {
    setCatalog(null); setDraft(null); setSelected(""); setError("");
    load().then((data) => {
      if (!data) return;
      const savedDefault = data.profiles.find((profile) => profile.id === data.default_profile_id);
      if (data.calling_settings) setCallingSettings(data.calling_settings);
      setSelected(savedDefault?.id || "");
      setDraft(profileDraft(data, savedDefault));
    });
  }, [load]);
  const saveCallingSettings = async () => {
    setBusy(true); setError("");
    try {
      const { data } = await api.put(`${base}/calling-settings`, callingSettings);
      setCallingSettings(data);
      toast.success("Qualification call mode saved");
    } catch (e) { setError(qualificationError(e)); }
    finally { setBusy(false); }
  };
  const set = (key, value) => { setDraft((d) => ({ ...d, [key]: value })); setPreview(null); };
  const choose = (id) => {
    const source = catalog.profiles.find((p) => p.id === id) || catalog.template;
    setSelected(id); setDraft(profileDraft(catalog, source)); setPreview(null); setError("");
  };
  const save = async (makeDefault = false) => {
    setBusy(true); setError("");
    try {
      const { data } = selected ? await api.put(`${base}/profiles/${selected}`, draft) : await api.post(`${base}/profiles`, draft);
      // Remember a successful save even if setting the default fails afterward.
      setSelected(data.id);
      setCatalog((current) => ({ ...current, profiles: [data, ...current.profiles.filter((p) => p.id !== data.id)] }));
      setDraft(profileDraft(catalog, data));
      if (makeDefault) await api.post(`${base}/profiles/${data.id}/default`);
      await load(); await refresh(); toast.success(makeDefault ? "Profile saved as workspace default" : "Qualification profile saved");
    } catch (e) { setError(qualificationError(e)); }
    finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true); setError("");
    try { const { data } = await api.post(`${base}/preview`, { profile: draft, call: { provider: "preview", provider_call_id: "preview", lead_id: "preview", outcome_hint: outcome, extracted_data: JSON.parse(facts) } }); setPreview(data); }
    catch (e) { setError(qualificationError(e)); } finally { setBusy(false); }
  };
  return <div className="sm cw ql">
    <header className="cw-head"><div><h1>Lead qualification</h1><p>Your selected voice provider runs the call. Arevei evaluates the facts, applies your rules, and updates the CRM.</p></div><div className="cw-actions"><Link className="cw-btn" data-size="lg" to={`/app/w/${ws.id}/agents`}>← AI crew</Link></div></header>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!catalog && <button className={buttonClass} onClick={() => load().then((data) => { if (data) setDraft(profileDraft(data)); })}>Load qualification profiles</button>}
    {catalog && draft && <>
      <section className="cw-card ql-stack">
        <div><h2 className="ql-h2">New lead calling</h2><p className="cw-small">Choose what happens after a lead is created. This setting is saved for the workspace.</p></div>
        <div className="cw-g3">
          {["automatic", "scheduled", "manual"].map((mode) => <label key={mode} className="ql-mode" data-on={callingSettings.call_mode === mode || undefined}><input type="radio" className="ql-radio" name="call-mode" value={mode} checked={callingSettings.call_mode === mode} onChange={() => setCallingSettings({ ...callingSettings, call_mode: mode })} /><span className="ql-cap">{mode}</span><p className="cw-small">{mode === "automatic" ? "Call every new lead after the selected delay." : mode === "scheduled" ? "Queue new leads for the next daily calling time." : "Only call when a user clicks the call button."}</p></label>)}
        </div>
        {callingSettings.call_mode === "automatic" && <Field label="Call after lead creation"><select aria-label="Automatic call delay" className={inputClass} value={callingSettings.initial_delay_seconds} onChange={(e) => setCallingSettings({ ...callingSettings, initial_delay_seconds: Number(e.target.value) })}><option value={0}>Instant</option><option value={30}>30 seconds</option><option value={60}>1 minute</option><option value={300}>5 minutes</option></select></Field>}
        {callingSettings.call_mode === "scheduled" && <div className="cw-g2"><Field label="Daily calling time"><input aria-label="Daily calling time" type="time" className={inputClass} value={callingSettings.calling_window?.start || "09:30"} onChange={(e) => setCallingSettings({ ...callingSettings, calling_window: { ...(callingSettings.calling_window || {}), start: e.target.value } })} /></Field><Field label="Timezone"><input className={inputClass} value={callingSettings.timezone || "Asia/Kolkata"} onChange={(e) => setCallingSettings({ ...callingSettings, timezone: e.target.value })} /></Field></div>}
        <button type="button" disabled={busy} className={buttonClass} onClick={saveCallingSettings}>Save call mode</button>
      </section>
      <section className="cw-card ql-stack"><Field label="Product / campaign profile"><select className={inputClass} disabled={busy} value={selected} onChange={(e) => choose(e.target.value)}><option value="">New profile</option>{catalog.profiles.map((p) => <option key={p.id} value={p.id}>{p.product_name}{catalog.default_profile_id === p.id ? " (workspace default)" : ""}</option>)}</select></Field><p className="cw-small">Selection order: lead override, campaign profile, workspace default. Calls keep a snapshot of the profile used.</p><p className="cw-small">Webhook authentication: {catalog.callback_authentication}. This indicates configuration, not a successful live call.</p>{!catalog.default_profile_id && <p className="cw-note">Set a default profile to enable automatic qualification for leads without an assigned campaign profile. Until then, connected calls require review.</p>}
      {catalog.legacy_config?.criteria?.length > 0 && <details className="ql-stack"><summary className="ql-sum">Previous rules to review</summary><p className="cw-muted">Your previous text rules are preserved here. Recreate them as explicit comparisons below, then save a default profile. They are not applied by the new engine.</p><pre className="ql-pre">{JSON.stringify(catalog.legacy_config, null, 2)}</pre></details>}</section>
      <div className="cw-split ql-split">
        <fieldset disabled={busy} className="cw-card ql-stack">
          <h2 className="ql-h2">Product and rules</h2>
          <Field label="Voice provider"><select className={inputClass} value={draft.voice_provider || "plivo"} onChange={(e) => set("voice_provider", e.target.value)}><option value="plivo">Plivo</option><option value="sarvam">Sarvam</option></select></Field>
          <p className="cw-small">Voice provider is independent of the AI model. <Link className="ql-link" to={`/app/w/${ws.id}/settings/voice`}>Configure workspace credentials</Link></p>
          <div className="cw-g2">{[["product_name", "Product / service name"], ["campaign_id", "Campaign ID (optional)"], ["product_description", "Description"], ["target_customer", "Target customer"]].map(([key, label]) => <Field key={key} label={label}><input className={inputClass} value={draft[key] || ""} onChange={(e) => set(key, e.target.value || (key === "campaign_id" ? null : ""))} /></Field>)}</div>
          <div className="cw-g3">{["min", "max", "currency"].map((key) => <Field key={key} label={`Price ${key}`}><input className={inputClass} type={key === "currency" ? "text" : "number"} value={draft.price_range[key] ?? ""} onChange={(e) => set("price_range", { ...draft.price_range, [key]: e.target.value === "" ? null : key === "currency" ? e.target.value : Number(e.target.value) })} /></Field>)}</div>
          <Field label="Service locations (comma separated; exact matches)"><input className={inputClass} value={draft.service_locations.join(",")} onChange={(e) => set("service_locations", e.target.value ? e.target.value.split(",") : [])} /></Field>
          <Field label="Required facts (comma separated)"><input className={inputClass} value={draft.required_information.join(",")} onChange={(e) => set("required_information", e.target.value ? e.target.value.split(",") : [])} /></Field>
          <p className="cw-small">Unknown facts stay unknown. A failed mandatory rule blocks qualification regardless of score. A minimum price requires a known budget in the same currency.</p>
          {Object.entries(ruleGroups).map(([key, title]) => <RuleList key={key} title={title} rules={draft[key]} onChange={(value) => set(key, value)} />)}
          <details className="ql-stack"><summary className="ql-sum">Scoring weights and thresholds</summary><div className="cw-g2">{Object.entries(draft.weights).map(([key, value]) => <Field key={key} label={key.replaceAll("_", " ")}><input type="number" min="0" max="100" className={inputClass} value={value} onChange={(e) => set("weights", { ...draft.weights, [key]: Number(e.target.value) })} /></Field>)}{["qualified_threshold", "sales_ready_threshold"].map((key) => <Field key={key} label={key.replaceAll("_", " ")}><input type="number" className={inputClass} value={draft[key]} onChange={(e) => set(key, Number(e.target.value))} /></Field>)}</div><p className="cw-small">Weights must total 100. Intent: high / medium / low. Timeline: immediate / soon / later. Decision: decision_maker / shared / not_decision_maker.</p></details>
          <div className="cw-actions"><button type="button" className={buttonClass} onClick={() => save(false)}>Save profile</button><button type="button" className="cw-btn" data-kind="primary" onClick={() => save(true)}>Save as workspace default</button></div>
        </fieldset>
        <div className="cw-col">
          <fieldset disabled={busy} className="cw-card ql-stack"><h2 className="ql-h2">Actions and retries</h2><Field label="Action when qualified"><select className={inputClass} value={draft.desired_next_action} onChange={(e) => set("desired_next_action", e.target.value)}>{draft.available_next_actions.map((action) => <option key={action}>{action}</option>)}</select></Field><Field label="Available actions (comma separated)"><input className={inputClass} value={draft.available_next_actions.join(",")} onChange={(e) => set("available_next_actions", e.target.value.split(","))} /></Field><Field label="Maximum call attempts"><input className={inputClass} type="number" min="1" max="20" value={draft.retry.max_attempts} onChange={(e) => set("retry", { ...draft.retry, max_attempts: Number(e.target.value) })} /></Field>{["NO_ANSWER", "BUSY", "SWITCHED_OFF", "UNREACHABLE", "TECHNICAL_ISSUE", "DROPPED_CALL"].map((outcome) => <Field key={outcome} label={`${outcome.replaceAll("_", " ")} delay (minutes)`}><input className={inputClass} type="number" min="1" placeholder="No automatic retry" value={draft.retry.retry_rules.find((r) => r.outcome === outcome)?.delay_minutes ?? ""} onChange={(e) => set("retry", { ...draft.retry, retry_rules: [...draft.retry.retry_rules.filter((r) => r.outcome !== outcome), ...(e.target.value ? [{ outcome, delay_minutes: Number(e.target.value) }] : [])] })} /></Field>)}<p className="cw-small">Retries use the CRM calling window and workflow switch. Sales actions create reviewable tasks. DND always blocks future calls.</p></fieldset>
          <section className="cw-card ql-stack"><h2 className="ql-h2">Test your rules</h2><p className="cw-small">Preview only. No call, AI request, task, or CRM update.</p><Field label="Call outcome"><select className={inputClass} value={outcome} onChange={(e) => setOutcome(e.target.value)}>{["CONNECTED", "NO_ANSWER", "BUSY", "INVALID_NUMBER", "CALLBACK_REQUESTED", "DND_REQUESTED"].map((v) => <option key={v}>{v}</option>)}</select></Field><Field label="Sample facts (JSON)"><textarea className="cw-input ql-mono" rows={10} value={facts} onChange={(e) => setFacts(e.target.value)} /></Field><button disabled={busy} className={buttonClass} onClick={test}>Preview decision</button>{preview && <div role="status" className="ql-stack"><strong>{preview.lead_status.replaceAll("_", " ")}</strong><p>Score: {preview.qualification_score ?? "Not scored"} · {preview.lead_temperature || "No temperature"}</p><p>{preview.disqualification_reason || preview.qualification_reason}</p><p>Next: {preview.next_action}</p>{preview.missing_information.length > 0 && <p>Missing: {preview.missing_information.join(", ")}</p>}</div>}</section>
        </div>
      </div>
    </>}
  </div>;
}
