import { useEffect, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import "./LeadTabs.css";

export const CONTACT_OPTIONS = [
  { value: "normal", label: "Normal", help: "The AI may call and email this lead when the daily plan says so." },
  { value: "do_not_call", label: "Do not call", help: "The AI never calls this lead again. Emails are still allowed." },
  { value: "no_contact", label: "Completed · no contact", help: "Everything is finished with this lead. The AI never calls, emails or raises work for them. Only you contact them." },
];

/** The setting a lead is on. A call can set do-not-call by itself (the lead asked), so that counts too. */
export const contactPreference = (lead) => lead?.contact_preference && lead.contact_preference !== "normal" ? lead.contact_preference
  : lead?.do_not_call ? "do_not_call" : "normal";

export function ContactBadge({ lead }) {
  const value = contactPreference(lead);
  if (value === "normal") return null;
  return <span className="ld-pill" data-tone={value === "no_contact" ? "lost" : "hot"}>{value === "no_contact" ? "Completed · no contact" : "Do not call"}</span>;
}

/**
 * Who the AI may contact. Kept apart from the pipeline stage: a lead can be Won, Lost or anything else
 * and separately be "do not call" or "completed, no contact".
 */
export default function LeadContactSetting({ wsId, lead, onUpdated, disabled }) {
  const saved = contactPreference(lead);
  const [value, setValue] = useState(saved);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setValue(saved); setReason(""); }, [lead.id, saved]);

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/workspaces/${wsId}/crm/leads/${lead.id}/contact-preference`, { preference: value, reason: reason.trim() });
      onUpdated?.(data);
      setReason("");
      toast.success(value === "normal" ? "The AI may contact this lead again." : value === "do_not_call" ? "Saved. The AI will never call this lead." : "Saved. The AI will not contact this lead.");
    } catch (error) {
      toast.error(formatError(error.response?.data?.detail || error.message));
    } finally { setBusy(false); }
  };

  const option = CONTACT_OPTIONS.find((item) => item.value === value);
  return (
    <section className="lx-card" aria-label="AI contact setting">
      <div className="lx-card-head">
        <h2>AI contact</h2>
        <ContactBadge lead={lead} />
      </div>
      <select className="sm-input" aria-label="AI contact setting" value={value} disabled={disabled || busy} onChange={(e) => setValue(e.target.value)}>
        {CONTACT_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select>
      <p className="ld-muted">{option?.help} This is separate from the stage, so Won and Lost stay as they are.</p>
      {value !== saved && <div className="lt-row">
        {value !== "normal" && <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional), saved as a note"
          aria-label="Reason" className="sm-input" />}
        <button type="button" disabled={busy} onClick={save} className="ld-btn" data-kind="primary">{busy ? "Saving…" : "Save"}</button>
        <button type="button" disabled={busy} onClick={() => setValue(saved)} className="ld-btn">Cancel</button>
      </div>}
    </section>
  );
}
