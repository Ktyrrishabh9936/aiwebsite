import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import api from "../../../lib/api";
import "../Crew.css";
import { Lines, Card } from "../../../components/Skeleton";

const inputClass = "cw-input";
const buttonClass = "cw-btn";
const ruleGroups = { mandatory_qualification_criteria: "Mandatory rules (all must pass)", disqualification_criteria: "Disqualifying rules (any match stops qualification)", qualification_criteria: "Product fit criteria", special_rules: "Additional mandatory rules" };
const sample = { product_fit: true, eligibility: true, buying_intent: "high", purchase_timeline: "immediate", decision_maker_status: "decision_maker" };
const profileDraft = (catalog, profile) => Object.fromEntries(Object.keys(catalog.template).map((key) => [key, profile?.[key] ?? catalog.template[key]]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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

/** The questions the calling agent asks on a first call. Saved as one list (onboarding quick-start). */
function Questions({ wsId }) {
  const [saved, setSaved] = useState(null);
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`/workspaces/${wsId}/onboarding/quick-start`).then(({ data }) => { setSaved(data.questions || []); setList(data.questions || []); }).catch(() => { setSaved([]); setList([]); }); }, [wsId]);
  const cleaned = list.map((item) => item.trim()).filter(Boolean);
  const save = async (event) => {
    event.preventDefault(); setBusy(true);
    try { await api.put(`/workspaces/${wsId}/onboarding/quick-start`, { questions: cleaned }); setSaved(cleaned); setList(cleaned); toast.success("Questions saved"); }
    catch (e) { toast.error(qualificationError(e)); }
    finally { setBusy(false); }
  };
  return <form className="cw-card ql-stack" onSubmit={save} aria-label="Qualification questions">
    <div><h2 className="ql-h2">Questions on the first call</h2><p className="cw-small">The calling agent asks these on the first call with a lead. Up to 8.</p></div>
    {!saved ? <div className="sk-stack" role="status" aria-label="Loading questions"><Lines count={4} /></div> : <>
      {list.length === 0 && <p className="cw-muted">No questions saved yet.</p>}
      <ol className="cw-questions">{list.map((question, index) => <li key={index}><span>{index + 1}</span>
        <input className="cw-input" data-size="sm" aria-label={`Question ${index + 1}`} maxLength={200} value={question} onChange={(event) => setList(list.map((item, i) => (i === index ? event.target.value : item)))} />
        <button type="button" className="cw-text" aria-label={`Remove question ${index + 1}`} onClick={() => setList(list.filter((_, i) => i !== index))}>Remove</button></li>)}</ol>
      <div className="cw-actions">{list.length < 8 && <button type="button" className="cw-add" onClick={() => setList([...list, ""])}>+ Add question</button>}
        <button type="submit" className="cw-btn" data-kind="primary" disabled={busy || same(cleaned, saved)}>{busy ? "Saving…" : "Save questions"}</button></div>
    </>}
  </form>;
}

export default function CrmQualification({ ws, refresh }) {
  const base = `/workspaces/${ws.id}/crm/qualification`;
  const [catalog, setCatalog] = useState(null);
  const [draft, setDraft] = useState(null);
  const [selected, setSelected] = useState("");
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
      setSelected(savedDefault?.id || "");
      setDraft(profileDraft(data, savedDefault));
    });
  }, [load]);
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
      await load(); await refresh?.(); toast.success(makeDefault ? "Profile saved as workspace default" : "Qualification profile saved");
    } catch (e) { setError(qualificationError(e)); }
    finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true); setError("");
    try { const { data } = await api.post(`${base}/preview`, { profile: draft, call: { provider: "preview", provider_call_id: "preview", lead_id: "preview", outcome_hint: outcome, extracted_data: JSON.parse(facts) } }); setPreview(data); }
    catch (e) { setError(qualificationError(e)); } finally { setBusy(false); }
  };
  return <div className="cw ql cs-stack">
    <Questions wsId={ws.id} />
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!catalog && !error && <div className="sk-stack" role="status" aria-label="Loading qualification profiles"><Card height={160} lines={3} /></div>}
    {catalog && draft && <>
      <section className="cw-card ql-stack">
        <div><h2 className="ql-h2">Qualification profile</h2><p className="cw-small">After each call, SalesMars checks the facts against these rules and moves the lead to the right stage. Calling, hours and retries are under <Link className="ql-link" to={`/app/w/${ws.id}/settings/crm/calling`}>Calling</Link>.</p></div>
        <Field label="Product / campaign profile"><select className={inputClass} disabled={busy} value={selected} onChange={(e) => choose(e.target.value)}><option value="">New profile</option>{catalog.profiles.map((p) => <option key={p.id} value={p.id}>{p.product_name}{catalog.default_profile_id === p.id ? " (workspace default)" : ""}</option>)}</select></Field>
        <p className="cw-small">Selection order: lead override, campaign profile, workspace default. Calls keep a snapshot of the profile used.</p>
        {!catalog.default_profile_id && <p className="cw-note">Set a default profile to enable automatic qualification for leads without an assigned campaign profile. Until then, connected calls require review.</p>}
        {catalog.legacy_config?.criteria?.length > 0 && <details className="ql-stack"><summary className="ql-sum">Previous rules to review</summary><p className="cw-muted">Your previous text rules are preserved here. Recreate them as explicit comparisons below, then save a default profile. They are not applied by the new engine.</p><pre className="ql-pre">{JSON.stringify(catalog.legacy_config, null, 2)}</pre></details>}
      </section>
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
          <fieldset disabled={busy} className="cw-card ql-stack"><h2 className="ql-h2">Action when qualified</h2><Field label="Action when qualified"><select className={inputClass} value={draft.desired_next_action} onChange={(e) => set("desired_next_action", e.target.value)}>{draft.available_next_actions.map((action) => <option key={action}>{action}</option>)}</select></Field><Field label="Available actions (comma separated)"><input className={inputClass} value={draft.available_next_actions.join(",")} onChange={(e) => set("available_next_actions", e.target.value.split(","))} /></Field><p className="cw-small">Sales actions create reviewable tasks. DND always blocks future calls. Saved with the profile.</p></fieldset>
          <section className="cw-card ql-stack"><h2 className="ql-h2">Test your rules</h2><p className="cw-small">Preview only. No call, AI request, task, or CRM update.</p><Field label="Call outcome"><select className={inputClass} value={outcome} onChange={(e) => setOutcome(e.target.value)}>{["CONNECTED", "NO_ANSWER", "BUSY", "INVALID_NUMBER", "CALLBACK_REQUESTED", "DND_REQUESTED"].map((v) => <option key={v}>{v}</option>)}</select></Field><Field label="Sample facts (JSON)"><textarea className="cw-input ql-mono" rows={10} value={facts} onChange={(e) => setFacts(e.target.value)} /></Field><button type="button" disabled={busy} className={buttonClass} onClick={test}>Preview decision</button>{preview && <div role="status" className="ql-stack"><strong>{preview.lead_status.replaceAll("_", " ")}</strong><p>Score: {preview.qualification_score ?? "Not scored"} · {preview.lead_temperature || "No temperature"}</p><p>{preview.disqualification_reason || preview.qualification_reason}</p><p>Next: {preview.next_action}</p>{preview.missing_information.length > 0 && <p>Missing: {preview.missing_information.join(", ")}</p>}</div>}</section>
        </div>
      </div>
    </>}
  </div>;
}
