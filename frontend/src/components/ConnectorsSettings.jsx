import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Loader2, MessageSquare, PhoneCall, Plug } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import Modal from "./Modal";
import "../styles/salesmars.css";
import "./SettingsPanels.css";

// Mail servers of the common providers, so most people only type their email and password.
const MAIL_SERVERS = {
  "gmail.com": "smtp.gmail.com", "googlemail.com": "smtp.gmail.com", "outlook.com": "smtp-mail.outlook.com", "hotmail.com": "smtp-mail.outlook.com",
  "live.com": "smtp-mail.outlook.com", "yahoo.com": "smtp.mail.yahoo.com", "yahoo.in": "smtp.mail.yahoo.com", "zoho.com": "smtp.zoho.com",
  "zoho.in": "smtp.zoho.in", "icloud.com": "smtp.mail.me.com", "rediffmail.com": "smtp.rediffmail.com",
};
const serverFor = (email) => { const domain = (email.split("@")[1] || "").trim().toLowerCase(); return domain ? MAIL_SERVERS[domain] || `smtp.${domain}` : ""; };

/* Small brand-coloured marks so each connector is recognisable at a glance. */
function Mark({ kind }) {
  if (kind === "email") return <span className="sp-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24"><rect x="2" y="5" width="20" height="14" rx="2.5" fill="#fff" stroke="#EA4335" strokeWidth="1.6" /><path d="M3.5 7.5 12 13.5l8.5-6" fill="none" stroke="#EA4335" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span>;
  if (kind === "google-calendar") return <span className="sp-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24"><rect x="3" y="4" width="18" height="17" rx="3" fill="#fff" stroke="#4285F4" strokeWidth="1.6" /><rect x="3" y="4" width="18" height="5" rx="2" fill="#4285F4" /><text x="12" y="18" textAnchor="middle" fontSize="8" fontWeight="700" fill="#4285F4" fontFamily="Arial, sans-serif">31</text></svg></span>;
  if (kind === "calendly") return <span className="sp-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="9" fill="#fff" stroke="#006BFF" strokeWidth="1.8" /><path d="M15.5 9.2a4.2 4.2 0 1 0 0 5.6" fill="none" stroke="#006BFF" strokeWidth="2" strokeLinecap="round" /></svg></span>;
  const Icon = kind === "voice" ? PhoneCall : kind === "mcp" ? Plug : MessageSquare;
  return <span className="sp-mark" aria-hidden="true"><Icon size={20} /></span>;
}

function Row({ mark, name, status, connected, children, action }) {
  return (
    <li className="sp-row">
      <div className="sp-row-main">
        <Mark kind={mark} />
        <div className="sp-row-text">
          <p>{name}{connected && <span className="sp-pill" data-tone="ok"><CheckCircle2 size={12} aria-hidden="true" />Connected</span>}</p>
          <p>{status}</p>
        </div>
        <div className="sp-actions">{action}</div>
      </div>
      {children}
    </li>
  );
}

