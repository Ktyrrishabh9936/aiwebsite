import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import "./ThemePicker.css";

/**
 * The Google Calendar step at the top of booking set-ups. Meeting booking needs it (free times, the Meet link, the invite),
 * so it is connected right here in a Google pop-up. Calls onChange(connected) whenever the answer is known.
 */
export default function CalendarConnect({ wsId, onChange, why = "Needed for meeting booking: it gives your free times, a Google Meet link and the calendar invite." }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`/workspaces/${wsId}/connectors`).then(({ data }) => setStatus(data)).catch(() => setStatus({ calendar: {}, google: {} })), [wsId]);
  useEffect(() => { load(); }, [load]);
  const connected = Boolean(status?.calendar?.google);
  useEffect(() => { if (status) onChange?.(connected); }, [status, connected, onChange]);
  useEffect(() => {
    const onMessage = (event) => {
      if (event.data?.type === "CONNECTOR_CONNECTED") { toast.success("Google Calendar connected"); setBusy(false); load(); }
      if (event.data?.type === "CONNECTOR_FAILED") { setBusy(false); toast.error("Google Calendar was not connected. Please try again."); }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [load]);

  const connect = async () => {
    setBusy(true);
    try {
      const services = [...new Set([...(status?.google?.services || []), "calendar"])].filter((name) => name === "calendar" || name === "gmail");
      const { data } = await api.post(`/workspaces/${wsId}/connectors/google/start`, { services });
      const popup = window.open(data.url, "arevei-google", "width=520,height=680");
      if (!popup) { setBusy(false); toast.error("Allow pop-ups for this site, then try again."); }
    } catch (error) { setBusy(false); toast.error(formatError(error.response?.data?.detail)); }
  };

  if (!status) return <div className="cc" aria-busy="true"><Loader2 size={18} className="sp-spin" aria-hidden="true" /><div className="cc-text"><strong>Checking Google Calendar…</strong><span>&nbsp;</span></div></div>;
  if (connected) return <div className="cc" data-state="ok"><CheckCircle2 size={20} className="cc-check" aria-hidden="true" />
    <div className="cc-text"><strong>Google Calendar connected</strong><span>{status.google?.account_email || "Busy times are hidden and each booking gets a Meet link."}</span></div></div>;
  const expired = status.google?.status === "reconnect_required";
  return <div className="cc" data-state="needed">
    <div className="cc-text"><strong>{expired ? "Reconnect Google Calendar" : "First, connect Google Calendar"}</strong><span>{expired ? "Access to your calendar expired." : why}</span></div>
    <button type="button" className="st-btn" data-kind="primary" onClick={connect} disabled={busy}>{busy && <Loader2 size={14} className="sp-spin" aria-hidden="true" />}{busy ? "Waiting for Google…" : "Connect"}</button>
  </div>;
}
