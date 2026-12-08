import { formatDateTime } from "../lib/timezone";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Circle, XCircle } from "lucide-react";
import api, { formatError } from "../lib/api";
import "./LeadTabs.css";

const labels = { not_reviewed: "Not Reviewed", correct: "Correct", incorrect: "Incorrect" };
const reviewIcons = { not_reviewed: Circle, correct: CheckCircle2, incorrect: XCircle };
const fieldLabels = { requirement: "Requirement", product_fit: "Product fit", budget: "Budget", eligibility: "Eligibility", purchase_timeline: "Timeline", buying_intent: "Buying intent", decision_maker_status: "Decision maker", location: "Location", dnd_requested: "Do not call", not_interested: "Not interested" };
const humanize = (value) => String(value).toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const missing = (value) => value == null || (typeof value === "string" && /^(\s*|n\/?a|not available|null|unknown)$/i.test(value.trim()));

function formatFact(value, key) {
  if (missing(value)) return "Not provided";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map((item) => formatFact(item)).filter((item) => item !== "Not provided").join(" · ") || "Not provided";
  if (typeof value === "object") {
    if (key === "budget") {
      const amount = (number) => {
        if (missing(number)) return null;
        const numeric = Number(number);
        if (!Number.isFinite(numeric)) return String(number);
        try { return new Intl.NumberFormat("en-IN", value.currency ? { style: "currency", currency: value.currency, maximumFractionDigits: 0 } : { maximumFractionDigits: 0 }).format(numeric); }
        catch { return `${numeric.toLocaleString("en-IN")} ${value.currency || ""}`.trim(); }
      };
      const exact = amount(value.value), low = amount(value.min), high = amount(value.max);
      return exact ?? (low && high ? `${low} – ${high}` : low ? `From ${low}` : high ? `Up to ${high}` : "Not provided");
    }
    return Object.entries(value).map(([name, item]) => [name, formatFact(item, name)]).filter(([, item]) => item !== "Not provided").map(([name, item]) => `${humanize(name)}: ${item}`).join(" · ") || "Not provided";
  }
  return String(value).includes("_") ? humanize(value) : String(value);
}

function FactGrid({ entries, status, fields, busy, onToggle }) {
  return <dl className="lt-dl">
    {entries.map(([key, value]) => {
      const formatted = formatFact(value, key);
      const label = fieldLabels[key] || humanize(key);
      return <div key={key} data-flag={(fields.includes(key) && status === "incorrect") || undefined}>
        <dt>{label}</dt>
        <dd data-empty={formatted === "Not provided" || undefined}>{formatted}</dd>
        {status === "incorrect" && <label className="lt-check lt-sub"><input type="checkbox" checked={fields.includes(key)} disabled={busy} onChange={() => onToggle(key)} />{label} is incorrect</label>}
      </div>;
    })}
  </dl>;
}

