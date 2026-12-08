import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { formatDateTime } from "../../lib/timezone";
import SettingsNav from "../../components/SettingsNav";
import CountryCodeSelect from "../../components/CountryCodeSelect";
import FormPreview from "../../components/landingForms/FormPreview";
import InstallPanel from "../../components/landingForms/InstallPanel";
import "./LeadSources.css";

const FIELD_META = [
  { key: "full_name", label: "Name" },
  { key: "email", label: "Email ID" },
  { key: "phone", label: "Phone number + country code", note: "used for the AI call" },
  { key: "requirement", label: "Requirement / Query", note: "long text" },
];
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
const TABS = [["fields", "Fields"], ["defaults", "Lead defaults"], ["design", "Design"], ["submissions", "Submissions"]];
const ACCENTS = ["#4f46e5", "#0057a8", "#0ea5e9", "#059669", "#d97706", "#dc2626", "#db2777", "#111827"];
const RESULT_TONE = { created: "ok", duplicate: "warn", test: "amber" };
const DEDUPE = [[0, "Always create a new lead"], [7, "Update lead if seen in last 7 days"], [30, "Update lead if seen in last 30 days"], [90, "Update lead if seen in last 90 days"]];

function Toggle({ checked, onChange, label, disabled }) {
  return <button type="button" className="ls-switch" role="switch" aria-checked={Boolean(checked)} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}><span><span /></span></button>;
}

function FirstForm({ onCreate, creating }) {
  const [name, setName] = useState("");
  const [country, setCountry] = useState("IN");
  return <section className="st-card ls-first">
    <div><h2>Turn every landing page into a source of leads</h2>
      <p className="ls-text" style={{ marginTop: 8 }}>Capture name, email, phone with country code and requirement from any website. Leads arrive with UTM tracking and can get an AI qualification call straight away.</p>
      <ul><li>Works with WordPress, Webflow, Framer, Elementor or custom code</li><li>Hidden UTM tracking shows which campaign brought each lead</li><li>Repeat enquiries and spam are filtered</li></ul></div>
    <form onSubmit={(event) => { event.preventDefault(); onCreate({ name, default_country: country }); }}>
      <p>Create your first form</p>
      <label className="ls-field">Form name<input className="sm-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Diwali launch landing page" /></label>
      <div className="ls-field">Default country code<CountryCodeSelect value={country} onChange={setCountry} showName className="w-full h-11" /></div>
      <button className="st-btn" data-kind="primary" disabled={creating}>{creating ? "Creating…" : "Create form"}</button>
    </form>
  </section>;
}

function Submissions({ wsId, formId, refreshKey }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let live = true;
    api.get(`/workspaces/${wsId}/lead-forms/${formId}/submissions`).then(({ data }) => { if (live) setRows(data.items); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [wsId, formId, refreshKey]);
  if (!rows) return <p className="st-muted" role="status" style={{ marginTop: 12 }}>Loading submissions…</p>;
  if (!rows.length) return <div className="ls-empty" style={{ marginTop: 12 }}>No submissions yet. Install the form or send a test lead.</div>;
  return <div className="st-scroll" style={{ marginTop: 12 }}><table className="ls-table">
    <thead><tr><th scope="col">When</th><th scope="col">Lead</th><th scope="col">Result</th><th scope="col">Campaign</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}>
      <td><span>{formatDateTime(row.created_at)}</span></td>
      <td>{row.name || "No name"}<span>{[row.phone, row.email].filter(Boolean).join(" · ")}</span>{row.error && <span className="ls-req" title={row.error}>{row.error}</span>}</td>
      <td><span className="st-pill" data-tone={RESULT_TONE[row.result]} style={{ display: "inline-flex", textTransform: "capitalize" }}>{row.result}</span></td>
      <td>{row.utm?.utm_source ? <>{row.utm.utm_source}{row.utm.utm_campaign ? <span>{row.utm.utm_campaign}</span> : null}</> : <span>Direct</span>}</td>
      <td>{row.lead_id && <Link to={`/app/w/${wsId}/leads/${row.lead_id}`}>Open lead</Link>}</td>
    </tr>)}</tbody></table></div>;
}