/** Remote MCP servers (another app's tools). Each one can then be given to agents on AI crew › Tools & connectors. */
function McpServers({ wsId }) {
  const [servers, setServers] = useState(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: "", url: "", header_name: "", key: "" });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { api.get(`/workspaces/${wsId}/connectors/mcp`).then(({ data }) => setServers(data.servers)).catch(() => setServers([])); }, [wsId]);
  const act = async (key, work, success) => {
    setBusy(key); setError("");
    try { const { data } = await work(); setServers(data.servers); if (success) toast.success(success); return true; }
    catch (failure) { const detail = formatError(failure.response?.data?.detail); if (key === "add") setError(detail); else toast.error(detail); return false; }
    finally { setBusy(""); }
  };
  const add = async (event) => {
    event.preventDefault();
    if (await act("add", () => api.post(`/workspaces/${wsId}/connectors/mcp`, draft), "Server connected")) { setAdding(false); setDraft({ name: "", url: "", header_name: "", key: "" }); }
  };
  const connected = (servers || []).filter((server) => server.status === "connected");
  return (
    <Row mark="mcp" name="MCP servers" connected={connected.length > 0}
      status={servers === null ? "Checking…" : connected.length ? `${connected.length} connected. Give their tools to an agent on AI crew › Tools & connectors.` : "Connect another app’s MCP server with its address and key, then give its tools to your AI crew."}
      action={<button type="button" className="sp-btn" data-kind={connected.length ? undefined : "primary"} onClick={() => setAdding(true)} aria-haspopup="dialog" disabled={(servers || []).length >= 10}>Add server</button>}>
      {(servers || []).length > 0 && <ul className="sp-sublist" aria-label="MCP servers">{servers.map((server) => (
        <li key={server.id} className="sp-subrow">
          <div><p>{server.name} <span className="sp-pill" data-tone={server.status === "connected" ? "ok" : "warn"}>{server.status === "connected" ? `${server.tools.length} tool${server.tools.length === 1 ? "" : "s"}` : "Not reachable"}</span></p>
            <p className="sp-small">{server.status === "connected" ? server.tools.slice(0, 6).map((tool) => tool.name).join(", ") + (server.tools.length > 6 ? "…" : "") : server.error}</p></div>
          <div className="sp-actions">
            <button type="button" className="sp-btn" disabled={busy === `test-${server.id}`} onClick={() => act(`test-${server.id}`, () => api.post(`/workspaces/${wsId}/connectors/mcp/${server.id}/test`), "Checked")}>{busy === `test-${server.id}` && <Loader2 size={16} className="sp-spin" aria-hidden="true" />}Test</button>
            <button type="button" className="sp-btn" disabled={busy === `del-${server.id}`} onClick={() => window.confirm(`Remove ${server.name}? Agents lose its tools.`) && act(`del-${server.id}`, () => api.delete(`/workspaces/${wsId}/connectors/mcp/${server.id}`), "Server removed")}>Remove</button>
          </div>
        </li>))}</ul>}
      {adding && (
        <Modal as="form" title="Add an MCP server" subtitle="Servers that use an address and a key. Servers that need a sign-in are not supported yet." bodyClassName="sp" onClose={() => setAdding(false)} locked={busy === "add"} onSubmit={add}
          footer={<><button type="button" className="sp-btn" onClick={() => setAdding(false)}>Cancel</button><button disabled={busy === "add"} className="sp-btn" data-kind="primary">{busy === "add" && <Loader2 size={16} className="sp-spin" aria-hidden="true" />}Connect</button></>}>
          <label className="sp-field">Name<input required maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Shopify store" className="sp-input" /></label>
          <label className="sp-field">Server address<input required type="url" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} placeholder="https://example.com/mcp" className="sp-input" /></label>
          <div className="sp-grid2">
            <label className="sp-field">Key header<input value={draft.header_name} onChange={(e) => setDraft({ ...draft, header_name: e.target.value })} placeholder="Authorization" className="sp-input" /><span>Leave empty for “Authorization: Bearer …”.</span></label>
            <label className="sp-field">Key<input type="password" autoComplete="new-password" value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} className="sp-input" /><span>Stored encrypted.</span></label>
          </div>
          <p className="sp-small">We connect right away and read the server’s tools. Tools that change something always ask you first before an agent uses them.</p>
          {error && <p role="alert" className="sp-warn">{error}</p>}
        </Modal>
      )}
    </Row>
  );
}

