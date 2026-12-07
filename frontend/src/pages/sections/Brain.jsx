import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useOutletContext, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import BrainConversation from "../../components/BrainConversation";
import "../../styles/salesmars.css";
import "./Brain.css";

export const BRAIN_TEMPLATE = {
  business_profile: { company_name: "", industry: "", description: "", offers: [""], pricing_summary: "", locations: [""], founders: [""] },
  organization: { company_name: "", logo_url: "", address: "", phone: "", email: "", website: "", tax_number: "", bank_details: "", authorized_signatory: "",
    receipt_prefix: "", invoice_prefix: "", document_accent_color: "", document_text_color: "", document_muted_color: "", document_table_header_color: "" },
  brand_identity: { voice: "", personality: "", tone_words: [""], approved_wording: [""] },
  audience: { icps: [{ name: "", pains: [""], motivations: [""], objections: [""] }], buying_triggers: [""] },
  goals_constraints: { kpis: [""], priorities: [""], restrictions: [""], publishing_cadence: "" },
  evidence: { summary: "", testimonials: [""], differentiators: [""] },
  decision_memory: { approved: [""], rejected: [""], notes: [""] },
};
const COLOURS = [["document_accent_color", "Accent"], ["document_text_color", "Text"], ["document_muted_color", "Muted"], ["document_table_header_color", "Table header"]];
const DOCUMENT_FIELDS = [["company_name", "Legal company name"], ["website", "Website"], ["phone", "Phone"], ["email", "Email"], ["tax_number", "Tax number"], ["authorized_signatory", "Authorised signatory"],
  ["receipt_prefix", "Receipt prefix"], ["invoice_prefix", "Invoice prefix"], ["logo_url", "Logo URL"]];
const MEMORY = [["notes", "Note"], ["approved", "Approved"], ["rejected", "Rejected"]];
const ICP_PARTS = [["pains", "PAINS"], ["motivations", "MOTIVATIONS"], ["objections", "OBJECTIONS"]];

const clone = (value) => JSON.parse(JSON.stringify(value ?? {}));
function mergeTemplate(template, source) {
  if (Array.isArray(template)) return Array.isArray(source) && source.length ? source.map((item) => mergeTemplate(template[0] ?? "", item)) : typeof source === "string" && source.trim() ? [source] : clone(template);
  if (template && typeof template === "object") {
    const out = {};
    const from = source && typeof source === "object" && !Array.isArray(source) ? source : {};
    for (const [key, value] of Object.entries(template)) out[key] = mergeTemplate(value, from[key]);
    for (const [key, value] of Object.entries(from)) if (!(key in out) && !key.startsWith("_")) out[key] = value;
    return out;
  }
  return source == null ? template : typeof template === "string" && typeof source !== "string" ? (Array.isArray(source) ? source.join(" · ") : String(source)) : source;
}
function withOrganizationFallback(brain, websiteUrl = "") {
  const source = brain || {}, profile = source.business_profile || {}, organization = source.organization || {};
  return { ...source, organization: { ...organization, company_name: organization.company_name || profile.company_name || "", website: organization.website || source._source_url || websiteUrl || "" } };
}
function stripEmpty(value) {
  const keep = (item) => (Array.isArray(item) ? item.length > 0 : item && typeof item === "object" ? Object.keys(item).length > 0 : String(item ?? "").trim() !== "");
  if (Array.isArray(value)) return value.map(stripEmpty).filter(keep);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, stripEmpty(item)]).filter(([, item]) => keep(item)));
  return typeof value === "string" ? value.trim() : value;
}
const filled = (value) => Object.keys(stripEmpty(value) || {}).length > 0;
const items = (list) => (Array.isArray(list) ? list : []).map((item, index) => [String(item ?? ""), index]).filter(([item]) => item.trim());
const host = (url) => String(url || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");

function Text({ label, value, onChange, area, type = "text" }) {
  return <label className="bn-field">{label}{area ? <textarea rows={3} value={value ?? ""} onChange={(event) => onChange(event.target.value)} />
    : <input type={type} value={value ?? ""} onChange={(event) => onChange(event.target.value)} />}</label>;
}
/** Several short items edited in one box, as on the design: "A · B · C". A semicolon also starts a new item. */
function Joined({ label, values, onChange }) {
  return <label className="bn-field">{label}<input type="text" title="Separate several items with a semicolon" value={(values || []).join(" · ")}
    onChange={(event) => onChange(event.target.value.split(/\s*[·;]\s*/))} /></label>;
}
function Lines({ label, values, onChange }) {
  return <label className="bn-field">{label}<textarea rows={3} placeholder="One per line" value={(values || []).join("\n")} onChange={(event) => onChange(event.target.value.split("\n"))} /></label>;
}
function Chips({ label, tone, values, onChange }) {
  const [text, setText] = useState("");
  const add = () => { if (text.trim()) { onChange([...(values || []).filter((item) => String(item ?? "").trim()), text.trim()]); setText(""); } };
  return <div>{tone ? <p className="bn-tag" data-tone={tone}>{label}</p> : <p className="bn-label">{label}</p>}
    <div className="bn-chips">{items(values).map(([item, index]) => <span key={index} className="bn-chip">{item}<button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(values.filter((_, i) => i !== index))}>×</button></span>)}
      <input className="bn-chip-add" aria-label={`Add to ${label.toLowerCase()}`} placeholder="+ Add" value={text} onChange={(event) => setText(event.target.value)} onBlur={add}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} /></div></div>;
}

