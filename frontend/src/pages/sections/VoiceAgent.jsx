import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import VoiceAgentSetup, { canCall } from "../../components/VoiceAgentSetup";
import "../../styles/salesmars.css";
import "./Crew.css";
import "../../components/VoiceAgent.css";
import { Lines, Rows } from "../../components/Skeleton";
import { cachedGet } from "../../lib/cache";

const day = (iso) => { try { return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
const reason = (e) => { const d = e.response?.data?.detail; return (d && typeof d === "object" && !Array.isArray(d) && d.message) || formatError(d || e.message); };

/** The versions Sarvam holds for the workspace's own agent, and which one calls use. */
function Versions({ wsId, refreshKey }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(0);
  const base = `/workspaces/${wsId}/voice-providers/sarvam/versions`;
  useEffect(() => { let live = true; api.get(base).then(({ data: d }) => { if (live) setData(d); }).catch(() => { if (live) setData({ versions: [], failed: true }); }); return () => { live = false; }; }, [base, refreshKey]);
  const use = async (version) => {
    setBusy(version);
    try { const { data: d } = await api.post(`${base}/${version}/use`, {}); setData(d); toast.success(`Calls now use version ${version}`); }
    catch (e) { toast.error(reason(e)); }
    finally { setBusy(0); }
  };
  return <section className="cw-card" aria-label="Versions"><div className="cw-card-head"><h2>Versions</h2></div>
    <p className="cw-muted" style={{ marginBottom: 8 }}>Read from Sarvam. Each publish creates a new version.</p>
    {!data ? <div className="sk-stack" role="status" aria-label="Loading"><Rows count={3} rowHeight={52} avatar={false} /></div> : data.failed ? <p className="cw-muted">Could not load the versions. Reload the page to try again.</p> : <>
      <ul className="va-rows">{data.versions.map((item) => <li key={item.app_version}>
        <span><b className="va-ver">v{item.app_version}</b>{item.created_at ? <span className="cw-muted"> · Published {day(item.created_at)}</span> : ""}{item.description ? <span className="cw-small" style={{ display: "block" }}>{item.description}</span> : null}</span>
        {String(item.app_version) === String(data.current) ? <span className="va-chip" data-tone="good">Calls use this</span>
          : <button type="button" className="cw-btn" disabled={Boolean(busy)} onClick={() => use(item.app_version)}>{busy === item.app_version ? "Switching…" : "Use this version for calls"}</button>}</li>)}</ul>
      {data.needs_sign_in && <p className="cw-small" style={{ marginTop: 8 }}>Only the version in use is shown. Reconnect Sarvam to see the older ones.</p>}</>}
  </section>;
}

/** Places one normal call to the owner's own phone, so they hear the agent before leads do. */
function TestCall({ wsId, ready }) {
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const call = async (event) => {
    event.preventDefault();
    setBusy(true); setMessage("");
    try {
      const { data } = await api.post(`/workspaces/${wsId}/voice-providers/test-call`, { phone: phone.replace(/[\s-]/g, "") });
      setMessage(["queued", "initiated", "started", "ringing"].includes(data.status) || !data.reason ? `Calling ${data.phone || phone} now. Pick up to hear your agent.` : `The call did not start: ${data.reason}`);
    } catch (e) { setMessage(`The call did not start: ${reason(e)}`); }
    finally { setBusy(false); }
  };
  return <section className="cw-card" aria-label="Test call"><div className="cw-card-head"><h2>Test before leads hear it</h2></div>
    <form className="va-actions" onSubmit={call}><input className="va-input" style={{ flex: 1, minWidth: 160 }} type="tel" required aria-label="Your phone number" placeholder="+919876543210" value={phone} onChange={(event) => setPhone(event.target.value)} />
      <button type="submit" className="cw-btn" data-kind="primary" data-size="lg" disabled={busy || !ready || !/^\+[1-9][\d\s-]{7,18}$/.test(phone.trim())}>{busy ? "Calling…" : "Call me"}</button></form>
    <p className="cw-small" style={{ marginTop: 10 }}>{ready ? "Creates a test lead in your name (or reuses the one made earlier) and calls your phone with this agent. It counts as one call. Use the international format with country code." : "Available once calling is on for this workspace."}</p>
    {message && <p role="status" className="va-status" style={{ marginTop: 10 }}>{message}</p>}
  </section>;
}

/** The workspace's voice agent: its settings, the Sarvam sign-in, versions and a test call. */
export default function VoiceAgent() {
  const { ws } = useOutletContext();
  const [state, setState] = useState(null);
  const [details, setDetails] = useState(null);
  const [account, setAccount] = useState(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [saves, setSaves] = useState(0);
  const [slot, setSlot] = useState(null);

  // Reading only: nothing here places a call or changes the agent.
  const load = useCallback(() => {
    cachedGet(`/workspaces/${ws.id}/voice-agent`, undefined, setState).catch(() => setState({ error: true }));
    cachedGet(`/workspaces/${ws.id}/ai-agents/voice-details`, undefined, setDetails).catch(() => setDetails({ available: false }));
    cachedGet(`/workspaces/${ws.id}/voice-providers/sarvam/account`, undefined, setAccount).catch(() => setAccount({ status: "unavailable" }));
  }, [ws.id]);
  useEffect(() => { load(); }, [load]);

  const disconnect = async () => {
    if (!window.confirm("Disconnect the Sarvam account? Your agent keeps making calls; you sign in again to create or change an agent.")) return;
    setBusy(true);
    try { await api.delete(`/workspaces/${ws.id}/voice-providers/sarvam/account`); toast.success("Sarvam account disconnected"); load(); setVersion((value) => value + 1); }
    catch (e) { toast.error(reason(e)); }
    finally { setBusy(false); }
  };

  const kind = state?.active_type;
  const name = details?.available ? details.name : "";
  const own = kind === "dedicated";
  const status = !state || state.error ? null : !kind ? ["Not set up", ""] : canCall(state) ? ["Calling is on", "good"] : kind === "master" && state.trial?.status !== "active" ? ["Trial ended", "warn"] : ["Calling is paused", "warn"];
  const signedIn = account?.status === "connected";
  const expired = account?.status === "expired";

  return <div className="sm cw">
    <header className="cw-head"><div><h1>Voice agent{name ? ` · ${name}` : ""}</h1>
      <p>{own ? "Your Sarvam voice agent, created and controlled from SalesMars." : kind === "master" ? "The SalesMars trial voice agent, briefed with your business." : "The voice that calls your leads."}</p></div>
      <div className="cw-actions">{status && <span className="cw-chip" data-tone={status[1] || undefined}>{status[0]}</span>}<Link className="cw-btn" data-size="lg" to={`/app/w/${ws.id}/agents`}>← AI crew</Link></div></header>
    <div className="cw-voice">
      <VoiceAgentSetup key={version} workspaceId={ws.id} onSaved={() => { load(); setSaves((value) => value + 1); }} accountTarget={slot} />
      <div className="cw-col">
        <section className="cw-card" aria-label="Sarvam account"><div className="cw-card-head"><h2>Sarvam account</h2></div>
          <div ref={setSlot} className="va-slot" />
          <div className="va-fallback">{!account ? <div className="sk-stack" role="status" aria-label="Loading"><Lines count={3} /></div> : <>
            <div className="cw-account" data-state={account.status}><span /><div><p>{signedIn ? "Connected" : expired ? "Signed out" : account.status === "unavailable" ? "Status unavailable" : "Not connected"}</p>
              {signedIn && <p>{account.connected_by ? `by ${account.connected_by}` : ""}{account.connected_by && account.expires_at ? " · " : ""}{account.expires_at ? `sign-in valid until ${day(account.expires_at)}` : ""}</p>}</div></div>
            <p className="va-note" data-tone={expired ? "warn" : undefined}><b>{expired ? "Sign-in expired." : "When the sign-in expires"}</b> {expired ? "Creating and changing agents are paused until you sign in again; calls keep running." : "creating and changing agents pause until you sign in again; calls keep running. Sarvam ends every sign-in after 24 hours."}</p>
            <p className="cw-small" style={{ margin: "12px 0 0" }}>Sign in from “Connect your own agent” in the agent settings on this page. If the browser sign-in does not return on its own, you can paste the sign-in link there.</p></>}</div>
          {(signedIn || expired) && <button type="button" className="cw-btn" style={{ marginTop: 12 }} disabled={busy} onClick={disconnect}>Disconnect</button>}</section>
        {own && <Versions wsId={ws.id} refreshKey={saves} />}
        {kind && <TestCall wsId={ws.id} ready={canCall(state)} />}
        <section className="cw-card"><div className="cw-card-head"><h2>Agent in use</h2></div>
          {!details ? <div className="sk-stack" role="status" aria-label="Loading"><Lines count={4} /></div> : !details.available ? <p className="cw-muted">No voice agent is set up yet. Start the free trial or connect your own agent on this page.</p> : <>
            <dl className="cw-facts"><dt>Business</dt><dd>{details.business}</dd>{details.settings.map(([label, value]) => <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            <p className="cw-small" style={{ marginTop: 12 }}>Opening line: “{details.greeting.map((part) => (typeof part === "string" ? part : `{{${part.variable}}}`)).join("")}”</p>
            {details.note && <p className="cw-small" style={{ marginTop: 8 }}>{details.note}</p>}</>}</section>
        <section className="cw-card"><div className="cw-card-head"><h2>Who it calls and when</h2></div>
          <p className="cw-muted">The voice agent makes every AI call. Who it calls and when comes from your new-lead calling rule, your automations and the daily AI run.</p>
          <p style={{ margin: "12px 0 0", display: "flex", flexDirection: "column", gap: 6 }}><Link className="cw-link-strong" to={`/app/w/${ws.id}/agents`}>New lead calling and calling hours →</Link>
            <Link className="cw-link-strong" to={`/app/w/${ws.id}/agents/autonomy`}>Daily run, approvals and limits →</Link></p></section>
      </div>
    </div>
  </div>;
}
