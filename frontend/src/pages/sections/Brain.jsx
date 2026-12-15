import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useOutletContext, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import BrainConversation from "../../components/BrainConversation";
import { ContextBar, SuggestionList, useBrainContext } from "../../components/BrainContextTools";
import "../../styles/salesmars.css";
import "./Brain.css";

export const BRAIN_TEMPLATE = {
  business_profile: { company_name: "", industry: "", description: "", offers: [""], pricing_summary: "", locations: [""], founders: [""] },
  organization: { company_name: "", logo_url: "", address: "", phone: "", email: "", website: "", tax_number: "", bank_details: "", authorized_signatory: "",
    receipt_prefix: "", invoice_prefix: "", document_accent_color: "", document_text_color: "", document_muted_color: "", document_table_header_color: "" },
  brand_identity: { voice: "", personality: "", tone_words: [""], approved_wording: [""] },
  audience: { icps: [{ name: "", pains: [""], motivations: [""], objections: [""], buying_triggers: [""] }] },
  goals_constraints: { kpis: [""], priorities: [""], restrictions: [""], publishing_cadence: "" },
  evidence: { summary: "", testimonials: [""], differentiators: [""] },
  decision_memory: { approved: [""], rejected: [""], notes: [""] },
};
const COLOURS = [["document_accent_color", "Accent"], ["document_text_color", "Text"], ["document_muted_color", "Muted"], ["document_table_header_color", "Table header"]];
const DOCUMENT_FIELDS = [["company_name", "Legal company name"], ["website", "Website"], ["phone", "Phone"], ["email", "Email"], ["tax_number", "Tax number"], ["authorized_signatory", "Authorised signatory"],
  ["receipt_prefix", "Receipt prefix"], ["invoice_prefix", "Invoice prefix"], ["logo_url", "Logo URL"]];
