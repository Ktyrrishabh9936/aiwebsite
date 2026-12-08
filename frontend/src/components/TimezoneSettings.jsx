import { useState } from "react";
import { getAppTimezone, saveTimezonePreference, systemTimezone, timezonePreference } from "../lib/timezone";
import "../styles/salesmars.css";
import "./SettingsPanels.css";

export default function TimezoneSettings() {
  const preference = timezonePreference();
  const [mode, setMode] = useState(preference.mode);
  const [zone, setZone] = useState(preference.zone || systemTimezone());
  const [message, setMessage] = useState("");
  const zones = [...new Set(["UTC", systemTimezone(), zone, ...(Intl.supportedValuesOf?.("timeZone") || ["Asia/Kolkata", "America/New_York", "Europe/London"])])].sort();
  return <section className="sp sp-card" aria-label="Application timezone">
    <div className="sp-head"><div><h3 className="sp-title">Application timezone</h3><p className="sp-muted">Use one timezone for dates, follow-ups, reminders and AI scheduling throughout the app. This preference is saved on this device.</p></div></div>
    <label className="sp-field">Timezone mode<select aria-label="Timezone mode" value={mode} onChange={(event) => setMode(event.target.value)} className="sp-input"><option value="automatic">Automatic — use system timezone</option><option value="manual">Manual — choose a timezone</option></select></label>
    {mode === "manual" && <label className="sp-field">Timezone<select aria-label="Application timezone selection" value={zone} onChange={(event) => setZone(event.target.value)} className="sp-input">{zones.map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></label>}
    <p className="sp-small">Current: {getAppTimezone()} · System: {systemTimezone()}</p>
    <button type="button" onClick={() => { try { saveTimezonePreference(mode, mode === "automatic" ? systemTimezone() : zone); setMessage("Timezone applied"); } catch { setMessage("Could not save timezone. Please try again."); } }} className="sp-btn" data-kind="primary" style={{ alignSelf: "flex-start" }}>Apply timezone</button>
    {message && <p role="status" className="sp-text">{message}</p>}
  </section>;
}
