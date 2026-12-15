import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import { formatMoneyMinor } from "../lib/currency";
import { defaultTagLibrary, tagColor } from "../lib/leadTags";
import { useSalesPeople } from "./SalesTeam";
import { contactPreference } from "./LeadContactSetting";

/** The lead page's own parts (LeadDetail board): qualification, opportunity, tags, ownership and source. */

const fail = (error) => toast.error(formatError(error.response?.data?.detail || error.message));
const words = (value) => String(value ?? "").replace(/_/g, " ").toLowerCase();
const title = (value) => { const text = words(value); return text.charAt(0).toUpperCase() + text.slice(1); };
export const TAG_HEX = { emerald: "#47C78A", amber: "#F4B44D", blue: "#64A9FF", violet: "#B58CFF", rose: "#FF5B52", slate: "#B9A99C", cyan: "#5CD6E0", orange: "#FF5A1F" };

function budgetText(budget) {
  if (!budget || typeof budget !== "object") return budget ? String(budget) : "";
  const number = (value) => Number(value).toLocaleString("en-IN");
  const amount = budget.value != null ? number(budget.value) : budget.min != null && budget.max != null ? `${number(budget.min)} – ${number(budget.max)}` : budget.min != null ? `${number(budget.min)}+` : budget.max != null ? `up to ${number(budget.max)}` : "";
  return amount ? `${budget.currency ? `${budget.currency} ` : ""}${amount}` : String(budget.text || budget.raw || "");
}
const FACT_ROWS = [["budget", "Budget", "budget_eligibility"], ["purchase_timeline", "Timeline", "purchase_timeline"], ["decision_maker_status", "Decision-maker", "decision_readiness"],
  ["buying_intent", "Buying intent", "buying_intent"], ["product_fit", "Product fit", "product_fit"]];
const factValue = (value) => value === true ? "Yes" : value === false ? "No" : Array.isArray(value) ? value.filter((item) => typeof item !== "object").join(", ") : typeof value === "object" && value ? budgetText(value) : title(value);

/** Facts the call collected, each with the points it earned (from the engine's score breakdown). */
export function factRows(result) {
  const data = result?.qualification_data || {};
  const breakdown = result?.score_breakdown || {};
  const used = new Set();
  const rows = FACT_ROWS.map(([key, label, factor]) => { used.add(key); used.add(factor); return { label, value: factValue(data[key]), points: breakdown[factor] }; }).filter((row) => row.value || row.points);
  Object.entries(breakdown).forEach(([key, points]) => { if (!used.has(key)) { used.add(key); rows.push({ label: title(key), value: data[key] != null && data[key] !== "" ? factValue(data[key]) : points > 0 ? "Matched" : "Not matched", points }); } });
  Object.entries(data).forEach(([key, value]) => { if (!used.has(key) && value !== null && value !== "" && !(Array.isArray(value) && !value.length) && !(typeof value === "object" && !Array.isArray(value) && !budgetText(value))) { const text = factValue(value); if (text) rows.push({ label: title(key), value: text, points: 0 }); } });
  return rows.slice(0, 12);
}