export default function Brain() {
  const { ws, refresh } = useOutletContext();
  const [params] = useSearchParams();
  const brain = useMemo(() => withOrganizationFallback(ws.brain || {}, ws.website_url), [ws.brain, ws.website_url]);
  const [draft, setDraft] = useState(() => mergeTemplate(BRAIN_TEMPLATE, brain));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [section, setSection] = useState("org");
  const [coach, setCoach] = useState(false);
  const [json, setJson] = useState(null);
  const [memo, setMemo] = useState({ kind: "notes", text: "" });
  const [versions, setVersions] = useState(null);
  useEffect(() => { setDraft(mergeTemplate(BRAIN_TEMPLATE, brain)); setDirty(false); }, [brain]);
  const loadVersions = () => api.get(`/workspaces/${ws.id}/brain/versions`).then(({ data }) => setVersions(data)).catch(() => setVersions(null));
  useEffect(() => { loadVersions(); }, [ws.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (params.get("tab") === "sales") return <Navigate to="strategy" replace />;
  const base = `/app/w/${ws.id}`;
  const building = ws.brain_status === "building";
  const set = (domain, key, value) => { setDraft((current) => ({ ...current, [domain]: { ...current[domain], [key]: value } })); setDirty(true); };
  const setIcp = (index, key, value) => set("audience", "icps", draft.audience.icps.map((icp, i) => (i === index ? { ...icp, [key]: value } : icp)));
  const put = async (next, message) => {
    setBusy("save");
    try {
      await api.put(`/workspaces/${ws.id}/brain`, { brain: { ...next, _source_url: brain._source_url, _pages_crawled: brain._pages_crawled } });
      await refresh(); loadVersions(); toast.success(message); return true;
    } catch (e) { toast.error(formatError(e.response?.data?.detail || "The brain could not be saved. Try again.")); return false; }
    finally { setBusy(""); }
  };
  const save = () => put(stripEmpty(draft), "Business brain saved");
  const saveJson = async () => {
    let parsed;
    try { parsed = JSON.parse(json); } catch { toast.error("This is not valid JSON. Fix it and save again."); return; }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) { toast.error("The brain must be a JSON object."); return; }
    if (await put(parsed, "Business brain saved")) setJson(null);
  };
  const retrain = async () => {
    if (!window.confirm("Read the website again and rebuild the business brain? Your edits may be replaced; the brain as it is now stays in version history.")) return;
    setBusy("train");
    try { await api.post(`/workspaces/${ws.id}/rebrain`); await refresh(); toast.success("Reading the website. The business brain updates in a few minutes."); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || "Re-training could not start.")); }
    finally { setBusy(""); }
  };
  const addMemory = (event) => {
    event.preventDefault();
    if (!memo.text.trim()) return;
    set("decision_memory", memo.kind, [...(draft.decision_memory[memo.kind] || []).filter((item) => String(item ?? "").trim()), memo.text.trim()]);
    setMemo({ ...memo, text: "" });
  };

  const { business_profile: profile, organization, brand_identity: brand, audience, goals_constraints: goals, evidence, decision_memory: memory } = draft;
  const icps = audience.icps.map((icp, index) => [icp, index]);
  const memories = MEMORY.flatMap(([kind, label]) => items(memory[kind]).map(([text, index]) => ({ kind, label, text, index })));
  const mark = (value) => (filled(value) ? ["done", "✓"] : ["add", "Add"]);
  const NAV = [["org", "Organisation", mark(profile)], ["brand", "Brand identity", mark(brand)],
    ["aud", "Audience & ICPs", audience.icps.some(filled) ? ["count", audience.icps.filter(filled).length] : ["add", "Add"]],
    ["goals", "Goals & constraints", mark(goals)], ["evi", "Evidence", mark(evidence)], ["mem", "Decision memory", memories.length ? ["", memories.length] : ["add", "Add"]]];
  const pages = (brain._pages_crawled || []).length;
  const latest = versions?.versions?.[0];
  const source = host(brain._source_url || ws.website_url);

  return <>
    <div className="sm bn">
      <header className="bn-head"><div><h1>Business brain</h1><p>The centre of SalesMars: every agent reads it.</p></div>
        <div className="bn-actions"><Link className="bn-btn" to={`${base}/agents`}>← AI crew</Link>
          <button type="button" className="bn-btn" aria-pressed={coach} onClick={() => setCoach(!coach)}>{coach ? "Back to the brain" : "Teach by conversation"}</button>
          <Link className="bn-btn" data-kind={dirty ? undefined : "primary"} data-update="sales-strategy" to={`${base}/brain/strategy`}>Build sales strategy</Link>
          {dirty && <button type="button" className="bn-btn" data-kind="primary" data-testid="save-brain-form-btn" disabled={busy === "save" || building} onClick={save}>{busy === "save" ? "Saving…" : "Save changes"}</button>}</div></header>
      {building && <p className="bn-note" role="status">The website is being read now. Saving is paused until training finishes, so your edits are not overwritten.</p>}
      {ws.brain_status === "ready" && source && pages === 0 && <p className="bn-note">This brain was saved without reading any website page. Fill it in here, or re-train from the website.</p>}
      {!coach && <div className="bn-grid">
        <nav aria-label="Brain sections" className="bn-nav">{NAV.map(([id, label, [state, text]]) => <a key={id} href={`#bn-${id}`} aria-current={section === id ? "true" : undefined} onClick={() => setSection(id)}>{label}<span data-state={state || undefined}>{text}</span></a>)}
          <button type="button" data-testid="edit-brain-btn" onClick={() => setJson(JSON.stringify(stripEmpty(draft), null, 2))}>Advanced editor (JSON)</button></nav>

        <div className="bn-col">
          <section id="bn-org" className="bn-card" data-testid="brain-domain-business_profile"><div className="bn-card-head"><h2>Organisation</h2></div>
            <div className="bn-g2"><Text label="Company name" value={profile.company_name} onChange={(v) => set("business_profile", "company_name", v)} /><Text label="Industry" value={profile.industry} onChange={(v) => set("business_profile", "industry", v)} /></div>
            <div className="bn-wide"><Text area label="Description" value={profile.description} onChange={(v) => set("business_profile", "description", v)} /></div>
            <div className="bn-g2"><Joined label="Offers" values={profile.offers} onChange={(v) => set("business_profile", "offers", v)} /><Text label="Pricing summary" value={profile.pricing_summary} onChange={(v) => set("business_profile", "pricing_summary", v)} /></div>
            <div className="bn-g2"><Joined label="Locations" values={profile.locations} onChange={(v) => set("business_profile", "locations", v)} /><Joined label="Founders" values={profile.founders} onChange={(v) => set("business_profile", "founders", v)} /></div>
            <details className="bn-details bn-wide" data-testid="brain-domain-organization"><summary>Company details for receipts and invoices</summary>
              <div className="bn-g2">{DOCUMENT_FIELDS.map(([key, label]) => <Text key={key} label={label} value={organization[key]} onChange={(v) => set("organization", key, v)} />)}
                <div className="bn-span"><Text area label="Address" value={organization.address} onChange={(v) => set("organization", "address", v)} /></div>
                <div className="bn-span"><Text area label="Bank details" value={organization.bank_details} onChange={(v) => set("organization", "bank_details", v)} /></div></div></details>
          </section>

          <section id="bn-brand" className="bn-card" data-testid="brain-domain-brand_identity"><div className="bn-card-head"><h2>Brand identity</h2></div>
            <div className="bn-g2"><div className="bn-stack"><Text label="Voice" value={brand.voice} onChange={(v) => set("brand_identity", "voice", v)} />
              <Text label="Personality" value={brand.personality} onChange={(v) => set("brand_identity", "personality", v)} />
              <Chips label="Tone words" values={brand.tone_words} onChange={(v) => set("brand_identity", "tone_words", v)} /></div>
              <div className="bn-stack"><Chips label="Approved wording" values={brand.approved_wording} onChange={(v) => set("brand_identity", "approved_wording", v)} />
                <div><p className="bn-label">Brand colours</p><div className="bn-swatches">{COLOURS.map(([key, label]) => <label key={key} className="bn-swatch">
                  <input type="color" title={organization[key] || "Not set"} value={/^#[0-9a-f]{6}$/i.test(organization[key] || "") ? organization[key] : "#000000"} onChange={(event) => set("organization", key, event.target.value)} />{label}</label>)}</div>
                  <p className="bn-muted" style={{ marginTop: 6 }}>Used on receipts and invoices.</p></div></div></div></section>

          <section id="bn-aud" className="bn-card" data-testid="brain-domain-audience"><div className="bn-card-head"><h2>Audience &amp; ICPs</h2>
            <button type="button" className="bn-text" onClick={() => set("audience", "icps", [...audience.icps, { name: "", pains: [""], motivations: [""], objections: [""] }])}>+ Add ICP</button></div>
            <div className="bn-g2">{icps.map(([icp, index]) => <article key={index} className="bn-icp"><div className="bn-icp-head">
              <input aria-label="ICP name" placeholder="Name this customer type" value={icp.name ?? ""} onChange={(event) => setIcp(index, "name", event.target.value)} />
              <button type="button" className="bn-text" data-tone="quiet" onClick={() => set("audience", "icps", audience.icps.length > 1 ? audience.icps.filter((_, i) => i !== index) : clone(BRAIN_TEMPLATE.audience.icps))}>Remove</button></div>
              {ICP_PARTS.map(([key, label]) => <Chips key={key} tone={key} label={label} values={icp[key]} onChange={(v) => setIcp(index, key, v)} />)}</article>)}</div>
            <div className="bn-wide"><Chips tone="triggers" label="BUYING TRIGGERS" values={audience.buying_triggers} onChange={(v) => set("audience", "buying_triggers", v)} /></div></section>

          <section id="bn-goals" className="bn-card" data-testid="brain-domain-goals_constraints"><div className="bn-card-head"><h2>Goals &amp; constraints</h2></div>
            <div className="bn-g2"><Joined label="KPIs" values={goals.kpis} onChange={(v) => set("goals_constraints", "kpis", v)} /><Joined label="Priorities" values={goals.priorities} onChange={(v) => set("goals_constraints", "priorities", v)} /></div>
            <div className="bn-wide"><Joined label="Restrictions" values={goals.restrictions} onChange={(v) => set("goals_constraints", "restrictions", v)} /></div>
            <div className="bn-wide"><Text label="Publishing cadence" value={goals.publishing_cadence} onChange={(v) => set("goals_constraints", "publishing_cadence", v)} /></div></section>

          <section id="bn-evi" className="bn-card" data-testid="brain-domain-evidence"><div className="bn-card-head"><h2>Evidence</h2></div>
            <Text area label="Summary" value={evidence.summary} onChange={(v) => set("evidence", "summary", v)} />
            <div className="bn-g2" style={{ marginTop: 12 }}><Lines label="Testimonials" values={evidence.testimonials} onChange={(v) => set("evidence", "testimonials", v)} />
              <Lines label="Differentiators" values={evidence.differentiators} onChange={(v) => set("evidence", "differentiators", v)} /></div></section>
        </div>

        <div className="bn-col">
          <section className="bn-card" data-kind="feature"><div><h2>Version history</h2><p className="bn-muted" style={{ marginTop: 4 }}>Every change to the brain is saved as a version, so you can compare and go back.</p></div>
            {latest && <p className="bn-muted"><b style={{ color: "var(--sm-warm-ivory)" }}>v{latest.number}</b> · {latest.source_label} · {new Date(latest.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</p>}
            <div className="bn-actions"><Link className="bn-btn" to={`${base}/brain/history`}>Version history{latest ? ` (v${latest.number})` : ""}</Link></div></section>
          <section className="bn-card">
            <p className="bn-eyebrow" data-state={building ? "building" : ws.brain_status === "error" ? "error" : undefined}>{building ? "● TRAINING" : ws.brain_status === "error" ? "TRAINING FAILED" : pages ? "✓ TRAINED" : "NOT TRAINED FROM A WEBSITE"}</p>
            <p className="bn-strong">{source ? `From ${source}` : "No website yet"}</p>
            <p className="bn-muted" style={{ marginBottom: 12 }}>{building ? "Reading the website now. This takes a few minutes." : ws.brain_status === "error" ? "The website could not be read. Edit the brain here, or try again."
              : `${pages} page${pages === 1 ? "" : "s"} read. Re-training may replace your edits; the earlier brain stays in version history.`}</p>
            <button type="button" className="bn-btn" data-testid="rebrain-btn" disabled={building || busy === "train" || !ws.website_url} onClick={retrain}>Re-train from website</button></section>
          <section id="bn-mem" className="bn-card" data-testid="brain-domain-decision_memory"><div className="bn-card-head"><h2>Decision memory</h2></div>
            <p className="bn-muted">What your AI should remember: decisions you approved or rejected, and notes.</p>
            <ul className="bn-list">{memories.map((item) => <li key={`${item.kind}-${item.index}`}><p>{item.text}</p><p><span>{item.label}</span>
              <button type="button" className="bn-text" data-tone="quiet" aria-label={`Remove ${item.text}`} onClick={() => set("decision_memory", item.kind, memory[item.kind].filter((_, i) => i !== item.index))}>Remove</button></p></li>)}</ul>
            <form className="bn-add" onSubmit={addMemory}><select aria-label="Kind" value={memo.kind} onChange={(event) => setMemo({ ...memo, kind: event.target.value })}>{MEMORY.map(([kind, label]) => <option key={kind} value={kind}>{`${label}`}</option>)}</select>
              <input aria-label="Add to decision memory" placeholder="Add something to remember" value={memo.text} onChange={(event) => setMemo({ ...memo, text: event.target.value })} /><button type="submit" className="bn-btn" disabled={!memo.text.trim()}>Add</button></form></section>
          <section className="bn-card"><div className="bn-card-head"><h2>Used by</h2></div><p className="bn-muted">Every agent reads the brain: Rova’s calls, Ping’s follow-ups, the AI Manager’s plans and the sales strategy.</p></section>
        </div>
      </div>}
      {json != null && <div className="bn-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) setJson(null); }}>
        <div className="bn-dialog" role="dialog" aria-modal="true" aria-labelledby="bn-json-title"><h2 id="bn-json-title">Advanced editor (JSON)</h2>
          <p className="bn-muted">The whole brain as data, including fields that have no box on this page. Unsaved edits on the page are included.</p>
          <textarea className="bn-json" data-testid="brain-json-editor" aria-label="Brain JSON" value={json} onChange={(event) => setJson(event.target.value)} />
          <div className="bn-actions"><button type="button" className="bn-btn" data-kind="primary" data-testid="save-brain-btn" disabled={busy === "save" || building} onClick={saveJson}>{busy === "save" ? "Saving…" : "Save JSON"}</button>
            <button type="button" className="bn-btn" onClick={() => setJson(null)}>Cancel</button></div></div></div>}
    </div>
    {coach && <BrainConversation />}
  </>;
}