/** Settings > Lead sources > Landing page forms: the forms, the builder for the chosen form, and its install code. */
export default function LeadSourceForms() {
  const { ws } = useOutletContext();
  const wsId = ws.id;
  const [forms, setForms] = useState(null);
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState(null);
  const [tab, setTab] = useState("fields");
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [testing, setTesting] = useState(false);
  const [crm, setCrm] = useState({ states: [], tags: [] });
  const [people, setPeople] = useState([]);
  const [subsKey, setSubsKey] = useState(0);
  const [preview, setPreview] = useState(true);

  const selected = useMemo(() => forms?.find((form) => form.id === selectedId) || null, [forms, selectedId]);
  const dirty = useMemo(() => Boolean(selected && draft && JSON.stringify(pick(selected)) !== JSON.stringify(pick(draft))), [selected, draft]);

  const load = useCallback(async () => {
    const { data } = await api.get(`/workspaces/${wsId}/lead-forms`);
    setForms(data.items);
    setSelectedId((id) => (data.items.some((form) => form.id === id) ? id : data.items[0]?.id || ""));
  }, [wsId]);

  useEffect(() => {
    load().catch((e) => { toast.error(formatError(e.response?.data?.detail)); setForms([]); });
    api.get(`/workspaces/${wsId}/crm/settings`).then(({ data }) => setCrm({ states: data.states || [], tags: (data.tag_library || []).map((tag) => tag.label) })).catch(() => {});
    api.get(`/workspaces/${wsId}/crm/sales-team`).then(({ data }) => setPeople((data.items || []).filter((person) => person.role === "sales_agent" && person.active !== false))).catch(() => {});
  }, [wsId, load]);

  useEffect(() => { setDraft(selected ? structuredClone(selected) : null); }, [selected]);

  const replace = (doc) => setForms((list) => list.map((form) => (form.id === doc.id ? doc : form)));
  const patch = async (body, message) => {
    const { data } = await api.patch(`/workspaces/${wsId}/lead-forms/${selectedId}`, body);
    replace(data);
    if (message) toast.success(message);
    return data;
  };
  const save = async () => {
    setSaving(true);
    try { await patch(pick(draft), "Form saved"); }
    catch (e) { toast.error(formatError(e.response?.data?.detail)); }
    finally { setSaving(false); }
  };
  const create = async (body = {}) => {
    if (dirty && !window.confirm("Discard unsaved changes?")) return;
    setCreating(true);
    try {
      const { data } = await api.post(`/workspaces/${wsId}/lead-forms`, { name: body.name || `Landing page form ${(forms?.length || 0) + 1}`, default_country: body.default_country });
      setForms((list) => [data, ...(list || [])]); setSelectedId(data.id); setTab("fields");
      toast.success("Form created. Customise it, then install it on your site");
    } catch (e) { toast.error(formatError(e.response?.data?.detail)); }
    finally { setCreating(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete “${selected.name}”? Websites using it will stop sending leads. Existing leads stay in SalesMars.`)) return;
    try { await api.delete(`/workspaces/${wsId}/lead-forms/${selectedId}`); toast.success("Form deleted"); await load(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail)); }
  };
  const toggleStatus = async (active) => {
    try { await patch({ status: active ? "active" : "paused" }, active ? "Form is live" : "Form paused"); }
    catch (e) { toast.error(formatError(e.response?.data?.detail)); }
  };
  const sendTest = async () => {
    setTesting(true);
    try {
      const { data } = await api.post(`/workspaces/${wsId}/lead-forms/${selectedId}/test`, {});
      toast.success("Test lead created", { action: { label: "Open", onClick: () => window.open(`/app/w/${wsId}/leads/${data.lead_id}`, "_self") } });
      await load(); setSubsKey((value) => value + 1);
    } catch (e) { toast.error(formatError(e.response?.data?.detail?.message || e.response?.data?.detail)); }
    finally { setTesting(false); }
  };
  const rotate = async () => {
    if (!window.confirm("Rotate this form's key? Update the snippet on your website or submissions will stop.")) return;
    try { const { data } = await api.post(`/workspaces/${wsId}/lead-forms/${selectedId}/rotate-key`); replace(data); toast.success("Key rotated. Copy the new snippet"); }
    catch (e) { toast.error(formatError(e.response?.data?.detail)); }
  };

  const setField = (key, attr, value) => setDraft((d) => ({ ...d, fields: { ...d.fields, [key]: { ...d.fields[key], [attr]: value, ...(attr === "enabled" && !value ? { required: false } : {}) } } }));
  const setGroup = (group, attr, value) => setDraft((d) => ({ ...d, [group]: { ...d[group], [attr]: value } }));
  const formLine = (form) => [form.status === "active" ? "Live" : form.status === "paused" ? "Paused" : "Draft", `${form.stats?.leads || 0} lead${form.stats?.leads === 1 ? "" : "s"}`,
    form.stats?.last_submission_at ? `last ${formatDateTime(form.stats.last_submission_at)}` : "no submissions"].join(" · ");

  const actions = forms?.length > 0 && <>
    {selected && <button type="button" className="st-btn ls-btn" onClick={sendTest} disabled={testing}>{testing ? "Sending…" : "Send test lead"}</button>}
    <button type="button" className="st-btn ls-btn" data-kind="primary" onClick={() => create()} disabled={creating}>{creating ? "Creating…" : "+ New form"}</button></>;

  return <div className="sm st"><div className="ls ls-col" style={{ gap: 20 }}>
    <SettingsNav ws={ws} current="sources" title="Landing page forms" subtitle="Build a form, put it on your page, and every submission becomes a lead." actions={actions} />
    <Link className="ls-back" to={`/app/w/${wsId}/settings/sources/add`}>← Add a lead source</Link>
    {!forms ? <p className="st-muted" role="status">Loading your forms…</p> : forms.length === 0 ? <FirstForm onCreate={create} creating={creating} /> : <div className="ls-tri">
      <section className="st-card"><h2>Your forms</h2>
        <nav aria-label="Forms" className="ls-forms">{forms.map((form) => <button key={form.id} type="button" className="ls-form" aria-current={form.id === selectedId ? "true" : undefined}
          onClick={() => { if (form.id === selectedId) return; if (dirty && !window.confirm("Discard unsaved changes?")) return; setSelectedId(form.id); }}>
          <span>{form.name}</span><span>{formLine(form)}</span></button>)}</nav></section>

      {draft && selected && <section className="st-card" aria-label="Form builder">
        <div className="ls-builder-head">
          <input className="ls-name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} aria-label="Form name" />
          <div role="tablist" aria-label="Form sections" className="ls-tabs">{TABS.map(([key, label]) => <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>
        </div>
        <div className="ls-status">
          <span className="ls-toggle"><Toggle checked={selected.status === "active"} onChange={toggleStatus} label="Form active" />{selected.status === "active" ? "Live" : "Paused"}</span>
          <span>{selected.stats?.submissions || 0} submissions</span><span>{selected.stats?.leads || 0} leads</span><span>{selected.stats?.duplicates || 0} repeat enquiries</span>
          <button type="button" className="ls-mini" data-tone="danger" onClick={remove}>Delete form</button>
        </div>

        {tab === "fields" && <div role="tabpanel" aria-label="Fields">
          <p className="ls-text">Choose what visitors see and what is required. Phone is always required so your AI can call the lead.</p>
          {FIELD_META.map(({ key, label, note }) => { const cfg = draft.fields[key]; return <div key={key} className="ls-row" data-off={cfg.enabled ? undefined : ""}>
            <div><p>{label}</p><p>{[cfg.enabled ? (cfg.required ? "Required" : "Optional") : "Hidden", note].filter(Boolean).join(" · ")}</p></div>
            <span className="ls-toggle">Show<Toggle checked={cfg.enabled} disabled={key === "phone"} onChange={(value) => setField(key, "enabled", value)} label={`Show ${label}`} /></span>
            <span className="ls-toggle">Required<Toggle checked={cfg.required} disabled={key === "phone" || !cfg.enabled} onChange={(value) => setField(key, "required", value)} label={`${label} required`} /></span>
            {cfg.enabled && <div className="ls-row-extra" data-cols={key === "phone" ? "3" : undefined}>
              <label className="ls-field">Label<input className="sm-input" value={cfg.label} onChange={(event) => setField(key, "label", event.target.value)} /></label>
              <label className="ls-field">Placeholder<input className="sm-input" value={cfg.placeholder || ""} onChange={(event) => setField(key, "placeholder", event.target.value)} /></label>
              {key === "phone" && <div className="ls-field">Default country<CountryCodeSelect value={cfg.default_country} onChange={(value) => setField("phone", "default_country", value)} showName className="w-full h-11" /></div>}
            </div>}
          </div>; })}
          <div className="ls-row"><div><p>UTM parameters</p><p>Captured from the page URL, with page URL, referrer, gclid and fbclid.</p></div><span className="st-pill" data-tone="ok">Always on</span>
            <div className="ls-codes" style={{ flexBasis: "100%" }}>{UTM.map((name) => <code key={name}>{name}</code>)}</div></div>
        </div>}

        {tab === "defaults" && <div role="tabpanel" aria-label="Lead defaults">
          <p className="ls-text">Applied to every lead from this form.</p>
          <div className="ls-g2" style={{ marginTop: 12 }}>
            <label className="ls-field">Lead source label<input className="sm-input" value={draft.defaults.source_label} onChange={(event) => setGroup("defaults", "source_label", event.target.value)} /></label>
            <label className="ls-field">Pipeline stage for new leads<select className="sm-input" value={draft.defaults.status} onChange={(event) => setGroup("defaults", "status", event.target.value)}>{(crm.states.length ? crm.states : [{ key: "new", label: "New" }]).map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select></label>
            <label className="ls-field">Assign to<select className="sm-input" value={draft.defaults.assign_to || ""} onChange={(event) => setGroup("defaults", "assign_to", event.target.value)}><option value="">Nobody (unassigned)</option>{people.length > 0 && <option value="round_robin">Round-robin across sales team</option>}{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
            <label className="ls-field">Repeat submissions<select className="sm-input" value={draft.defaults.dedupe_days} onChange={(event) => setGroup("defaults", "dedupe_days", Number(event.target.value))}>{DEDUPE.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          <p className="ls-sub">Tags</p>
          <div className="ls-chips">{crm.tags.map((tag) => { const on = draft.defaults.tags.includes(tag); return <button key={tag} type="button" className="ls-chip" aria-pressed={on} onClick={() => setGroup("defaults", "tags", on ? draft.defaults.tags.filter((item) => item !== tag) : [...draft.defaults.tags, tag])}>{tag}</button>; })}
            {crm.tags.length === 0 && <span className="ls-text">No tags in your CRM setup yet.</span>}</div>
          <div className="ls-row" style={{ marginTop: 8 }}><div><p>Trigger AI qualification call</p><p>Your voice agent calls new leads using your calling settings.</p></div>
            <Toggle checked={draft.defaults.trigger_ai_call} onChange={(value) => setGroup("defaults", "trigger_ai_call", value)} label="Trigger AI qualification call" /></div>
          <p className="ls-sub">After submit</p>
          <div className="ls-g2" style={{ marginTop: 8 }}>{[["message", "Show a thank-you message"], ["redirect", "Redirect to a page"]].map(([value, label]) => <label key={value} className="ls-radio" data-on={draft.after_submit.mode === value ? "" : undefined}>
            <input type="radio" name="after" checked={draft.after_submit.mode === value} onChange={() => setGroup("after_submit", "mode", value)} />{label}</label>)}</div>
          <div style={{ marginTop: 10 }}>{draft.after_submit.mode === "message"
            ? <textarea className="sm-input" rows={2} value={draft.after_submit.message} onChange={(event) => setGroup("after_submit", "message", event.target.value)} aria-label="Thank-you message" />
            : <input className="sm-input" value={draft.after_submit.redirect_url} onChange={(event) => setGroup("after_submit", "redirect_url", event.target.value)} placeholder="https://yoursite.com/thank-you" aria-label="Redirect URL" />}</div>
        </div>}

        {tab === "design" && <div role="tabpanel" aria-label="Design">
          <p className="ls-text">Applies to the form SalesMars draws (share page, iframe and JavaScript form).</p>
          <div className="ls-col" style={{ gap: 12, marginTop: 12 }}>
            <label className="ls-field">Heading<input className="sm-input" value={draft.appearance.title} onChange={(event) => setGroup("appearance", "title", event.target.value)} /></label>
            <label className="ls-field">Subheading<input className="sm-input" value={draft.appearance.subtitle} onChange={(event) => setGroup("appearance", "subtitle", event.target.value)} /></label>
            <div className="ls-g2">
              <label className="ls-field">Button text<input className="sm-input" value={draft.appearance.button_label} onChange={(event) => setGroup("appearance", "button_label", event.target.value)} /></label>
              <div className="ls-field">Theme<div className="ls-tabs" role="group" aria-label="Theme">{["light", "dark"].map((theme) => <button key={theme} type="button" aria-pressed={draft.appearance.theme === theme} onClick={() => setGroup("appearance", "theme", theme)} style={{ flex: 1, textTransform: "capitalize" }}>{theme}</button>)}</div></div>
            </div>
            <div className="ls-field">Accent colour<div className="ls-swatches">
              {ACCENTS.map((color) => <button key={color} type="button" className="ls-swatch" aria-label={`Accent ${color}`} aria-pressed={draft.appearance.accent_color === color} onClick={() => setGroup("appearance", "accent_color", color)}><span style={{ background: color }} /></button>)}
              <label className="ls-custom"><input type="color" value={draft.appearance.accent_color} onChange={(event) => setGroup("appearance", "accent_color", event.target.value)} aria-label="Custom accent colour" />{draft.appearance.accent_color}</label></div></div>
            <div className="ls-row"><div><p>Rounded corners</p><p>Softer fields and button.</p></div><Toggle checked={draft.appearance.rounded !== false} onChange={(value) => setGroup("appearance", "rounded", value)} label="Rounded corners" /></div>
          </div>
        </div>}

        {tab === "submissions" && <div role="tabpanel" aria-label="Submissions"><Submissions wsId={wsId} formId={selectedId} refreshKey={subsKey} /></div>}

        {tab !== "submissions" && <>
          <div className="ls-actions">
            <button type="button" className="st-btn" data-kind="primary" onClick={save} disabled={saving || !dirty}>{saving ? "Saving…" : "Save form"}</button>
            {dirty && <button type="button" className="st-btn" onClick={() => setDraft(structuredClone(selected))}>Discard</button>}
            <button type="button" className="st-btn" aria-expanded={preview} onClick={() => setPreview(!preview)}>{preview ? "Hide preview" : "Preview"}</button>
            {dirty && <span role="status">You have unsaved changes</span>}
          </div>
          {preview && <div className="ls-preview"><p>LIVE PREVIEW</p><FormPreview form={draft} /></div>}
        </>}
      </section>}

      {draft && selected && <section className="st-card" aria-label="Get code"><h2>Get code</h2>
        <InstallPanel form={draft} dirty={dirty} onOriginsChange={(origins) => setDraft({ ...draft, allowed_origins: origins })} onRotate={rotate} /></section>}
    </div>}
  </div></div>;
}

function pick(form) {
  if (!form) return null;
  const { name, fields, defaults, appearance, after_submit, allowed_origins } = form;
  return { name, fields, defaults, appearance, after_submit, allowed_origins };
}
