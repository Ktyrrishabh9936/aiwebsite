import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api, { formatError } from "../lib/api";
import DedicatedAgentSetup from "./DedicatedAgentSetup";
import InboundCallsSetup from "./InboundCallsSetup";
import VoiceAgentDetails from "./VoiceAgentDetails";
import "../styles/salesmars.css";
import "./VoiceAgent.css";

const errorMessage = (error, fallback) => {
  const detail = error?.response?.data?.detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && detail.message) return detail.message;
  return detail != null ? formatError(detail) : fallback;
};
const formatDate = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch { return ""; } };

/** True when the workspace's selected voice agent can place calls right now. */
export const canCall = (state) => Boolean(state?.active_type && state.calling_enabled
  && (state.active_type !== "master" || state.trial?.status === "active"));

/** Loads the workspace voice agent; shared by the setup card, the banner and the CRM. */
export function useVoiceAgent(workspaceId) {
  const [state, setState] = useState({ loading: true });
  const reload = () => api.get(`/workspaces/${workspaceId}/voice-agent`)
    .then(({ data }) => setState({ loading: false, ...data }))
    .catch(() => setState({ loading: false, error: true }));
  useEffect(() => { if (workspaceId) reload(); }, [workspaceId]); // eslint-disable-line react-hooks/exhaustive-deps
  return [state, reload, setState];
}

/** Recommends setting up the AI voice agent until the workspace has one, and flags an ended trial. */
export function VoiceAgentBanner({ workspaceId }) {
  const [state] = useVoiceAgent(workspaceId);
  const ended = state.active_type === "master" && state.trial?.status === "expired";
  const key = `voice-agent-banner-dismissed:${workspaceId}:${ended ? "ended" : "setup"}`;
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(key) === "1"; } catch { return false; } });
  if (state.loading || state.error || dismissed || (state.active_type && !ended)) return null;
  const dismiss = () => { try { localStorage.setItem(key, "1"); } catch { /* storage unavailable */ } setDismissed(true); };
  const trialOpen = state.trial?.status === "available";
  return (
    <div role="note" className="sm va va-banner">
      <div>
        <p>{ended ? "Your free voice agent trial has ended" : "Set up your AI voice agent"}</p>
        <p>{ended ? "Your settings and call history are kept. Connect your own agent to keep calling new leads."
          : `It calls each new lead when your calling settings say, qualifies them and updates the CRM.${trialOpen ? ` Try it free for ${state.trial.days} days.` : ""}`}</p>
      </div>
      <div className="va-actions">
        <button type="button" onClick={dismiss} className="va-btn">Later</button>
        <Link to={`/app/w/${workspaceId}/settings/voice#voice`} className="va-btn" data-kind="primary">{ended ? "Connect agent" : "Set up agent"}</Link>
      </div>
    </div>
  );
}

function StatusChip({ state }) {
  const { active_type: type, calling_enabled: on, trial } = state;
  const [text, tone] = !type ? ["Not set up", undefined]
    : type === "master" && trial?.status === "expired" ? ["Trial ended", "bad"]
    : !on ? ["Paused", "warn"]
    : type === "master" ? [`Free trial · ${trial.days_left} day${trial.days_left === 1 ? "" : "s"} left${trial.calls_total ? ` · ${trial.calls_left} of ${trial.calls_total} AI calls left` : ""}`, "good"]
    : ["Your own agent · active", "good"];
  return <span className="va-chip" data-tone={tone}>{text}</span>;
}

/**
 * The workspace's AI voice agent: a 14-day free trial agent or the workspace's own Sarvam agent.
 * `initialChoice` ("trial" | "dedicated") opens that path straight away; `accountTarget` is an element the
 * Sarvam account block is drawn into, for pages that show it in their own column.
 */