/** `member` with `memberBase`: a shared team member reads the result and call history only; profile and do-not-call stay with the owner. */
export function QualificationCard({ wsId, lead, disabled, onUpdated, member = false, memberBase }) {
  const base = member && memberBase ? memberBase : `/workspaces/${wsId}/crm`;
  const [profiles, setProfiles] = useState([]);
  const [selected, setSelected] = useState(lead.qualification_profile_id || "");
  const [calls, setCalls] = useState([]);
  const [open, setOpen] = useState(""); // "recording" | "transcript" | "calls"
  const [busy, setBusy] = useState(false);
  const call = lead.qualification_call || {};
  const result = call.engine_result;
  useEffect(() => { setSelected(lead.qualification_profile_id || ""); }, [lead.id, lead.qualification_profile_id]);
  useEffect(() => {
    if (member) return undefined;
    let live = true;
    api.get(`${base}/qualification/profiles`).then(({ data }) => { if (live) setProfiles(data.profiles || []); }).catch(() => {});
    return () => { live = false; };
  }, [base, member]);
  useEffect(() => {
    let live = true;
    api.get(`${base}/qualification/leads/${lead.id}/history`).then(({ data }) => { if (live) setCalls(Array.isArray(data) ? data : []); }).catch(() => {});
    return () => { live = false; };
  }, [base, lead.id, lead.updated_at]);

  const score = result?.qualification_score ?? call.qualification_score ?? lead.qualification_score;
  const status = result?.lead_status || lead.qualification_status || call.qualification_status;
  const outcome = result?.call_outcome || lead.call_outcome;
  const attempts = lead.call_attempt_count || 0;
  const limit = (profiles.find((profile) => profile.id === selected) || profiles.find((profile) => profile.is_default) || profiles[0])?.retry?.max_attempts;
  const callNote = [...(lead.lead_notes || [])].reverse().find((note) => note.transcript || note.recording_url);
  const recording = call.recording_url || lead.communication_summary?.last_recording_url || callNote?.recording_url || "";
  const transcript = call.transcript || callNote?.transcript || "";
  const rows = factRows(result);
  const blocked = contactPreference(lead) !== "normal";

  const assign = async (id) => {
    setBusy(true);
    try { await api.put(`${base}/qualification/leads/${lead.id}/profile`, { profile_id: id || null }); setSelected(id); toast.success("Profile saved for the next call"); }
    catch (error) { fail(error); } finally { setBusy(false); }
  };
  const block = async (checked) => {
    setBusy(true);
    try { const { data } = await api.patch(`${base}/leads/${lead.id}/contact-preference`, { preference: checked ? "do_not_call" : "normal", reason: "" }); onUpdated(data); toast.success(checked ? "Saved. The AI will never call this lead." : "The AI may call this lead again."); }
    catch (error) { fail(error); } finally { setBusy(false); }
  };

  return <section className="lx-card" aria-label="Qualification"><div className="lx-card-head"><h2>Qualification</h2>{!member && <Link to={`/app/w/${wsId}/settings/crm/qualification`}>Configure profiles</Link>}</div>
    {lead.qualification_processing?.status === "processing" && <p role="status" className="ld-muted">Reading the latest call…</p>}
    {lead.qualification_processing?.status === "failed" && <p role="alert" className="sm-alert">The last call could not be read. What you see below may be from an earlier call.</p>}
    <div className="lx-qual">
      <div>
        {score != null ? <p className="lx-score"><b data-low={Number(score) < 50 || undefined}>{score}</b><span>/ 100{status ? ` · ${title(status)}` : ""}</span></p> : <p className="lx-score"><span>Not scored yet. The next finished call fills this in.</span></p>}
        {result?.next_action && <p className="lx-line"><b>Next action:</b> {words(result.next_action)}{result.retry_eligible ? " · will retry" : ""}</p>}
        <p className="lx-line ld-muted">Call outcome: {outcome ? words(outcome) : "no call yet"} · {attempts}{limit ? ` of ${limit}` : ""} attempt{attempts === 1 && !limit ? "" : "s"} used</p>
        {(result?.disqualification_reason || result?.qualification_reason) && <p className="lx-line ld-muted">{result.disqualification_reason || result.qualification_reason}</p>}
        {result?.missing_information?.length > 0 && <p className="lx-line" data-tone="warn">Still missing: {result.missing_information.map(words).join(", ")}</p>}
        <div className="ld-box-actions">
          <button type="button" className="ld-btn" disabled={!recording} title={recording ? undefined : "No recording has been saved for this lead"} aria-expanded={open === "recording"} onClick={() => setOpen(open === "recording" ? "" : "recording")}>Play recording</button>
          <button type="button" className="ld-btn" disabled={!transcript} title={transcript ? undefined : "No transcript has been saved for this lead"} aria-expanded={open === "transcript"} onClick={() => setOpen(open === "transcript" ? "" : "transcript")}>Transcript</button>
        </div>
      </div>
      <div>{rows.length > 0 ? <table className="lx-facts"><caption>Collected facts and score</caption><tbody>{rows.map((row) => <tr key={row.label}><td>{row.label}</td><td>{row.value || "—"}</td><td data-zero={!(row.points > 0) || undefined}>{row.points > 0 ? `+${row.points}` : "0"}</td></tr>)}</tbody></table>
        : <p className="ld-muted">Facts from the call (budget, timeline, decision-maker) and the points each one earned appear here.</p>}</div>
    </div>
    {open === "recording" && recording && <audio className="lx-audio" controls src={recording}><a href={recording} target="_blank" rel="noreferrer">Open the recording</a></audio>}
    {open === "transcript" && transcript && <pre className="lx-transcript" tabIndex={0}>{transcript}</pre>}
    {!member && <div className="lx-qual lx-qual-foot">
      <label className="sm-field">Profile for the next call<select className="sm-input" aria-label="Lead qualification profile" disabled={disabled || busy} value={selected} onChange={(event) => assign(event.target.value)}><option value="">Use campaign / workspace default</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.product_name}</option>)}</select></label>
      <label className="lx-check"><input type="checkbox" checked={blocked} disabled={disabled || busy} onChange={(event) => block(event.target.checked)} />Do not call — block future AI calls</label>
    </div>}
    {contactPreference(lead) === "no_contact" && <p className="ld-muted">This lead is marked “Completed · no contact”: the AI neither calls nor emails. Untick the box to allow contact again.</p>}
    {calls.length > 0 && <details className="lx-fold" open={open === "calls"} onToggle={(event) => setOpen(event.currentTarget.open ? "calls" : open === "calls" ? "" : open)}><summary>Earlier call decisions ({calls.length})</summary>
      <ul className="lx-calls">{calls.map((item) => <li key={item.id}><b>{new Date(item.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</b> · {item.result?.call_outcome ? words(item.result.call_outcome) : "processing"}
        {item.result ? ` · ${words(item.result.lead_status)} · score ${item.result.qualification_score ?? "none"}` : ""}{item.profile_snapshot?.product_name ? ` · ${item.profile_snapshot.product_name}` : ""}</li>)}</ul></details>}
  </section>;
}

/** Catalogue item this lead wants: one select beside Stage; quantity and amount appear once an item is picked. */
export function OpportunityField({ wsId, lead, disabled, onUpdated }) {
  const opportunity = lead.opportunity;
  const saved = opportunity ? `${opportunity.module}:${opportunity.item_id}` : "";
  const [offerings, setOfferings] = useState(null);
  const [currency, setCurrency] = useState(opportunity?.currency || "INR");
  const [choice, setChoice] = useState(saved);
  const [quantity, setQuantity] = useState(opportunity?.quantity || 1);
  const [amount, setAmount] = useState(opportunity?.unit_price_minor != null ? String(opportunity.unit_price_minor / 100) : "");
  const [busy, setBusy] = useState(false);
  const completed = ["sold", "rented"].includes(opportunity?.sale_status);
  useEffect(() => { setChoice(saved); setQuantity(opportunity?.quantity || 1); setAmount(opportunity?.unit_price_minor != null ? String(opportunity.unit_price_minor / 100) : ""); }, [lead.id, saved, opportunity?.quantity, opportunity?.unit_price_minor]);
  useEffect(() => {
    let live = true;
    api.get(`/workspaces/${wsId}/crm/offerings`).then(({ data }) => { if (live) { setOfferings(data.items || []); setCurrency(data.currency || "INR"); } }).catch(() => { if (live) setOfferings([]); });
    return () => { live = false; };
  }, [wsId, lead.id, opportunity?.item_id, opportunity?.sale_status]);
  const groups = useMemo(() => {
    const map = new Map();
    (offerings || []).forEach((item) => { const group = item.kind === "unit" ? `${item.project_name} · ${item.tower}` : ""; map.set(group, [...(map.get(group) || []), item]); });
    return [...map.entries()];
  }, [offerings]);
  const selected = (offerings || []).find((item) => `${item.module}:${item.id}` === choice);
  const fixed = selected && ["property", "unit"].includes(selected.kind);
  const pick = (value) => { setChoice(value); const item = (offerings || []).find((entry) => `${entry.module}:${entry.id}` === value); if (item) { setAmount(String(Number(item.price_minor || 0) / 100)); setQuantity(1); } };
  const label = (item) => item.kind === "unit" ? `Flat ${item.unit_number} · ${item.bhk} · ${item.listing_type === "rent" ? "Rent" : "Sale"} · ${formatMoneyMinor(item.price_minor, currency)}` : `${item.name} · ${formatMoneyMinor(item.price_minor, currency)}`;
  const save = async () => {
    setBusy(true);
    try { const { data } = await api.patch(`/workspaces/${wsId}/crm/leads/${lead.id}/opportunity`, { module: selected.module, item_id: selected.id, quantity, amount }); onUpdated(data); toast.success("Opportunity linked to this lead"); }
    catch (error) { fail(error); } finally { setBusy(false); }
  };
  const changed = selected && (choice !== saved || Number(quantity) !== Number(opportunity?.quantity || 1) || String(amount) !== String(opportunity?.unit_price_minor != null ? opportunity.unit_price_minor / 100 : ""));
  if (completed) return <label className="sm-field">Opportunity<input className="sm-input" readOnly value={`${opportunity.sale_status === "rented" ? "Rented" : "Sold"}: ${opportunity.name}`} /></label>;
  return <>
    <label className="sm-field">Opportunity<select className="sm-input" aria-label="Opportunity" disabled={disabled || busy || !offerings?.length} value={selected ? choice : ""} onChange={(event) => pick(event.target.value)}>
      <option value="">{!offerings ? "Loading…" : offerings.length ? "Choose" : "Nothing in the catalogue yet"}</option>
      {groups.map(([group, items]) => group ? <optgroup key={group} label={group}>{items.map((item) => <option key={`${item.module}:${item.id}`} value={`${item.module}:${item.id}`}>{label(item)}</option>)}</optgroup>
        : items.map((item) => <option key={`${item.module}:${item.id}`} value={`${item.module}:${item.id}`}>{label(item)}</option>))}</select></label>
    {opportunity && !selected && offerings?.length > 0 && <p className="lx-wide ld-muted" data-tone="warn">“{opportunity.name}” is no longer available. Choose another before converting this lead.</p>}
    {changed && !disabled && <div className="lx-wide lx-opp"><label className="sm-field">Quantity<input className="sm-input" type="number" min="1" max={selected.available_quantity || undefined} disabled={fixed} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
      <label className="sm-field">{selected.listing_type === "rent" ? "Rent amount" : "Unit amount"} ({currency})<input className="sm-input" type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <button type="button" className="ld-btn" data-kind="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Link opportunity"}</button></div>}
  </>;
}

