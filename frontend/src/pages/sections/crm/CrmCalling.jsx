import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../../../lib/api";
import { Lines } from "../../../components/Skeleton";

const MODES = [
  ["automatic", "Automatic", "Call every new lead after the delay you choose."],
  ["scheduled", "Scheduled", "Queue new leads and call them when calling hours start."],
  ["manual", "Manual", "Only call when someone clicks Call with AI on a lead."],
];
const DELAYS = [[0, "Instant"], [30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"]];
// The break rules in backend/call_retry.py. They are fixed, so they are shown, not edited.
const BREAKS = [
  "No answer: 30 minutes, then 3 hours, then 20 hours, 24 hours and 48 hours.",
  "Busy on the first try: 20 minutes. A failed or dropped line on the first try: 10 minutes.",
  "Breaks of 12 hours or more move to another part of the day (morning, afternoon, evening). If the lead answered before, that part of the day comes first.",
  "Every try stays inside calling hours; a retry after hours moves to the next morning.",
  "When the maximum is reached, the AI stops and you get a task for the lead.",
];
const FALLBACK_ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "UTC"];
const failed = (error) => formatError(error.response?.data?.detail || error.message);

/** One line for the Calling button on Leads: "Automatic · Instant", "Scheduled · 09:30", "Manual". */
export function callingSummary(settings) {
  if (!settings?.call_mode) return "";
  if (settings.call_mode === "manual") return "Manual";
  if (settings.call_mode === "scheduled") return `Scheduled · ${settings.calling_window?.start || "09:30"}`;
  const delay = Number(settings.initial_delay_seconds || 0);
  const label = DELAYS.find(([value]) => value === delay)?.[1] || (delay >= 60 ? `${Math.round(delay / 60)} min` : `${delay} s`);
  return `Automatic · ${label === "1 minute" ? "1 min" : label === "5 minutes" ? "5 min" : label === "30 seconds" ? "30 s" : label}`;
}

function zones(current) {
  let list = FALLBACK_ZONES;
  try { if (typeof Intl.supportedValuesOf === "function") list = Intl.supportedValuesOf("timeZone"); } catch { /* older browsers keep the short list */ }
  return current && !list.includes(current) ? [current, ...list] : list;
}

const formOf = (settings) => ({
  call_mode: settings.call_mode || "manual",
  initial_delay_seconds: Number(settings.initial_delay_seconds ?? 300),
  timezone: settings.timezone || "Asia/Kolkata",
  calling_window: { start: settings.calling_window?.start || "09:30", end: settings.calling_window?.end || "19:00" },
  max_attempts: Number(settings.max_attempts || 5),
});

export default function CrmCalling({ base }) {
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get(`${base}/qualification/profiles`).then(({ data }) => { setSaved(data.calling_settings || {}); setForm(formOf(data.calling_settings || {})); })
      .catch((e) => setError(failed(e)));
  }, [base]);
  const zoneList = useMemo(() => zones(form?.timezone), [form?.timezone]);
  if (error && !form) return <section className="st-card"><p role="alert" className="sm-alert">{error}</p></section>;
  if (!form) return <section className="st-card" role="status" aria-label="Loading calling settings"><Lines count={6} /></section>;

  const set = (key, value) => setForm({ ...form, [key]: value });
  const setHours = (key, value) => setForm({ ...form, calling_window: { ...form.calling_window, [key]: value } });
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(saved));
  const delays = DELAYS.some(([value]) => value === form.initial_delay_seconds) ? DELAYS : [...DELAYS, [form.initial_delay_seconds, `${form.initial_delay_seconds} seconds`]];
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const { data } = await api.put(`${base}/qualification/calling-settings`, form);
      setSaved(data); setForm(formOf(data)); toast.success("Calling settings saved");
      window.dispatchEvent(new Event("arevei:calling-changed"));
    } catch (e) { setError(failed(e)); } finally { setBusy(false); }
  };

  return <form className="cs-stack" onSubmit={save} aria-label="Calling settings">
    <section className="st-card">
      <div className="st-head"><h2>New lead calling</h2></div>
      <p className="st-muted">What the AI does when a new lead arrives. This applies to every lead source in this workspace.</p>
      <div className="cs-modes" role="radiogroup" aria-label="New lead calling">{MODES.map(([key, label, text]) =>
        <label key={key} className="cs-mode" data-on={form.call_mode === key || undefined}>
          <input type="radio" className="ld-hidden" name="call-mode" value={key} checked={form.call_mode === key} onChange={() => set("call_mode", key)} />
          <span>{label}</span><span>{text}</span></label>)}</div>
      {form.call_mode === "automatic" && <label className="sm-field cs-narrow">Call after the lead arrives
        <select className="sm-input" aria-label="Call after the lead arrives" value={form.initial_delay_seconds} onChange={(event) => set("initial_delay_seconds", Number(event.target.value))}>
          {delays.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
      {form.call_mode === "manual" && <p className="cs-note">Manual stops every call that is waiting to be placed. Retries and callbacks also stop.</p>}
    </section>

    <section className="st-card">
      <div className="st-head"><h2>Calling hours</h2></div>
      <p className="st-muted">The AI calls leads only between these times, in this time zone. First calls, retries and callbacks all wait for these hours.{form.call_mode === "scheduled" ? " In Scheduled mode, queued leads are called when the hours start." : ""}</p>
      <div className="cs-grid">
        <label className="sm-field">From<input className="sm-input" type="time" aria-label="Calls start" value={form.calling_window.start} onChange={(event) => setHours("start", event.target.value)} required /></label>
        <label className="sm-field">To<input className="sm-input" type="time" aria-label="Calls end" value={form.calling_window.end} onChange={(event) => setHours("end", event.target.value)} required /></label>
        <label className="sm-field cs-wide">Time zone<select className="sm-input" aria-label="Time zone" value={form.timezone} onChange={(event) => set("timezone", event.target.value)}>
          {zoneList.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}</select></label>
      </div>
    </section>

    <section className="st-card">
      <div className="st-head"><h2>Retries when a lead does not answer</h2></div>
      <label className="sm-field cs-narrow">Maximum call attempts per lead
        <select className="sm-input" aria-label="Maximum call attempts" value={form.max_attempts} onChange={(event) => set("max_attempts", Number(event.target.value))}>
          {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}{count === 5 ? " (recommended)" : ""}</option>)}</select></label>
      {!saved.max_attempts_set && <p className="cs-note">Retries follow your qualification profile today ({saved.max_attempts || "default"} attempts). Saving here sets one maximum for every profile.</p>}
      <p className="st-muted cs-gap">A callback the lead asked for is kept even after this maximum, up to 10 calls.</p>
      <h3 className="cs-h3">How the breaks work</h3>
      <ul className="cs-rules">{BREAKS.map((rule) => <li key={rule}>{rule}</li>)}</ul>
    </section>

    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cs-save"><span className="st-muted">{dirty ? "You have unsaved changes." : "Saved."}</span>
      <button type="button" className="st-btn" disabled={!dirty || busy} onClick={() => setForm(formOf(saved))}>Discard</button>
      <button type="submit" className="st-btn" data-kind="primary" disabled={!dirty || busy}>{busy ? "Saving…" : "Save calling settings"}</button></div>
  </form>;
}