const MEMORY = [["notes", "Note"], ["approved", "Approved"], ["rejected", "Rejected"]];
const ICP_PARTS = [["pains", "PAINS", "pains"], ["motivations", "MOTIVATIONS", "motivations"], ["objections", "OBJECTIONS", "objections"], ["buying_triggers", "BUYING TRIGGERS", "triggers"]];
const FREQUENCIES = [["weekly", "Weekly"], ["15d", "Every 15 days"], ["monthly", "Monthly"], ["custom", "Custom"]];
const APPLY = [["approve", "Show me the changes to approve first"], ["auto", "Update automatically and tell me"]];
const OUTCOMES = { pending: "The suggested changes are ready for you to approve.", applied: "The brain was updated. See version history for what changed.",
  nothing_new: "Nothing new to learn from since the last update.", no_changes: "No changes were suggested this time.", waiting: "Approve or reject the waiting changes first.", busy: "Website training is running. Try again when it finishes." };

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
/** Older brains kept one list of buying triggers for the whole workspace. They move into the first ICP; nothing is dropped. */
export function triggersPerIcp(audience) {
  const old = (Array.isArray(audience?.buying_triggers) ? audience.buying_triggers : []).filter((item) => String(item ?? "").trim());
  if (!audience || !old.length) return audience;
  const rest = { ...audience };
  delete rest.buying_triggers;
  const icps = Array.isArray(audience.icps) && audience.icps.length ? audience.icps : [{ name: "" }];
  const mine = (Array.isArray(icps[0]?.buying_triggers) ? icps[0].buying_triggers : []).filter((item) => String(item ?? "").trim());
  return { ...rest, icps: [{ ...icps[0], buying_triggers: [...mine, ...old.filter((item) => !mine.includes(item))] }, ...icps.slice(1)] };
}
function withOrganizationFallback(brain, websiteUrl = "") {
  const source = brain || {}, profile = source.business_profile || {}, organization = source.organization || {};
  return { ...source, ...(source.audience ? { audience: triggersPerIcp(source.audience) } : {}), organization: { ...organization, company_name: organization.company_name || profile.company_name || "", website: organization.website || source._source_url || websiteUrl || "" } };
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
const shortDay = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
const longDay = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long" }) : "");
/** "Tue" for this week, "2 Dec" for anything older. */
const when = (iso) => (!iso ? "" : Date.now() - new Date(iso).getTime() < 6 * 864e5 ? new Date(iso).toLocaleDateString("en-GB", { weekday: "short" }) : shortDay(iso));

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
  const [learning, setLearning] = useState(null);
  const [days, setDays] = useState("10");
  const tools = useBrainContext(ws.id, refresh);
  const reloadContext = tools.reload;
  const wasCoaching = useRef(false);
  // Back from the Brain chat: show what was added or suggested there.
  useEffect(() => { if (wasCoaching.current && !coach) reloadContext(); wasCoaching.current = coach; }, [coach, reloadContext]);
  useEffect(() => { setDraft(mergeTemplate(BRAIN_TEMPLATE, brain)); setDirty(false); }, [brain]);
  const loadVersions = () => api.get(`/workspaces/${ws.id}/brain/versions`).then(({ data }) => setVersions(data)).catch(() => setVersions(null));
  const showLearning = (data) => { if (data?.settings) { setLearning(data); setDays(String(data.settings.custom_days || 10)); } };
  useEffect(() => { loadVersions(); api.get(`/workspaces/${ws.id}/brain/learning`).then(({ data }) => showLearning(data)).catch(() => setLearning(null)); }, [ws.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (params.get("tab") === "sales") return <Navigate to="strategy" replace />;
  const base = `/app/w/${ws.id}`;
  const building = ws.brain_status === "building";
  const set = (domain, key, value) => { setDraft((current) => ({ ...current, [domain]: { ...current[domain], [key]: value } })); setDirty(true); };
  const setIcp = (index, key, value) => set("audience", "icps", draft.audience.icps.map((icp, i) => (i === index ? { ...icp, [key]: value } : icp)));
  const put = async (next, message) => {
    setBusy("save");
    try {
      // Details the page does not edit (where the brain was trained from, and when) travel with every save.
      await api.put(`/workspaces/${ws.id}/brain`, { brain: { ...next, ...Object.fromEntries(Object.entries(brain).filter(([key]) => key.startsWith("_"))) } });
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
    setBusy("train");
    try { await api.post(`/workspaces/${ws.id}/rebrain`); await refresh(); toast.success("Reading the website. The business brain updates in about a minute."); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || "Re-training could not start.")); }
    finally { setBusy(""); }
  };
  const rules = learning?.settings;
  const saveLearning = async (change) => {
    if (change.apply === "auto" && !window.confirm("Update the brain automatically? Changes learned from your pipeline will go live without waiting for your approval. You are told each time, and every change stays in version history.")) return;
    const next = { frequency: rules.frequency, custom_days: rules.custom_days, apply: rules.apply, ...change };
    setBusy("learning");
    try { const { data } = await api.put(`/workspaces/${ws.id}/brain/learning`, next); showLearning(data); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || "The setting could not be saved. Try again.")); }
    finally { setBusy(""); }
  };
  const learn = async (path, working, done) => {
    setBusy(working);
    try {
      const { data } = await api.post(`/workspaces/${ws.id}/brain/learning${path}`);
      showLearning(data);
      if (["applied", "approved"].includes(data.outcome)) { await refresh(); loadVersions(); }
      toast.success(done || OUTCOMES[data.outcome] || "Done");
    } catch (e) { toast.error(formatError(e.response?.data?.detail || "That did not work. Nothing was changed; try again.")); }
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
  const learned = (Array.isArray(memory.learned) ? memory.learned : []).map((item, index) => [item, index]).filter(([item]) => item && String(item.text || "").trim());
  const mark = (value) => (filled(value) ? ["done", "✓"] : ["add", "Add"]);
  const NAV = [["org", "Organisation", mark(profile)], ["brand", "Brand identity", mark(brand)],
    ["aud", "Audience & ICPs", audience.icps.some(filled) ? ["count", audience.icps.filter(filled).length] : ["add", "Add"]],
    ["goals", "Goals & constraints", mark(goals)], ["evi", "Evidence", mark(evidence)], ["mem", "Decision memory", memories.length + learned.length ? ["", memories.length + learned.length] : ["add", "Add"]]];
  const pages = (brain._pages_crawled || []).length;
  const latest = versions?.versions?.[0];
  const source = host(brain._source_url || ws.website_url);

  return <>
    <div className="sm bn">
      <header className="bn-head"><div><h1>Business brain</h1><p>{rules && rules.frequency !== "off" ? "What the AI knows about your business. It learns from your pipeline on the schedule you set." : "What the AI knows about your business. Learning from your pipeline is off until you set a schedule."}</p></div>
        <div className="bn-actions"><Link className="bn-btn" to={`${base}/agents`}>← AI crew</Link>
          {coach && <button type="button" className="bn-btn" onClick={() => setCoach(false)}>Back to the brain</button>}
          <Link className="bn-btn" data-kind={dirty ? undefined : "primary"} data-update="sales-strategy" to={`${base}/brain/strategy`}>Build sales strategy</Link>
          {dirty && <button type="button" className="bn-btn" data-kind="primary" data-testid="save-brain-form-btn" disabled={busy === "save" || building} onClick={save}>{busy === "save" ? "Saving…" : "Save changes"}</button>}</div></header>
      {building && <p className="bn-note" role="status">The website is being read now. Saving is paused until training finishes, so your edits are not overwritten.</p>}
      {ws.brain_status === "ready" && source && pages === 0 && <p className="bn-note">This brain was saved without reading any website page. Fill it in here, or re-train from the website.</p>}
      {!coach && <div className="bn-grid">
        <nav aria-label="Brain sections" className="bn-nav">{NAV.map(([id, label, [state, text]]) => <a key={id} href={`#bn-${id}`} aria-current={section === id ? "true" : undefined} onClick={() => setSection(id)}>{label}<span data-state={state || undefined}>{text}</span></a>)}
          <button type="button" onClick={() => setCoach(true)}>Teach by conversation</button>
          <button type="button" data-testid="edit-brain-btn" onClick={() => setJson(JSON.stringify(stripEmpty(draft), null, 2))}>Advanced editor (JSON)</button></nav>

        <div className="bn-col">
          <section id="bn-org" className="bn-card" data-testid="brain-domain-business_profile"><div className="bn-card-head"><h2>Organisation</h2></div>
            <div className="bn-g2"><Text label="Company name" value={profile.company_name} onChange={(v) => set("business_profile", "company_name", v)} /><Text label="Industry" value={profile.industry} onChange={(v) => set("business_profile", "industry", v)} /></div>
            <div className="bn-wide"><Text area label="Description" value={profile.description} onChange={(v) => set("business_profile", "description", v)} /></div>
            <div className="bn-g2"><Joined label="Offers" values={profile.offers} onChange={(v) => set("business_profile", "offers", v)} /><Text label="Pricing summary" value={profile.pricing_summary} onChange={(v) => set("business_profile", "pricing_summary", v)} /></div>
            <div className="bn-g2"><Joined label="Locations" values={profile.locations} onChange={(v) => set("business_profile", "locations", v)} /><Joined label="Founders" values={profile.founders} onChange={(v) => set("business_profile", "founders", v)} /></div>
            <details className="bn-details bn-wide" data-testid="brain-domain-organization"><summary>Company details for receipts and invoices</summary>
              {/* Read-only here: these details have one home, Settings › CRM setup. */}
              <dl className="bn-facts">{[...DOCUMENT_FIELDS, ["address", "Address"], ["bank_details", "Bank details"]].filter(([key]) => String(organization[key] || "").trim()).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{organization[key]}</dd></div>)}</dl>
              <p className="bn-muted">Edit these in <Link to={`${base}/settings/crm/organisation`}>Settings › CRM settings › Organisation details</Link>.</p></details>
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
            <button type="button" className="bn-text" onClick={() => set("audience", "icps", [...audience.icps, clone(BRAIN_TEMPLATE.audience.icps[0])])}>+ Add ICP</button></div>
            <div className="bn-g2">{icps.map(([icp, index]) => <article key={index} className="bn-icp"><div className="bn-icp-head">
              <input aria-label="ICP name" placeholder="Name this customer type" value={icp.name ?? ""} onChange={(event) => setIcp(index, "name", event.target.value)} />
              <button type="button" className="bn-text" data-tone="quiet" onClick={() => set("audience", "icps", audience.icps.length > 1 ? audience.icps.filter((_, i) => i !== index) : clone(BRAIN_TEMPLATE.audience.icps))}>Remove</button></div>
              {ICP_PARTS.map(([key, label, tone]) => <Chips key={key} tone={tone} label={label} values={icp[key]} onChange={(v) => setIcp(index, key, v)} />)}</article>)}</div></section>

          <section id="bn-goals" className="bn-card" data-testid="brain-domain-goals_constraints"><div className="bn-card-head"><h2>Goals &amp; constraints</h2></div>
            <div className="bn-g2"><Joined label="KPIs" values={goals.kpis} onChange={(v) => set("goals_constraints", "kpis", v)} /><Joined label="Priorities" values={goals.priorities} onChange={(v) => set("goals_constraints", "priorities", v)} /></div>
            <div className="bn-wide"><Joined label="Restrictions" values={goals.restrictions} onChange={(v) => set("goals_constraints", "restrictions", v)} /></div></section>

          <section id="bn-evi" className="bn-card" data-testid="brain-domain-evidence"><div className="bn-card-head"><h2>Evidence</h2></div>
            <Text area label="Summary" value={evidence.summary} onChange={(v) => set("evidence", "summary", v)} />
            <div className="bn-g2" style={{ marginTop: 12 }}><Lines label="Testimonials" values={evidence.testimonials} onChange={(v) => set("evidence", "testimonials", v)} />
              <Lines label="Differentiators" values={evidence.differentiators} onChange={(v) => set("evidence", "differentiators", v)} /></div></section>
        </div>

        <div className="bn-col">
          <section className="bn-card" aria-labelledby="bn-extra-title" data-testid="brain-extra-context"><div><h2 id="bn-extra-title">Extra context</h2>
            <p className="bn-muted" style={{ marginTop: 4 }}>No fixed form: give the AI anything about your business. Upload brochures, price lists or plans, or write notes in your own words. The AI reads them with your Brain and suggests updates you can accept.</p></div>
            <div className="bc-card-bar"><ContextBar tools={tools} /></div>
            <SuggestionList tools={tools} /></section>
          <section className="bn-card" data-kind="feature" aria-label="Learn from your pipeline"><div><h2>Learn from your pipeline</h2>
            <p className="bn-muted" style={{ marginTop: 4 }}>On the schedule you set, the brain reads call summaries and results, won and lost deals with their reasons, and what you approved or rejected, then suggests updates.</p></div>
            {learning?.pending && <div className="bn-suggest" data-testid="brain-proposal"><p className="bn-suggest-tag">CHANGES TO APPROVE</p>
              <p>Learned from {learning.pending.basis || "your pipeline"} · {shortDay(learning.pending.created_at)}</p>
              {learning.pending.groups.map((group) => <div key={group.label}><p className="bn-diff-group">{group.label}</p>
                {group.added.map((line) => <div key={line} className="bn-row" data-kind="add"><span aria-hidden="true">+</span><span>{line}</span></div>)}</div>)}
              {learning.can_edit ? <div className="bn-actions"><button type="button" className="bn-btn" data-kind="primary" disabled={Boolean(busy)} onClick={() => learn(`/proposals/${learning.pending.id}/approve`, "approve", "Approved. The brain is updated and saved as a new version.")}>{busy === "approve" ? "Saving…" : "Approve changes"}</button>
                <button type="button" className="bn-btn" disabled={Boolean(busy)} onClick={() => learn(`/proposals/${learning.pending.id}/reject`, "reject", "Rejected. The brain was not changed.")}>Reject</button></div>
                : <p>Only the workspace owner can approve these.</p>}</div>}
            {rules && <>
              <div><p className="bn-label">How often</p>
                <div className="bn-radios" role="radiogroup" aria-label="How often">{FREQUENCIES.map(([id, label]) => <label key={id} className="bn-radio" data-on={rules.frequency === id || undefined}>
                  <input type="radio" name="bn-frequency" checked={rules.frequency === id} disabled={!learning.can_edit || busy === "learning"} onChange={() => saveLearning({ frequency: id })} />{label}</label>)}</div>
                {rules.frequency === "custom" && <label className="bn-every">Custom: every <input type="number" min="1" max="180" aria-label="Days between updates" value={days} disabled={!learning.can_edit} onChange={(event) => setDays(event.target.value)}
                  onBlur={() => { const value = Math.max(1, Math.min(180, parseInt(days, 10) || 10)); setDays(String(value)); if (value !== rules.custom_days) saveLearning({ custom_days: value }); }} /> days</label>}</div>
              <div className="bn-choices" role="radiogroup" aria-label="How changes are applied">{APPLY.map(([id, label]) => <label key={id}>
                <input type="radio" name="bn-apply" checked={rules.apply === id} disabled={!learning.can_edit || busy === "learning"} onChange={() => saveLearning({ apply: id })} />{label}</label>)}</div>
              <p className="bn-muted">{rules.frequency === "off" ? "No schedule yet. Pick how often, or update now." : <><b style={{ color: "var(--sm-warm-ivory)" }}>Next update:</b> {longDay(rules.next_at)}</>}
                {rules.last_at && ` · Last: ${shortDay(rules.last_at)}${rules.last_summary ? ` — ${rules.last_summary}` : ""}`}</p></>}
            {!rules && <p className="bn-muted">Learning settings could not be loaded. Reload the page to try again.</p>}
            <div className="bn-actions">{rules && learning.can_edit && <button type="button" className="bn-btn" disabled={Boolean(busy) || building || Boolean(learning.pending)} onClick={() => learn("/run", "learn")}>{busy === "learn" ? "Reading your pipeline…" : "Update now"}</button>}
              <Link className="bn-btn" to={`${base}/brain/history`}>Version history{latest ? ` (v${latest.number})` : ""}</Link>
              {rules && learning.can_edit && rules.frequency !== "off" && <button type="button" className="bn-text" data-tone="quiet" disabled={busy === "learning"} onClick={() => saveLearning({ frequency: "off" })}>Turn off the schedule</button>}</div></section>
          <section className="bn-card">
            <p className="bn-eyebrow" data-state={building ? "building" : ws.brain_status === "error" ? "error" : undefined}>{building ? "● TRAINING" : ws.brain_status === "error" ? "TRAINING FAILED" : pages ? "● TRAINED" : "NOT TRAINED FROM A WEBSITE"}</p>
            <p className="bn-strong">{source ? `From ${source}` : "No website yet"}</p>
            <p className="bn-muted" style={{ marginBottom: 12 }}>{building ? "Reading the website now. This takes about a minute." : ws.brain_status === "error" ? (ws.brain_error || "The website could not be read. Edit the brain here, or try again.")
              : `${brain._trained_at ? `Last trained ${shortDay(brain._trained_at)} · ` : ""}${pages} page${pages === 1 ? "" : "s"} read. Your edits here are kept when you re-train.`}</p>
            <div className="bn-actions"><button type="button" className="bn-btn" data-testid="rebrain-btn" disabled={building || busy === "train" || !ws.website_url} onClick={retrain}>Re-train from website</button>
              {(!ws.access_role || ws.access_role === "owner") && <Link className="bn-btn" to={`${base}/settings/workspace?edit=website`}>{ws.website_url ? "Edit website" : "Add website"}</Link>}</div></section>
          <section id="bn-mem" className="bn-card" data-testid="brain-domain-decision_memory"><div className="bn-card-head"><h2>Decision memory</h2></div>
            <p className="bn-muted">What the AI Manager has learned from your calls and approvals.</p>
            <ul className="bn-list">{learned.map(([item, index]) => <li key={`learned-${index}`}><p>{item.text}</p><p><span>{[item.source, when(item.at)].filter(Boolean).join(" · ")}</span>
              <button type="button" className="bn-text" data-tone="quiet" aria-label={`Remove ${item.text}`} onClick={() => set("decision_memory", "learned", memory.learned.filter((_, i) => i !== index))}>Remove</button></p></li>)}
              {memories.map((item) => <li key={`${item.kind}-${item.index}`}><p>{item.text}</p><p><span>{item.label}</span>
              <button type="button" className="bn-text" data-tone="quiet" aria-label={`Remove ${item.text}`} onClick={() => set("decision_memory", item.kind, memory[item.kind].filter((_, i) => i !== item.index))}>Remove</button></p></li>)}</ul>
            {!learned.length && !memories.length && <p className="bn-muted" style={{ marginTop: 10 }}>Nothing yet. Insights appear here after the brain learns from your pipeline.</p>}
            <details className="bn-details" style={{ marginTop: 12 }}><summary>Add something yourself</summary>
              <form className="bn-add" style={{ marginTop: 0 }} onSubmit={addMemory}><select aria-label="Kind" value={memo.kind} onChange={(event) => setMemo({ ...memo, kind: event.target.value })}>{MEMORY.map(([kind, label]) => <option key={kind} value={kind}>{`${label}`}</option>)}</select>
                <input aria-label="Add to decision memory" placeholder="Add something to remember" value={memo.text} onChange={(event) => setMemo({ ...memo, text: event.target.value })} /><button type="submit" className="bn-btn" disabled={!memo.text.trim()}>Add</button></form></details></section>
          <section className="bn-card"><div className="bn-card-head"><h2>Used by</h2></div><p className="bn-muted">Orbit, the strategist, reads it to write each lead’s plan and the sales strategy. Rova, the calling agent, gets it as the business details in its call briefs. The AI Manager chat answers from it.</p></section>
        </div>
      </div>}
      {json != null && <div className="bn-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) setJson(null); }}>
        <div className="bn-dialog" role="dialog" aria-modal="true" aria-labelledby="bn-json-title"><h2 id="bn-json-title">Advanced editor (JSON)</h2>
          <p className="bn-muted">The whole brain as data, including fields that have no box on this page. Unsaved edits on the page are included.</p>
          <textarea className="bn-json" data-testid="brain-json-editor" aria-label="Brain JSON" value={json} onChange={(event) => setJson(event.target.value)} />
          <div className="bn-actions"><button type="button" className="bn-btn" data-kind="primary" data-testid="save-brain-btn" disabled={busy === "save" || building} onClick={saveJson}>{busy === "save" ? "Saving…" : "Save JSON"}</button>
            <button type="button" className="bn-btn" onClick={() => setJson(null)}>Cancel</button></div></div></div>}
      {coach && <BrainConversation />}
    </div>
  </>;
}