/** Coloured tag chips with a dashed “+ Tag” button that opens the workspace's reusable tags. */
export function TagChips({ wsId, lead, library = defaultTagLibrary, disabled, onUpdated, onLibraryUpdated = () => {} }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [color, setColor] = useState("blue");
  const [busy, setBusy] = useState(false);
  const tags = lead.tags || [];
  const has = (name) => tags.some((tag) => tag.toLowerCase() === name.toLowerCase());
  const save = async (next) => {
    setBusy(true);
    try { const { data } = await api.patch(`/workspaces/${wsId}/crm/leads/${lead.id}/labels`, { tags: next }); onUpdated(data); return true; }
    catch (error) { fail(error); return false; } finally { setBusy(false); }
  };
  const add = async (event) => {
    event.preventDefault();
    const names = draft.split(",").map((tag) => tag.trim()).filter(Boolean);
    if (!names.length) return;
    setBusy(true);
    try { const { data } = await api.put(`/workspaces/${wsId}/crm/tag-library`, { names, color }); onLibraryUpdated(data.tags); }
    catch (error) { fail(error); setBusy(false); return; }
    if (await save([...tags, ...names.filter((name) => !has(name))])) setDraft("");
  };
  const chip = (name) => { const hex = TAG_HEX[tagColor(name, library)] || TAG_HEX.slate; return { borderColor: hex, color: hex, background: `${hex}22` }; };
  const byAi = new Set((lead.ai_tags || []).map((tag) => String(tag).toLowerCase()));
  return <div className="lx-tags" aria-label="Tags">
    {tags.map((tag) => <span key={tag} className="lx-tag" style={chip(tag)} data-ai={byAi.has(tag.toLowerCase()) || undefined} title={byAi.has(tag.toLowerCase()) ? "Added by AI" : "Added by your team"}>
      {byAi.has(tag.toLowerCase()) && <Sparkles size={11} aria-label="AI" />}{tag}{!disabled && <button type="button" aria-label={`Remove tag ${tag}`} disabled={busy} onClick={() => save(tags.filter((item) => item !== tag))}>×</button>}</span>)}
    {!disabled && <button type="button" className="lx-tag-add" aria-expanded={open} onClick={() => setOpen(!open)}>+ Tag</button>}
    {open && !disabled && <div className="lx-tag-menu">
      <div className="lx-tags">{library.map((item) => <button key={item.label} type="button" className="lx-tag" aria-pressed={has(item.label)} aria-label={`Toggle tag ${item.label}`} disabled={busy} style={chip(item.label)}
        onClick={() => save(has(item.label) ? tags.filter((tag) => tag.toLowerCase() !== item.label.toLowerCase()) : [...tags, item.label])}>{has(item.label) ? "✓ " : ""}{item.label}</button>)}</div>
      <form className="lx-tag-new" onSubmit={add}><input className="sm-input" aria-label="New tag" placeholder="New tag" maxLength={200} value={draft} onChange={(event) => setDraft(event.target.value)} />
        <select className="sm-input" aria-label="New tag colour" value={color} onChange={(event) => setColor(event.target.value)}>{Object.keys(TAG_HEX).map((name) => <option key={name} value={name}>{name}</option>)}</select>
        <button type="submit" className="ld-btn" disabled={busy || !draft.trim()}>Add</button></form>
      <p className="ld-muted">Tag colours are shared across this workspace.</p></div>}
  </div>;
}