export default function VoiceAgentSetup({ workspaceId, onSaved, initialChoice = "", accountTarget }) {
  const [state, reload, setState] = useVoiceAgent(workspaceId);
  const [form, setForm] = useState(null);
  const [choice, setChoice] = useState(initialChoice);
  const [showOwn, setShowOwn] = useState(initialChoice === "dedicated");
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (state.loading || state.error) return;
    const p = state.profile || {};
    setForm({ agent_name: p.agent_name || state.defaults?.agent_name || "", business_name: p.business_name || state.defaults?.business_name || "",
      business_details: p.business_details || "", behaviour: p.behaviour || "" });
  }, [state.loading, state.error, state.profile, state.defaults]);

  if (state.loading || (!state.error && !form)) return <section className="sm va" data-card><p className="va-muted">Loading voice agent…</p></section>;
  if (state.error) {
    return (
      <section className="sm va" data-card>
        <h2 className="va-title">Agent settings</h2>
        <p className="va-muted">Could not load your voice agent.</p>
        <div><button type="button" onClick={() => { setState({ loading: true }); reload(); }} className="va-btn">Retry</button></div>
      </section>
    );
  }

  const { active_type: type, trial, dedicated } = state;
  const trialActive = trial?.status === "active";
  const valid = form.agent_name.trim() && form.business_name.trim();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const act = async (name, request, success) => {
    setBusy(name); setMessage("");
    try {
      const { data } = await request();
      if (data && "active_type" in data) setState({ loading: false, ...data }); else await reload();
      setMessage(success); setConfirm(null); setChoice(""); onSaved?.();
      return true;
    } catch (error) {
      setMessage(errorMessage(error, "Something went wrong. Try again."));
      return false;
    } finally { setBusy(""); }
  };
  const base = `/workspaces/${workspaceId}/voice-agent`;
  const saveProfile = () => act("save", () => api.put(base, form), "Saved. The next call uses these settings.");
  const startTrial = () => act("trial", () => api.post(`${base}/trial`, form), `Your free trial has started. New leads will be called automatically for ${trial.days} days.`);
  const setCalling = (enabled) => act("calling", () => api.post(`${base}/calling`, { enabled }), enabled ? "Calling resumed." : "Calling paused.");
  const switchTo = (agentType) => act("switch", () => api.post(`${base}/switch`, { agent_type: agentType }),
    agentType === "master" ? "The free-trial agent now handles new calls." : "Your own agent now handles new calls.");
  const ownConnected = async () => {
    // Keep the details used to create the agent as the workspace profile.
    if (form.agent_name.trim() && form.business_name.trim()) await api.put(`/workspaces/${workspaceId}/voice-agent`, form).catch(() => {});
    await reload(); onSaved?.();
  };
  const generate = async () => {
    setBusy("generate"); setMessage("");
    try {
      const { data } = await api.post(`${base}/generate`, { business_name: form.business_name, notes: form.business_details });
      setForm((f) => ({ ...f, business_details: data.business_details || f.business_details, behaviour: f.behaviour.trim() ? f.behaviour : (data.behaviour || "") }));
      setMessage(data.business_details ? "Draft ready. Review and edit it before saving." : "Add your business profile in Brain first, or write the details here.");
    } catch (error) {
      setMessage(errorMessage(error, "Could not generate details. Try again."));
    } finally { setBusy(""); }
  };

  // The own-agent path uses the words of the Sarvam agent form; the trial keeps its simpler ones.
  const own = type === "dedicated" || (!type && choice === "dedicated") || (type === "master" && showOwn && !dedicated?.configured);
  const profileFields = (
    <>
      <div className="va-g2">
        <label className="va-label">Agent name<input className="va-input" maxLength={50} value={form.agent_name} onChange={set("agent_name")} placeholder="e.g. Priya" /><span>Up to 50 letters. The name your agent introduces itself with.</span></label>
        <label className="va-label">Business name<input className="va-input" maxLength={120} value={form.business_name} onChange={set("business_name")} /></label>
      </div>
      <label className="va-label">
        <span className="va-label-row">{own ? "What you offer" : "Business details"}
          <button type="button" onClick={generate} disabled={!!busy} className="va-text">{busy === "generate" ? "Generating…" : "Generate with AI"}</button>
        </span>
        <textarea className="va-input" rows={4} maxLength={3000} value={form.business_details} onChange={set("business_details")} placeholder="What you sell, who you serve, locations, key facts callers ask about." />
      </label>
      <label className="va-label">{own ? "Instructions" : "Agent behaviour"}
        <textarea className="va-input" rows={4} maxLength={3000} value={form.behaviour} onChange={set("behaviour")} placeholder="Tone, the questions to ask, what counts as a qualified lead, and the next step to agree on (e.g. book a site visit)." />
      </label>
    </>
  );
  const confirmBox = confirm && (
    <div role="alertdialog" aria-label="Confirm change" className="va-note" data-tone="warn">
      <p style={{ margin: "0 0 10px", color: "var(--sm-warm-ivory)" }}>{confirm.text}</p>
      <div className="va-actions">
        <button type="button" disabled={!!busy} onClick={confirm.run} className="va-btn" data-kind="primary">{busy ? "Working…" : confirm.label}</button>
        <button type="button" disabled={!!busy} onClick={() => setConfirm(null)} className="va-btn">Cancel</button>
      </div>
    </div>
  );
  const askSwitch = (agentType) => setConfirm({
    label: "Switch", run: () => switchTo(agentType),
    text: agentType === "master" ? "New calls will be placed by the free-trial agent instead of your own agent. Your own agent stays connected and you can switch back any time."
      : "New calls will be placed by your own agent instead of the free-trial agent. Your trial settings are kept. Calls already in progress are not affected.",
  });
  const askTrialFromOwn = () => setConfirm({
    label: "Start trial", run: startTrial,
    text: `This starts your one-time ${trial.days}-day free trial and makes the trial agent handle new calls. Your own agent stays connected and you can switch back any time.`,
  });

  return (
    <section className="sm va" data-card aria-label="AI voice agent">
      <div className="va-head">
        <div>
          <h2>Agent settings</h2>
          <p className="va-muted">{own ? "Every field below is sent to Sarvam when the agent is created." : "Your agent calls new leads, qualifies them and updates the CRM."}</p>
        </div>
        <StatusChip state={state} />
      </div>

      {!type && <>
        <div className="va-tiles">
          <button type="button" className="va-tile" aria-pressed={choice === "trial"} disabled={trial?.status !== "available"} onClick={() => { setChoice("trial"); setMessage(""); }}>
            <span>Start {trial?.days || 14}-day free trial</span>
            <span>{trial?.status === "expired" ? `Your free trial ended on ${formatDate(trial.expires_at)}.`
              : trial?.status === "unavailable" ? "The free trial isn't available right now."
              : "Ready-to-use agent. No accounts or keys needed. Just tell it about your business."}</span>
          </button>
          <button type="button" className="va-tile" aria-pressed={choice === "dedicated"} onClick={() => { setChoice("dedicated"); setMessage(""); }}>
            <span>Connect your own agent</span>
            <span>Use your own Sarvam account, telephony connection and number for a dedicated agent.</span>
          </button>
        </div>
        {choice && profileFields}
        {choice === "trial" && <>
          <p className="va-small" data-trial-note>{trial.calls_total ? `The trial gives you ${trial.calls_total} free AI calls and runs for ${trial.days} days from today, whichever ends first` : `The trial runs for ${trial.days} days from today`}{trial.calling_number ? ` and calls come from ${trial.calling_number}` : ""}. Editing your agent later never restarts it.</p>
          <div><button type="button" disabled={!!busy || !valid} onClick={startTrial} className="va-btn" data-kind="primary" data-size="lg">{busy === "trial" ? "Starting…" : `Start ${trial.days}-day free trial`}</button></div>
        </>}
        {choice === "dedicated" && <DedicatedAgentSetup workspaceId={workspaceId} profile={form} configured={dedicated?.configured} onConnected={ownConnected} accountTarget={accountTarget} />}
      </>}

      {type === "master" && <>
        {trial.status === "expired"
          ? <div role="alert" className="va-note" data-tone="bad">Your free trial ended on {formatDate(trial.expires_at)}. Trial calls have stopped; your settings and call history are kept. Connect your own agent to keep calling.</div>
          : <p className="va-muted">Free trial ends on {formatDate(trial.expires_at)}.{trial.calling_number ? ` Calls come from ${trial.calling_number}.` : ""}</p>}
        {profileFields}
        <p className="va-small">Changes apply from the next call.</p>
        <div className="va-actions">
          <button type="button" disabled={!!busy || !valid} onClick={saveProfile} className="va-btn" data-kind="primary" data-size="lg">{busy === "save" ? "Saving…" : "Save changes"}</button>
          {trialActive && (state.calling_enabled
            ? <button type="button" disabled={!!busy} onClick={() => setCalling(false)} className="va-btn" data-size="lg">Pause calling</button>
            : <button type="button" disabled={!!busy} onClick={() => setCalling(true)} className="va-btn" data-size="lg">Resume calling</button>)}
        </div>
        <hr className="va-rule" />
        <p className="va-title">Your own agent</p>
        {dedicated?.configured
          ? <><p className="va-muted">{dedicated.agent_name ? `"${dedicated.agent_name}"` : "Your dedicated agent"} is connected{dedicated.calling_number ? ` (${dedicated.calling_number})` : ""} but not handling calls.</p>
            {!confirm && <div><button type="button" disabled={!!busy} onClick={() => askSwitch("dedicated")} className="va-btn">Switch to your own agent</button></div>}</>
          : <div><button type="button" onClick={() => setShowOwn((v) => !v)} aria-expanded={showOwn} className="va-btn">{showOwn ? "Hide" : "Connect your own agent"}</button></div>}
        {showOwn && !dedicated?.configured && <DedicatedAgentSetup workspaceId={workspaceId} profile={form} configured={false} onConnected={ownConnected} accountTarget={accountTarget} />}
      </>}

      {type === "dedicated" && <>
        <div className="va-box"><div className="va-line">
          <span className="va-dot" data-state={state.calling_enabled ? "connected" : "expired"} aria-hidden="true" />
          <div>
            <p>{dedicated?.agent_name || "Your dedicated agent"}</p>
            <p>{dedicated?.calling_number ? `Calls from ${dedicated.calling_number} · ` : ""}Connection: {(dedicated?.status || "unverified").replaceAll("_", " ")}{dedicated?.last_verified_at ? ` · checked ${formatDate(dedicated.last_verified_at)}` : ""}</p>
          </div>
          {state.calling_enabled
            ? <button type="button" disabled={!!busy} onClick={() => setCalling(false)} className="va-btn">Pause calling</button>
            : <button type="button" disabled={!!busy} onClick={() => setCalling(true)} className="va-btn" data-kind="primary">Resume calling</button>}
        </div>
        {(trialActive || trial?.status === "available") && !confirm && <div className="va-actions">
          {trialActive && <button type="button" disabled={!!busy} onClick={() => askSwitch("master")} className="va-text">Switch to free-trial agent</button>}
          {trial?.status === "available" && <button type="button" disabled={!!busy || !valid} onClick={askTrialFromOwn} className="va-text">Try the {trial.days}-day free trial</button>}
        </div>}</div>
        {profileFields}
        <div><button type="button" disabled={!!busy || !valid} onClick={saveProfile} className="va-btn">{busy === "save" ? "Saving…" : "Save details"}</button></div>
        <DedicatedAgentSetup workspaceId={workspaceId} profile={form} configured onConnected={ownConnected} accountTarget={accountTarget} />
        <InboundCallsSetup workspaceId={workspaceId} />
        <VoiceAgentDetails workspaceId={workspaceId} refreshKey={`${dedicated?.agent_name}:${dedicated?.app_version}:${state.profile?.business_details}:${state.profile?.behaviour}`} />
      </>}

      {confirmBox}
      {message && <p role="status" className="va-status">{message}</p>}
    </section>
  );
}
