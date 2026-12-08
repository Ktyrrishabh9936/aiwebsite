import { useEffect, useState } from "react";
import { Bell, Loader2 } from "lucide-react";
import { currentDevice, enablePush, disablePush } from "../lib/pushNotifications";
import { formatError } from "../lib/api";
import "../styles/salesmars.css";
import "./SettingsPanels.css";

export default function PushNotificationSettings({ wsId }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setStatus(null);
    setError("");
    const refresh = () => currentDevice(wsId).then((data) => { if (active) setStatus(data); })
      .catch(() => { if (active) setError("Could not check notifications. Try again."); });
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("arevei:push-changed", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); window.removeEventListener("arevei:push-changed", refresh); };
  }, [wsId]);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      if (status?.enabled) await disablePush(wsId);
      else await enablePush(wsId);
      setStatus(await currentDevice(wsId));
    } catch (failure) {
      setError(formatError(failure.response?.data?.detail || failure.message));
    } finally { setBusy(false); }
  }

  return <section aria-labelledby="follow-up-notifications" className="sp sp-card">
    <div className="sp-head"><div>
      <h2 id="follow-up-notifications" className="sp-title"><Bell size={16} aria-hidden="true" style={{ color: "var(--sm-mars-orange)" }} /> Follow-up notifications</h2>
      <p className="sp-muted">Get alerts for follow-ups you create in this workspace, even when the app is closed. Tap an alert to open the lead.</p>
    </div>{status?.enabled && <span className="sp-pill" data-tone="ok">On</span>}</div>
    <p className="sp-text" role="status">{!status ? "Checking notification settings…" : !status.supported ? "Install the app on iPhone, or use a supported browser over HTTPS." : !status.configured ? "Server notification setup is pending." : status.enabled ? "Enabled on this device for this workspace." : "Off on this device for this workspace."}</p>
    <button type="button" onClick={toggle} disabled={busy || status?.supported === false || status?.configured === false} className="sp-btn" data-kind={status?.enabled ? undefined : "primary"} style={{ alignSelf: "flex-start" }}>{busy && <Loader2 size={16} className="sp-spin" aria-hidden="true" />}{status?.enabled ? "Turn off notifications" : "Enable notifications"}</button>
    {error && <p role="alert" className="sp-error">{error}</p>}
    <p className="sp-small">On iPhone, first add SalesMars to your home screen, launch it from there, and enable notifications here. Delivery requires an internet connection and may be delayed by your phone’s notification settings.</p>
  </section>;
}
