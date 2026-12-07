import { useEffect, useRef, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import SettingsNav, { canManage } from "../../components/SettingsNav";
import VoiceAgentSetup, { useVoiceAgent } from "../../components/VoiceAgentSetup";
import ConnectorsSettings from "../../components/ConnectorsSettings";
import TwilioSmsSettings from "../../components/TwilioSmsSettings";
import DailyAiSettings from "../../components/DailyAiSettings";
import { ModelPicker } from "../../components/ModelPicker";

const HASH_PANEL = { voice: "voice", connectors: "channels", sms: "channels", "daily-ai": "daily" };

/** What the "Active voice agent" card says for the workspace's current agent. */
function activeAgent(state, ws) {
  const { active_type: type, trial, dedicated, profile } = state;
  const name = profile?.business_name || ws.name;
  if (type === "master") {
    const ended = trial?.status === "expired";
    return { title: "Arevei trial agent", text: ended ? "Trial ended · connect your own voice agent to keep calling" : `Sarvam · calls as ${name} · nothing to set up`,
      pill: ended ? "Trial ended" : trial?.calls_total ? `${trial.calls_left} of ${trial.calls_total} free calls left` : `${trial?.days_left ?? 0} days left`, tone: ended ? "warn" : "amber", pips: !ended && trial?.calls_total ? trial : null };
  }
  if (type) return { title: dedicated?.agent_name || "Your own voice agent", text: [`Calls as ${name}`, dedicated?.calling_number && `from ${dedicated.calling_number}`, "billed by your provider"].filter(Boolean).join(" · "),
    pill: state.calling_enabled ? "Active" : "Paused", tone: state.calling_enabled ? "ok" : "warn" };
  return { title: "No voice agent yet", text: trial?.status === "available" ? `Start with ${trial.calls_total || 5} free AI calls on Arevei’s agent, or connect your own.` : "Connect your own voice agent to call leads.", pill: "Not set up" };
}

export default function SettingsVoice() {
  const { ws, setWs } = useOutletContext();
  const { user } = useAuth();
  const owner = canManage(ws, user);
  const [agent, reloadAgent] = useVoiceAgent(ws.id);
  const [channels, setChannels] = useState(null);
  const [sms, setSms] = useState(null);
  const [panel, setPanel] = useState(() => HASH_PANEL[window.location.hash.slice(1)] || "");
  const [line, setLine] = useState({ connected: false, caller_phone: "", service_enabled: false });
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const panelBox = useRef(null);

  useEffect(() => {
    api.get(`/workspaces/${ws.id}/connectors`).then(({ data }) => setChannels(data)).catch(() => setChannels({}));
    api.get(`/workspaces/${ws.id}/crm/sms/config`).then(({ data }) => setSms(data)).catch(() => setSms({}));
    api.get(`/ai-manager/voice/workspaces/${ws.id}/connection`).then(({ data }) => { setLine(data); setPhone(data.caller_phone || ""); }).catch(() => {});
  }, [ws.id]);
  useEffect(() => { if (panel) panelBox.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); }, [panel]);

  const open = (name) => setPanel(panel === name ? "" : name);
  const saveLine = async (request, message) => {
    setBusy(true);
    try { const { data } = await request(); setLine(data); setPhone(data.caller_phone || ""); toast.success(message); }
    catch (error) { toast.error(formatError(error.response?.data?.detail || "Could not save this phone")); }
    finally { setBusy(false); }
  };
  const changeModel = async (modelId) => {
    try { const { data } = await api.patch(`/workspaces/${ws.id}`, { model_id: modelId }); setWs(data); toast.success("Model updated"); }
    catch (error) { toast.error(formatError(error.response?.data?.detail || error.message)); }
  };

  const card = agent.loading || agent.error ? null : activeAgent(agent, ws);
  const email = channels?.email;
  const rows = channels && [
    ["Email", email?.sending_from ? `${{ smtp: "Your mail server", gmail: "Google", platform: "SalesMars mail" }[email.mode] || "Email"} · ${email.sending_from}` : "Your Google account or your own mail server", email?.mode && (email.mode !== "platform" || email.platform_ready) ? ["Connected", "ok"] : ["Not set", ""]],
    ["Calendar", channels.calendar?.google ? `Google Calendar${channels.google?.account_email ? ` · ${channels.google.account_email}` : ""}` : "Google Calendar", channels.calendar?.google ? ["Connected", "ok"] : ["Not set", ""]],
    ["Calendly", channels.calendly?.url || "Your booking link", channels.calendly?.connected ? ["Connected", "ok"] : ["Not set", ""]],
    ["SMS", sms?.from_number ? `Twilio · ${sms.from_number}` : "Twilio", sms?.enabled ? ["Connected", "ok"] : ["Not set", ""]],
    ["WhatsApp", "Business number", ["Coming soon", ""]],
  ];

  return <div className="sm st">
    <SettingsNav ws={ws} current="voice" />
    <div className="st-split">
      <div className="st-col">
        <section className="st-card st-active"><p className="st-label">ACTIVE VOICE AGENT</p>
          {agent.loading ? <p className="st-muted">Loading your voice agent…</p> : agent.error ? <p role="alert" className="sm-alert">Could not load your voice agent. Reload the page to try again.</p> : <>
            <div className="st-active-row"><div><p>{card.title}</p><p>{card.text}</p></div><span className="st-pill" data-tone={card.tone}>{card.pill}</span></div>
            {card.pips && <div className="st-pips" role="img" aria-label={`${card.pips.calls_used} of ${card.pips.calls_total} calls used`}>{Array.from({ length: card.pips.calls_total }, (_, i) => <span key={i} data-used={i >= card.pips.calls_left || undefined} />)}</div>}
            <div className="st-actions" style={{ marginTop: 14 }}><button type="button" className="st-btn" aria-expanded={panel === "voice"} onClick={() => open("voice")}>{agent.active_type ? "Manage voice agent" : "Set up voice agent"}</button></div></>}
        </section>
        <section className="st-card"><h2>Connect your own voice agent</h2>
          <p className="st-muted">Needed on Growth and Growth Pro. Calls then run on your own account and are billed by your provider.</p>
          <div className="st-choice">
            <div><p>Sarvam <span className="st-pill" data-tone="amber">Recommended</span></p><p>We build your agent in your Sarvam account for you. About 5 minutes.</p><button type="button" className="st-btn" data-kind="primary" onClick={() => setPanel("voice")}>Connect Sarvam</button></div>
            <div><p>Plivo</p><p>Use your Plivo AI Studio agent flow. For advanced setups.</p><button type="button" className="st-btn" onClick={() => setPanel("voice")}>Connect Plivo</button></div>
          </div></section>
        <section className="st-card"><h2>Inbound calls</h2><p className="st-muted">Let leads call your AI agent back on a number you choose.</p>
          <button type="button" className="st-btn" onClick={() => setPanel("voice")}>Set up inbound calls</button></section>
        {owner && <section className="st-card"><h2>Daily AI run</h2>
          <p className="st-muted">Every day your AI reads the CRM, writes the plan, emails it to you and works through it. <Link to={`/app/w/${ws.id}/daily-plan`}>Open today’s plan</Link> · <Link to={`/app/w/${ws.id}/qualification`}>Qualification questions</Link></p>
          <button type="button" className="st-btn" aria-expanded={panel === "daily"} onClick={() => open("daily")}>{panel === "daily" ? "Close" : "Change time and rules"}</button></section>}
      </div>
      <div className="st-col">
        <section className="st-card"><div className="st-head"><h2>Messaging and meetings</h2>{owner && <button type="button" className="sm-link" aria-expanded={panel === "channels"} onClick={() => open("channels")}>{panel === "channels" ? "Close" : "Manage"}</button>}</div>
          {!rows ? <p className="st-muted">Checking your connections…</p> : <ul className="st-rows">{rows.map(([name, text, [pill, tone]]) => <li key={name}><span><b>{name}</b><span>{text}</span></span><span className="st-pill" data-tone={tone || undefined}>{pill}</span></li>)}</ul>}
          {!owner && <p className="st-muted" style={{ marginTop: 12 }}>Only the workspace owner can change email, calendar and SMS connections.</p>}</section>
        <section className="st-card"><h2>Call your AI Manager</h2>
          <p className="st-muted">Add your phone number to call the AI Manager for a report. {line.connected ? `Connected to ${ws.name}.` : "Private test, off by default."}</p>
          {panel !== "line" ? <button type="button" className="st-btn" onClick={() => setPanel("line")}>{line.connected ? "Change number" : "Set up"}</button> : <form className="st-form" style={{ marginTop: 12 }} onSubmit={(event) => { event.preventDefault(); saveLine(() => api.put(`/ai-manager/voice/workspaces/${ws.id}/connection`, { caller_phone: phone.trim() }), "Phone connected to this workspace"); }}>
            <label className="sm-field">Your calling phone number<input className="sm-input" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+919876543210" autoFocus /></label>
            <p className="st-muted">Use the international format with country code. Connecting the same phone from another workspace moves your calls to that workspace.</p>
            {!line.service_enabled && <p className="st-muted" style={{ color: "var(--sm-warning)" }}>The number can be saved, but the voice line is switched off by Arevei for now.</p>}
            <div className="st-actions"><button type="submit" className="st-btn" data-kind="primary" disabled={busy || !phone.trim()}>{line.connected ? "Update number" : "Connect phone"}</button>
              {line.connected && <button type="button" className="st-btn" disabled={busy} onClick={() => saveLine(() => api.delete(`/ai-manager/voice/workspaces/${ws.id}/connection`), "Phone disconnected from this workspace")}>Disconnect</button>}
              <button type="button" className="st-btn" onClick={() => setPanel("")}>Close</button></div></form>}</section>
        <section className="st-card"><h2>AI model</h2><p className="st-muted" style={{ marginBottom: 12 }}>Used by the AI Manager and qualification. Most people never need to change this.</p>
          <ModelPicker value={ws.model_id} onChange={changeModel} /></section>
      </div>
    </div>
    <div ref={panelBox} className="st-legacy">
      {panel === "voice" && <div id="voice"><VoiceAgentSetup workspaceId={ws.id} onSaved={reloadAgent} /></div>}
      {panel === "channels" && owner && <><section id="connectors" className="border border-border rounded-md bg-card p-6 space-y-5">
        <div><h2 className="font-display text-xl font-bold">Connectors</h2><p className="text-sm text-muted-foreground mt-1">Email already works. Connect your own email, a calendar or Calendly if you want to use your accounts.</p></div>
        <ConnectorsSettings wsId={ws.id} onOpenVoice={() => setPanel("voice")} /></section>
        <div id="sms"><TwilioSmsSettings wsId={ws.id} /></div></>}
      {panel === "daily" && owner && <section id="daily-ai" className="border border-border rounded-md bg-card p-6 space-y-5"><h2 className="font-display text-xl font-bold">Daily AI run</h2><DailyAiSettings wsId={ws.id} /></section>}
    </div>
  </div>;
}