const AI_SOURCES = { ai: "AI", ai_call: "AI after a call", ai_meeting: "AI after a booked meeting", ai_manager: "AI Manager" };
/** Who made the latest stage move: the AI (and why), a bulk change, or a person. */
export function stageMover(entry) {
  if (!entry) return "";
  if (AI_SOURCES[entry.source]) return AI_SOURCES[entry.source];
  if (entry.by === "AI" || entry.by === "AI Manager") return entry.by;
  if (entry.source === "bulk") return "a bulk change";
  return entry.by || "your team";
}
const when = (value) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };

/** Tags and the latest stage move, at the top of a lead: what the AI did is marked, what people did is not. */
export function LeadLabels({ wsId, lead, settings = {}, onSettings = () => {}, onLead, disabled }) {
  const states = settings.states || [];
  const label = (key) => states.find((state) => state.key === key)?.label || key || "New";
  const last = (lead.stage_history || []).slice(-1)[0];
  const aiTags = (lead.ai_tags || []).filter((tag) => (lead.tags || []).some((item) => item.toLowerCase() === String(tag).toLowerCase())).length;
  const mover = stageMover(last);
  return <div className="lx-labels">
    <TagChips wsId={wsId} lead={lead} library={settings.tag_library} disabled={disabled}
      onLibraryUpdated={(library) => onSettings({ ...settings, tag_library: library })}
      onUpdated={(updated) => { const fresh = updated?.lead || updated || {}; onLead({ tags: fresh.tags, ai_tags: fresh.ai_tags }); }} />
    {(aiTags > 0 || last) && <p className="lx-labels-note">
      {aiTags > 0 && <span className="lx-ai-key"><Sparkles size={11} aria-hidden="true" />{aiTags === 1 ? "1 tag" : `${aiTags} tags`} added by AI</span>}
      {last && <span data-ai={AI_SOURCES[last.source] || last.by === "AI" || last.by === "AI Manager" ? true : undefined}>Stage {label(last.from)} → {label(last.to)} · by {mover}{when(last.at) ? ` · ${when(last.at)}` : ""}</span>}
    </p>}
  </div>;
}

