import { useEffect, useState } from "react";
import { Loader2, PhoneCall } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import "../styles/salesmars.css";
import "./LeadPlan.css";

const MODES = [["review", "Ask me before each lead's plan runs"], ["auto", "Run each lead's plan automatically"], ["off", "Do not write lead plans"]];

/** Autonomy: how per-lead plans are approved, and whether the AI may phone the owner for a yes or no. */
export default function OwnerCallSetting({ wsId, onChanged }) {
  const [state, setState] = useState(null);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/workspaces/${wsId}/lead-plans/settings`;

  useEffect(() => {
    let live = true;
    api.get(url).then(({ data }) => { if (live) { setState(data); setPhone(data.owner_phone || data.suggested_phone || ""); } })
      .catch((err) => live && setError(formatError(err.response?.data?.detail) || "The setting could not be loaded."));
    return () => { live = false; };
  }, [url]);

  const save = async (changes, done) => {
    setBusy(true); setError("");
    try { const { data } = await api.put(url, changes); setState(data); setPhone(data.owner_phone || ""); toast.success(done); onChanged?.(data); }
    catch (err) { setError(formatError(err.response?.data?.detail) || "That could not be saved."); }
    finally { setBusy(false); }
  };

  if (!state) return <section className="sm ljp" data-testid="owner-call-setting" aria-busy={!error}>{error ? <p role="alert" className="sm-alert">{error}</p> : <p><Loader2 size={15} className="sm-spin" /> Loading…</p>}</section>;
  const cleaned = phone.replace(/[\s()-]/g, "");

  return (
    <section className="sm ljp" data-testid="owner-call-setting">
      <div className="ljp-head"><h3><PhoneCall size={17} aria-hidden="true" />Lead plans and approvals</h3></div>

      <div className="ljp-row">
        <div><span className="ljp-strong">Plan after every call</span>
          <p>After a call connects, and after a meeting, the strategist writes the next steps for that lead: who follows up, how and when. A lead nobody could reach becomes a task for you instead.{state.follows_autonomy ? " This currently follows your daily plan setting." : ""}</p></div>
        <select aria-label="How lead plans are approved" value={state.lead_plans} disabled={busy} onChange={(event) => save({ lead_plans: event.target.value }, "Saved")}>
          {MODES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      </div>

      <div className="ljp-row">
        <div><span className="ljp-strong">Call me for approvals</span>
          <p>When a lead plan needs your yes or no, the AI also phones you and acts on your answer. Meeting requests phone you whenever the meeting choice above is “Ask me by phone first”, with or without this switch. You always get the email and the in-app request as well. Calls come only during your calling hours, at most 6 a day.</p></div>
        <button type="button" role="switch" className="ljp-switch" aria-label="Call me for approvals" aria-checked={state.owner_calls} disabled={busy || (!state.owner_calls && !cleaned)}
          onClick={() => save({ owner_calls: !state.owner_calls, ...(state.owner_calls ? {} : { owner_phone: cleaned }) }, state.owner_calls ? "Approval calls switched off" : "Approval calls switched on")} />
      </div>

      <div className="ljp-row">
        <div><label htmlFor="ljp-owner-phone" className="ljp-strong">Your phone number</label><p>With the country code, for example +919876543210. Needed for the meeting call.</p></div>
        <input id="ljp-owner-phone" type="tel" inputMode="tel" placeholder="+91…" value={phone} onChange={(event) => setPhone(event.target.value)} />
        <button type="button" className="ljp-btn" disabled={busy || cleaned === (state.owner_phone || "")} onClick={() => save({ owner_phone: cleaned }, "Number saved")}>Save number</button>
      </div>

      {!state.voice_agent_ready && <p>Approval calls need your AI voice agent. Set it up in AI crew › Voice agent; until then you get the email and the in-app request.</p>}
      {error && <p role="alert" className="sm-alert">{error}</p>}
    </section>
  );
}