export default function QualificationReview({ lead, wsId }) {
  const [state, setState] = useState(null);
  const [status, setStatus] = useState("not_reviewed");
  const [note, setNote] = useState("");
  const [fields, setFields] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  const generation = useRef(0);
  const url = `/workspaces/${wsId}/crm/leads/${lead.id}/qualification-review`;
  const q = lead.qualification_call || {};
  const sourceKey = JSON.stringify([q.call_uuid, q.session_id, q.engine_result, q.structured_qualification, q.qualification_status, lead.qualification_data]);
  const hasResult = Boolean(q.engine_result || q.structured_qualification || lead.qualification_data);
  const accept = (data) => {
    setState(data); setStatus(data.review.status); setNote(data.review.note || ""); setFields(data.review.incorrect_fields || []);
  };
  useEffect(() => {
    let live = true;
    generation.current += 1;
    setState(null); setError(""); setSaved(false); setBusy(false);
    if (hasResult) api.get(url).then(({ data }) => { if (live) accept(data); }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    return () => { live = false; generation.current += 1; };
  }, [url, sourceKey, hasResult, reload]);
  if (!hasResult) return null;
  const source = state?.source || {};
  const facts = source.engine_result?.qualification_data || source.structured_qualification || source.qualification_data || {};
  const priority = ["requirement", "budget", "location", "purchase_timeline", "buying_intent", "decision_maker_status"];
  const entries = Object.entries(facts).sort(([a], [b]) => (priority.includes(a) ? priority.indexOf(a) : 99) - (priority.includes(b) ? priority.indexOf(b) : 99));
  const factProps = { status, fields, busy, onToggle: (key) => { setFields((old) => old.includes(key) ? old.filter((field) => field !== key) : [...old, key]); setSaved(false); } };
  const save = async () => {
    const version = generation.current;
    setBusy(true); setError(""); setSaved(false);
    try {
      const { data } = await api.put(url, { status, note, incorrect_fields: status === "incorrect" ? fields : [], source_version: state.source_version });
      if (version === generation.current) { accept(data); setSaved(true); }
    } catch (e) { if (version === generation.current) setError(formatError(e.response?.data?.detail || e.message)); }
    finally { if (version === generation.current) setBusy(false); }
  };
  return <section className="lx-card" aria-label="AI Qualification Review">
    <div className="lx-card-head"><h2>AI Qualification Review</h2></div>
    <p className="ld-muted">Check the AI’s findings and leave your verdict.</p>
    {error && <div role="alert" className="sm-alert">{error} <button type="button" onClick={() => setReload((v) => v + 1)} className="lt-link-btn">Reload review</button></div>}
    {!state && !error && <p role="status" className="ld-muted">Loading review…</p>}
    {state?.has_qualification && <>
      {state.stale && <p className="lt-warn">The AI result changed. The previous review is preserved in history; this result is Not Reviewed.</p>}
      <div className="lt-row lt-between"><span className="lt-sub">AI assessment</span><span className="ld-pill">{humanize(source.engine_result?.lead_status || source.qualification_status || "Available")}</span></div>
      <fieldset className="lt-verdict" disabled={busy}><legend>Is this assessment correct? <span>Optional</span></legend><div>{Object.entries(labels).map(([value, label]) => {
        const Icon = reviewIcons[value];
        return <label key={value}><input className="ld-hidden" type="radio" name={`qualification-review-${lead.id}`} value={value} checked={status === value} onChange={() => { setStatus(value); setSaved(false); }} /><span><Icon size={15} />{label}</span></label>;
      })}</div></fieldset>
      <div className="lt-stack lt-rule">
        <div className="lt-row lt-between"><h4>AI findings</h4>{status === "incorrect" && <span className="lt-sub">Select incorrect fields below</span>}</div>
        <FactGrid entries={entries.slice(0, 6)} {...factProps} />
        {entries.length > 6 && <details className="lx-fold lt-rule"><summary>More findings ({entries.length - 6})</summary><div className="lt-scroll"><FactGrid entries={entries.slice(6)} {...factProps} /></div></details>}
        {entries.length === 0 && <p className="ld-muted">No structured findings were recorded.</p>}
      </div>
      <label className="sm-field lt-rule">Salesperson note (optional)<textarea className="sm-input lt-area" value={note} maxLength={4000} disabled={busy} placeholder={status === "incorrect" ? "What needs correcting?" : "Add context from your conversation…"} onChange={(e) => { setNote(e.target.value); setSaved(false); }} rows={2} /></label>
      <div className="lt-row lt-between"><span role="status" className="lt-sub">{saved ? "Review saved" : "Your review helps measure AI accuracy."}</span><button type="button" disabled={busy} onClick={save} className="ld-btn" data-kind="primary">{busy ? "Saving…" : "Save Review"}</button></div>
      {state.review.reviewed_at && <p className="lt-sub lt-rule">Reviewed by: {state.review.reviewed_by_name || state.review.reviewed_by} · Reviewed on: {formatDateTime(state.review.reviewed_at)} · Status: {labels[state.review.status]}</p>}
    </>}
  </section>;
}