const CHANNELS = [["direct", "Direct enquiry"], ["marketing", "Marketing"], ["referral", "Referral"]];
export const channelLabel = (lead) => Object.fromEntries(CHANNELS)[lead.sales_assignment?.acquisition_channel] || "";

/** Sales agent and channel partner as two selects that save on change, plus sharing with the assigned agent. */
export function Ownership({ wsId, lead, disabled, onUpdated, onCopyLink }) {
  const people = useSalesPeople(wsId);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [link, setLink] = useState("");
  const assignment = lead.sales_assignment || {};
  const locked = disabled || lead.customer_status === "customer" || lead.status === "won";
  const options = (role, current) => people.filter((person) => (!role || person.role === role) && (person.active || person.id === current));
  const change = async (key, value) => {
    setBusy(true);
    try { const { data } = await api.put(`/workspaces/${wsId}/crm/sales-team/leads/${lead.id}`, { ...assignment, [key]: value }); onUpdated(data); toast.success("Sales ownership saved"); }
    catch (error) { fail(error); } finally { setBusy(false); }
  };
  const share = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/workspaces/${wsId}/crm/sales-team/leads/${lead.id}/share`, { sales_agent_id: assignment.sales_agent_id });
      const url = `${window.location.origin}${data.share_path}`; setLink(url); onUpdated(data.lead);
      navigator.clipboard?.writeText(url).catch(() => {});
      toast.success("Lead shared. The agent can open it after signing in.");
    } catch (error) { fail(error); } finally { setBusy(false); }
  };
  const revoke = async () => {
    setBusy(true);
    try { const { data } = await api.delete(`/workspaces/${wsId}/crm/sales-team/leads/${lead.id}/share`); setLink(""); onUpdated(data); toast.success("Sharing stopped and the agent unassigned"); }
    catch (error) { fail(error); } finally { setBusy(false); }
  };
  const select = (key, label, role) => <label className="sm-field">{label}<select className="sm-input" aria-label={label} disabled={locked || busy} value={assignment[key] || ""} onChange={(event) => change(key, event.target.value)}>
    <option value="">{key === "sales_agent_id" ? "Not assigned" : "None"}</option>{options(role, assignment[key]).map((person) => <option key={person.id} value={person.id}>{person.name}{!person.active ? " (inactive)" : ""}</option>)}</select></label>;
  return <section className="lx-card" aria-label="Sales ownership"><div className="lx-card-head"><h2>Sales ownership</h2></div>
    <div className="lx-stack">{select("sales_agent_id", "Sales agent", "sales_agent")}{select("channel_partner_id", "Channel partner", "channel_partner")}</div>
    {lead.lead_share && <p className="ld-muted">Shared with <b>{lead.lead_share.agent_name}</b>. Only they can open it after signing in.</p>}
    {locked && !disabled && <p className="ld-muted">Sales credit is locked after conversion.</p>}
    <div className="ld-box-actions">
      {!disabled && <button type="button" className="ld-btn" disabled={busy || !assignment.sales_agent_id} title={assignment.sales_agent_id ? undefined : "Choose a sales agent first"} onClick={share}>{lead.lead_share ? "Share again" : "Share lead"}</button>}
      <button type="button" className="ld-btn" onClick={onCopyLink}>Copy lead link</button>
      {!disabled && (lead.lead_share || link) && <button type="button" className="ld-btn" disabled={busy} onClick={revoke}>Stop sharing</button>}</div>
    {link && <label className="sm-field">Link for the agent (copied)<input className="sm-input" aria-label="Lead link" readOnly value={link} onFocus={(event) => event.target.select()} /></label>}
    {!disabled && <details className="lx-fold" open={more} onToggle={(event) => setMore(event.currentTarget.open)}><summary>Who brought this lead</summary>
      <div className="lx-stack">{select("introduced_by_id", "Lead brought by", null)}
        <label className="sm-field">Acquisition channel<select className="sm-input" aria-label="Acquisition channel" disabled={locked || busy} value={assignment.acquisition_channel || "direct"} onChange={(event) => change("acquisition_channel", event.target.value)}>{CHANNELS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></div></details>}
  </section>;
}

const UTM = [["utm_source", "Source"], ["utm_medium", "Medium"], ["utm_campaign", "Campaign"], ["utm_term", "Term"], ["utm_content", "Content"]];
/** Where the lead came from (form and ad tracking), folded under the details. */
export function SourceDetails({ lead }) {
  const utm = lead.utm;
  if (!utm && !lead.form_id) return null;
  const page = lead.landing_page_url || utm?.page_url;
  const rows = [...(lead.form_name ? [["Form", lead.form_name]] : []), ...UTM.filter(([key]) => utm?.[key]).map(([key, label]) => [label, utm[key]]),
    ...(utm?.first_touch?.utm_source ? [["First visit", [utm.first_touch.utm_source, utm.first_touch.utm_campaign].filter(Boolean).join(" · ")]] : []), ...(utm?.referrer ? [["Referrer", utm.referrer]] : [])];
  return <details className="lx-fold"><summary>Source details</summary><dl className="lx-details">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    {page && <div><dt>Page</dt><dd><a href={page} target="_blank" rel="noreferrer noopener">{page}</a></dd></div>}</dl></details>;
}