/** Connectors as a simple list: one row per service, one button to connect it. Email already works without setup. */
export default function ConnectorsSettings({ wsId, onOpenVoice }) {
  const [status, setStatus] = useState(null);
  const [voice, setVoice] = useState(null);
  const [open, setOpen] = useState(""); // which row's form is showing
  const [busy, setBusy] = useState("");
  const [mail, setMail] = useState({ email: "", password: "", host: "" });
  const [link, setLink] = useState("");

  const load = useCallback(() => api.get(`/workspaces/${wsId}/connectors`).then(({ data }) => { setStatus(data); setLink(data.calendly?.url || ""); })
    .catch((error) => toast.error(formatError(error.response?.data?.detail))), [wsId]);
  useEffect(() => { load(); api.get(`/workspaces/${wsId}/voice-agent`).then(({ data }) => setVoice(data)).catch(() => setVoice({})); }, [load, wsId]);
  useEffect(() => {
    // The Google sign-in window tells us when it finishes.
    const onMessage = (event) => {
      if (event.data?.type === "CONNECTOR_CONNECTED") { toast.success("Google connected"); setOpen(""); load(); }
      if (event.data?.type === "CONNECTOR_FAILED") toast.error("Google was not connected. Please try again.");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [load]);

  const run = async (key, work, success) => {
    setBusy(key);
    try { const result = await work(); if (result?.data?.email) setStatus(result.data); if (success) toast.success(typeof success === "function" ? success(result) : success); return result || true; }
    catch (error) { toast.error(formatError(error.response?.data?.detail)); return null; }
    finally { setBusy(""); }
  };
  const google = (services) => run("google", async () => {
    const { data } = await api.post(`/workspaces/${wsId}/connectors/google/start`, { services });
    window.open(data.url, "arevei-google", "width=520,height=680");
  });
  const connectMail = async (event) => {
    event.preventDefault();
    const address = mail.email.trim();
    const result = await run("mail", () => api.put(`/workspaces/${wsId}/connectors/email/smtp`, { host: (mail.host || serverFor(address)).trim(), port: 587, username: address, password: mail.password, from_email: address, from_name: "" }), "Your email is connected");
    if (result) { setOpen(""); setMail({ email: "", password: "", host: "" }); }
  };
  const connectCalendly = async (event) => {
    event.preventDefault();
    if (await run("calendly", () => api.put(`/workspaces/${wsId}/connectors/calendly`, { url: link }), "Calendly connected")) setOpen("");
  };

  if (!status) return <div className="sp sp-loading"><Loader2 size={16} className="sp-spin" aria-hidden="true" />Loading connectors…</div>;
  const { email, google: account, calendly, calendar } = status;
  const ownEmail = email.mode !== "platform";
  const services = account.services || [];
  const spinner = (key) => busy === key && <Loader2 size={16} className="sp-spin" aria-hidden="true" />;
  const knownServer = Boolean(MAIL_SERVERS[(mail.email.split("@")[1] || "").trim().toLowerCase()]);
  const voiceReady = Boolean(voice?.active_type && voice.calling_enabled && (voice.active_type !== "master" || voice.trial?.status === "active"));

  return (
    <ul className="sp sp-rows" aria-label="Connectors">
      <Row mark="email" name="Email" connected={ownEmail || email.platform_ready}
        status={ownEmail ? `Sending from ${email.sending_from}` : email.platform_ready ? `Working now from ${email.sending_from}. Nothing to set up.` : "Not available yet. Connect your own email."}
        action={ownEmail
          ? <button type="button" disabled={busy === "mail-off"} onClick={() => run("mail-off", () => (email.mode === "smtp" ? api.delete(`/workspaces/${wsId}/connectors/email/smtp`) : api.patch(`/workspaces/${wsId}/connectors/google`, { send_email: false })), "Back to the built-in email")} className="sp-btn">{spinner("mail-off")}Disconnect</button>
          : <button type="button" onClick={() => setOpen("email")} aria-haspopup="dialog" className="sp-btn">Use my own email</button>}>
        {email.smtp?.last_error && <p role="alert" className="sp-warn">The last email from your account failed, so the built-in email was used. Reconnect with the correct password.</p>}
        {open === "email" && !ownEmail && (
          <Modal title="Use my own email" subtitle="Emails to leads then go from your address." bodyClassName="sp" onClose={() => setOpen("")} locked={busy === "mail"}>
            <button type="button" disabled={busy === "google"} onClick={() => (services.includes("gmail") ? run("gmail-on", () => api.patch(`/workspaces/${wsId}/connectors/google`, { send_email: true }), "Sending from your Gmail") : google([...new Set([...services, "gmail"])]))} className="sp-btn" data-kind="primary" style={{ alignSelf: "flex-start" }}>{spinner("google")}Continue with Gmail</button>
            <form onSubmit={connectMail} className="sp-form">
              <p className="sp-label">Or another email account</p>
              <div className="sp-grid2">
                <label className="sp-field">Email address<input required type="email" value={mail.email} onChange={(e) => setMail({ ...mail, email: e.target.value })} placeholder="sales@yourcompany.com" autoComplete="off" className="sp-input" /></label>
                <label className="sp-field">Password<input required type="password" value={mail.password} onChange={(e) => setMail({ ...mail, password: e.target.value })} autoComplete="new-password" className="sp-input" /></label>
                {mail.email.includes("@") && !knownServer && <label className="sp-field sp-wide">Mail server<input value={mail.host || serverFor(mail.email)} onChange={(e) => setMail({ ...mail, host: e.target.value })} className="sp-input" /><span>We guessed this from your address. Change it only if your email provider gave you a different one.</span></label>}
              </div>
              <p className="sp-small">Some providers need an “app password” instead of your normal one. The password is stored encrypted.</p>
              <div className="sp-actions" style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}><button type="button" className="sp-btn" onClick={() => setOpen("")}>Cancel</button><button disabled={busy === "mail"} className="sp-btn" data-kind="primary">{spinner("mail")}Connect</button></div>
            </form>
          </Modal>
        )}
        <button type="button" disabled={busy === "test"} onClick={() => run("test", () => api.post(`/workspaces/${wsId}/connectors/email/test`), (r) => `Test sent to ${r.data.sent_to}`)} className="sp-linkbtn">{busy === "test" ? "Sending…" : "Send me a test email"}</button>
      </Row>

      <Row mark="google-calendar" name="Google Calendar" connected={calendar.google}
        status={calendar.google ? `${account.account_email}. Meetings are booked when you are free.` : account.status === "reconnect_required" ? "Access expired. Connect again." : "Book meetings only when you are free."}
        action={calendar.google
          ? <button type="button" disabled={busy === "google-off"} onClick={() => run("google-off", () => api.delete(`/workspaces/${wsId}/connectors/google`), "Google disconnected")} className="sp-btn">{spinner("google-off")}Disconnect</button>
          : <button type="button" disabled={busy === "google"} onClick={() => google([...new Set([...services, "calendar"])])} className="sp-btn" data-kind="primary">{spinner("google")}Connect</button>} />

      <Row mark="calendly" name="Calendly" connected={calendly.connected}
        status={calendly.connected ? `${calendly.url.replace("https://", "")}. Leads who ask for a meeting get this link.` : "Leads who ask for a meeting get your booking link."}
        action={calendly.connected
          ? <><button type="button" onClick={() => setOpen("calendly")} aria-haspopup="dialog" className="sp-btn">Change</button><button type="button" disabled={busy === "calendly-off"} onClick={() => run("calendly-off", () => api.delete(`/workspaces/${wsId}/connectors/calendly`), "Calendly disconnected")} className="sp-btn">{spinner("calendly-off")}Disconnect</button></>
          : <button type="button" onClick={() => setOpen("calendly")} aria-haspopup="dialog" className="sp-btn" data-kind="primary">Connect</button>}>
        {open === "calendly" && (
          <Modal as="form" title="Calendly" subtitle="Leads who ask for a meeting get this link." bodyClassName="sp" onClose={() => setOpen("")} locked={busy === "calendly"} onSubmit={connectCalendly}
            footer={<><button type="button" className="sp-btn" onClick={() => setOpen("")}>Cancel</button><button disabled={busy === "calendly"} className="sp-btn" data-kind="primary">{spinner("calendly")}Save</button></>}>
            <label className="sp-field">Your Calendly link<input required value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://calendly.com/your-name/30min" aria-label="Your Calendly link" className="sp-input" /></label>
          </Modal>
        )}
      </Row>

      <Row mark="voice" name="Voice agent" connected={voiceReady}
        status={!voice ? "Checking…" : voiceReady ? `${voice.profile?.agent_name || voice.dedicated?.agent_name || "Your agent"} is making calls${voice.active_type === "master" ? ` · free trial, ${voice.trial.calls_total ? `${voice.trial.calls_left} of ${voice.trial.calls_total} calls and ` : ""}${voice.trial.days_left} days left` : ""}` : voice.active_type ? "Calling is paused or the trial has ended." : "Calls every new lead and follows up by phone."}
        action={onOpenVoice ? <button type="button" onClick={onOpenVoice} className="sp-btn" data-kind={voiceReady ? undefined : "primary"}>{voiceReady ? "Open" : "Set up"}</button>
          : <Link to={`/app/w/${wsId}/agents/voice`} className="sp-btn" data-kind={voiceReady ? undefined : "primary"}>{voiceReady ? "Open" : "Set up"}</Link>} />

      <Row mark="sms" name="SMS" status="Text leads from the CRM with your Twilio number." action={<Link to={`/app/w/${wsId}/settings/voice#sms`} className="sp-btn">Open</Link>} />

      <McpServers wsId={wsId} />
    </ul>
  );
}
