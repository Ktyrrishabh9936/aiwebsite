import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import VoiceAgentSetup, { canCall } from "../../components/VoiceAgentSetup";
import "../../styles/salesmars.css";
import "./Crew.css";

const day = (iso) => { try { return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };

/** The workspace's voice agent: what is in use, the Sarvam sign-in, and the working setup controls. */
export default function VoiceAgent() {
  const { ws } = useOutletContext();
  const [state, setState] = useState(null);
  const [details, setDetails] = useState(null);
  const [account, setAccount] = useState(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  // Reading only: nothing here places a call or changes the agent.
  const load = useCallback(() => {
    api.get(`/workspaces/${ws.id}/voice-agent`).then(({ data }) => setState(data)).catch(() => setState({ error: true }));
    api.get(`/workspaces/${ws.id}/ai-agents/voice-details`).then(({ data }) => setDetails(data)).catch(() => setDetails({ available: false }));
    api.get(`/workspaces/${ws.id}/voice-providers/sarvam/account`).then(({ data }) => setAccount(data)).catch(() => setAccount({ status: "unavailable" }));
  }, [ws.id]);
  useEffect(() => { load(); }, [load]);

  const disconnect = async () => {
    if (!window.confirm("Disconnect the Sarvam account? Your agent keeps making calls; you sign in again to create or change an agent.")) return;
    setBusy(true);
    try { await api.delete(`/workspaces/${ws.id}/voice-providers/sarvam/account`); toast.success("Sarvam account disconnected"); load(); setVersion((value) => value + 1); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(false); }
  };

  const kind = state?.active_type;
  const name = details?.available ? details.name : "";
  const own = kind === "dedicated";
  const status = !state || state.error ? null : !kind ? ["Not set up", ""] : canCall(state) ? ["Calling is on", "good"] : kind === "master" && state.trial?.status !== "active" ? ["Trial ended", "warn"] : ["Calling is paused", "warn"];
  const signedIn = account?.status === "connected";

  return <div className="cw-page">
    <div className="sm cw"><header className="cw-head"><div><h1>Voice agent{name ? ` · ${name}` : ""}</h1>
      <p>{own ? "Your Sarvam voice agent, created and controlled from SalesMars." : kind === "master" ? "Arevei’s trial voice agent, briefed with your business." : "The voice that calls your leads."}</p></div>
      <div className="cw-actions">{status && <span className="cw-chip" data-tone={status[1] || undefined}>{status[0]}</span>}<Link className="cw-btn" data-size="lg" to={`/app/w/${ws.id}/agents`}>← AI crew</Link></div></header></div>
    <div className="cw-voice">
      <div className="cw-legacy"><VoiceAgentSetup key={version} workspaceId={ws.id} onSaved={load} /></div>
      <div className="sm cw-col">
        <section className="cw-card"><div className="cw-card-head"><h2>Agent in use</h2></div>
          {!details ? <p className="cw-muted">Loading…</p> : !details.available ? <p className="cw-muted">No voice agent is set up yet. Start the free trial or connect your own agent on this page.</p> : <>
            <dl className="cw-facts"><dt>Business</dt><dd>{details.business}</dd>{details.settings.map(([label, value]) => <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            <p className="cw-small" style={{ marginTop: 12 }}>Opening line: “{details.greeting.map((part) => (typeof part === "string" ? part : `{{${part.variable}}}`)).join("")}”</p>
            {details.note && <p className="cw-small" style={{ marginTop: 8 }}>{details.note}</p>}</>}</section>
        <section className="cw-card"><div className="cw-card-head"><h2>Sarvam account</h2></div>
          {!account ? <p className="cw-muted">Loading…</p> : <>
            <div className="cw-account" data-state={account.status}><span /><div><p>{signedIn ? "Connected" : account.status === "expired" ? "Signed out" : account.status === "unavailable" ? "Status unavailable" : "Not connected"}</p>
              {signedIn && <p>{account.connected_by ? `by ${account.connected_by}` : ""}{account.connected_by && account.expires_at ? " · " : ""}{account.expires_at ? `sign-in valid until ${day(account.expires_at)}` : ""}</p>}</div></div>
            <div className="cw-note"><b>When the sign-in expires</b> creating and changing agents pause until you sign in again; calls keep running. Sarvam ends every sign-in after 24 hours.</div>
            <p className="cw-small" style={{ margin: "12px 0" }}>{signedIn ? "To sign in again, use Reconnect in the agent setup on this page." : "Sign in from “Connect your own agent” in the agent setup on this page. If the browser sign-in does not return on its own, you can paste the sign-in link there."}</p>
            {(signedIn || account.status === "expired") && <button type="button" className="cw-btn" disabled={busy} onClick={disconnect}>Disconnect</button>}</>}</section>
        <section className="cw-card"><div className="cw-card-head"><h2>Who it calls and when</h2></div>
          <p className="cw-muted">The voice agent makes every AI call. The agents in your crew decide who it calls and why.</p>
          <p style={{ margin: "12px 0 0", display: "flex", flexDirection: "column", gap: 6 }}><Link className="cw-link-strong" to={`/app/w/${ws.id}/agents`}>New lead calling and calling hours →</Link>
            <Link className="cw-link-strong" to={`/app/w/${ws.id}/agents/autonomy`}>Daily run, approvals and limits →</Link></p></section>
      </div>
    </div>
  </div>;
}
