import { useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import "../styles/salesmars.css";
import "./SettingsPanels.css";

const EMPTY = { enabled: false, account_sid: "", auth_token: "", from_number: "", messaging_service_sid: "", token_present: false };

export default function TwilioSmsSettings({ wsId }) {
  const [settings, setSettings] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.get(`/workspaces/${wsId}/crm/sms/config`).then(({ data }) => {
      if (active) setSettings({ ...EMPTY, ...data, auth_token: "" });
    }).catch((error) => {
      if (active) toast.error(formatError(error.response?.data?.detail));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [wsId]);

  const set = (field, value) => setSettings((current) => ({ ...current, [field]: value }));
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put(`/workspaces/${wsId}/crm/sms/config`, {
        enabled: settings.enabled,
        account_sid: settings.account_sid.trim(),
        auth_token: settings.auth_token.trim(),
        from_number: settings.from_number.trim(),
        messaging_service_sid: settings.messaging_service_sid.trim(),
      });
      setSettings({ ...EMPTY, ...data, auth_token: "" });
      toast.success("Twilio SMS settings saved");
    } catch (error) {
      toast.error(formatError(error.response?.data?.detail));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="sp sp-card" aria-labelledby="twilio-sms-heading">
      <div className="sp-head"><div>
        <h3 id="twilio-sms-heading" className="sp-title"><MessageSquare size={16} aria-hidden="true" style={{ color: "var(--sm-mars-orange)" }} /> Twilio SMS</h3>
        <p className="sp-muted">Send SMS to a lead from their saved phone number. Twilio charges for sent messages.</p>
      </div></div>
      {loading ? <p className="sp-muted">Loading SMS settings…</p> : (
        <form onSubmit={save} className="sp-form">
          <div className="sp-grid2">
            <label className="sp-field">Account SID
              <input value={settings.account_sid} onChange={(event) => set("account_sid", event.target.value)} placeholder="AC…" autoComplete="off" className="sp-input" required />
            </label>
            <label className="sp-field">Auth Token
              <input value={settings.auth_token} onChange={(event) => set("auth_token", event.target.value)} placeholder={settings.token_present ? "Saved — leave blank to keep" : "Enter Auth Token"} type="password" autoComplete="new-password" className="sp-input" required={!settings.token_present} />
            </label>
            <label className="sp-field">Twilio sender number or ID
              <input value={settings.from_number} onChange={(event) => set("from_number", event.target.value)} placeholder="+15551234567 or BRAND" className="sp-input" />
            </label>
            <label className="sp-field">Messaging Service SID (optional)
              <input value={settings.messaging_service_sid} onChange={(event) => set("messaging_service_sid", event.target.value)} placeholder="MG…" className="sp-input" />
            </label>
          </div>
          <p className="sp-small">Enter a sender number, alphanumeric sender ID, or Messaging Service SID. If both are set, the Messaging Service is used. For Indian numbers, confirm Twilio sender and template requirements before sending.</p>
          <div className="sp-between">
            <label className="sp-check"><input type="checkbox" checked={settings.enabled} onChange={(event) => set("enabled", event.target.checked)} /> Enable SMS sending</label>
            <button type="submit" disabled={saving || (!settings.from_number && !settings.messaging_service_sid)} className="sp-btn" data-kind="primary">{saving ? "Saving…" : "Save Twilio settings"}</button>
          </div>
        </form>
      )}
    </section>
  );
}
