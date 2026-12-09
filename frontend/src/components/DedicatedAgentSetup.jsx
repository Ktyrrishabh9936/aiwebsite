import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import api, { formatError } from "../lib/api";
import SarvamPasteSignIn from "./SarvamPasteSignIn";
import "../styles/salesmars.css";
import "./VoiceAgent.css";

const VoiceProviders = lazy(() => import("./VoiceProviders"));
export const LANGUAGES = ["English", "Hindi", "Bengali", "Gujarati", "Kannada", "Konkani", "Malayalam", "Tamil", "Telugu", "Punjabi", "Odia", "Marathi", "Assamese"];
export const DEFAULT_OPENING = "Hi, am I speaking with {{lead_name}}?";
const STEPS = [["created", "Agent created in Sarvam"], ["prompt_written", "Your instructions written"], ["verified", "Checked"], ["committed", "Published"], ["connected", "Saved to SalesMars: calls use it now"]];
const newKey = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
const detail = (error) => { const d = error?.response?.data?.detail; return d && typeof d === "object" && !Array.isArray(d) ? d : null; };
const errorMessage = (error, fallback) => detail(error)?.message || (error?.response?.data?.detail != null ? formatError(error.response.data.detail) : fallback);
const until = (value) => { try { return value ? new Date(value).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : ""; } catch { return ""; } };
const agentNameFor = (business) => `${(business || "My").replace(/[^\w\- ()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 34) || "My"} Lead Qualifier`;

/** The five steps of creating an agent, ticked as the server reports them. */
export function CreationSteps({ creation, working }) {
  const done = new Set(creation?.steps || []);
  if (creation?.status === "connected") done.add("connected");
  const next = STEPS.find(([key]) => !done.has(key))?.[0];
  return <ol className="va-steps" aria-label="Creating the agent">{STEPS.map(([key, label]) => <li key={key} data-done={done.has(key) || undefined} data-now={(working && key === next) || undefined}>
    <span aria-hidden="true">✓</span>{key === "committed" && creation?.app_version ? `Published as version ${creation.app_version}` : label}</li>)}</ol>;
}

/**
 * The workspace's own Sarvam agent: sign in to Sarvam, then create an agent there (or publish changes to
 * the one in use) with the business details from the form above. Manual setup stays as a fallback.
 */
export default function DedicatedAgentSetup({ workspaceId, profile, configured, onConnected, accountTarget }) {
  const base = `/workspaces/${workspaceId}/voice-providers`;
  const [account, setAccount] = useState({ status: "loading" });
  const [connections, setConnections] = useState([]);
  const [voices, setVoices] = useState([]);
  const [keySaved, setKeySaved] = useState(false);
  const [form, setForm] = useState({ agent_name: "", connection_id: "", agent_phone_number: "", initial_language: "English", voice_id: "", api_key: "", objective: "", intro_message: DEFAULT_OPENING });
  const [languages, setLanguages] = useState(["English", "Hindi"]);
  const [creationKey, setCreationKey] = useState(newKey);
  const [creation, setCreation] = useState(null);
  const [unsaved, setUnsaved] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState(false);
  const [pasting, setPasting] = useState(false);
  const listener = useRef(null);
  const connected = account.status === "connected";

  const loadAccount = async () => {
    try {
      const [{ data }, providers] = await Promise.all([api.get(`${base}/sarvam/account`), api.get(base).catch(() => ({ data: [] }))]);
      const sarvam = (providers.data || []).find?.((p) => p.provider === "sarvam");
      setKeySaved(Boolean(sarvam?.configured_secrets?.includes("api_key")));
      const status = data?.status === "connected" || data?.status === "expired" ? data.status : "disconnected";
      setAccount({ ...(data || {}), status });
      // AREVEI's own Sarvam workspace (or not yet known to be another one): the server key is used
      if (data?.platform_key || data?.platform_key_possible) setKeySaved(true);
      if (status !== "connected") { setConnections([]); return; }
      const { data: list } = await api.get(`${base}/sarvam/account/connections`);
      const items = Array.isArray(list?.connections) ? list.connections : [];
      setConnections(items);
      setForm((f) => {
        const item = items.find((c) => c.connection_id === f.connection_id) || items.find((c) => c.phone_numbers?.length) || items[0];
        if (!item) return f;
        return { ...f, connection_id: item.connection_id, agent_phone_number: item.phone_numbers?.includes(f.agent_phone_number) ? f.agent_phone_number : item.phone_numbers?.[0] || "" };
      });
    } catch (error) {
      setAccount({ status: "unavailable", error: errorMessage(error, "Could not reach the server. Try again.") });
    }
  };
  useEffect(() => { loadAccount(); }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (listener.current) window.removeEventListener("message", listener.current); }, []);
  useEffect(() => {
    if (!connected) { setVoices([]); return undefined; }
    let active = true;
    api.get(`${base}/sarvam/account/voices`, { params: { language: form.initial_language } })
      .then(({ data }) => { if (active) setVoices(Array.isArray(data?.voices) ? data.voices : []); })
      .catch(() => { if (active) setVoices([]); });
    return () => { active = false; };
  }, [connected, form.initial_language, base]);
  // While the agent is being created, show each step as the server finishes it.
  useEffect(() => {
    if (busy !== "create") return undefined;
    const read = () => api.get(`${base}/sarvam/agents/${creationKey}`).then(({ data }) => { if (data?.creation) setCreation(data.creation); }).catch(() => {});
    // Creation takes about a minute: 2s at first, then 5s, never while the tab is hidden.
    let tries = 0, timer;
    const next = () => { timer = setTimeout(() => { if (!document.hidden) read(); next(); }, tries++ < 10 ? 2000 : 5000); };
    next();
    return () => clearTimeout(timer);
  }, [busy, base, creationKey]);

  const connect = async () => {
    setBusy("connect"); setMessage("");
    try {
      const { data } = await api.post(`${base}/sarvam/account/connect`, {});
      const popup = window.open(data.authorization_url, "Sarvam Connect", "width=560,height=720");
      if (!popup) { setMessage("Allow pop-ups for this site, then connect again."); return; }
      if (data.mode === "paste") { setPasting(true); setMessage(""); return; }
      setPasting(false);
      setMessage("Finish signing in to Sarvam in the window that opened.");
      if (listener.current) window.removeEventListener("message", listener.current);
      const handle = (event) => {
        if (event.data?.type !== "SARVAM_CONNECTED" && event.data?.type !== "SARVAM_CONNECT_FAILED") return;
        window.removeEventListener("message", handle); listener.current = null;
        if (event.data.type === "SARVAM_CONNECTED") { setMessage("Sarvam account connected."); loadAccount(); }
        else setMessage("Sarvam sign-in did not complete. Try connecting again.");
      };
      listener.current = handle;
      window.addEventListener("message", handle);
    } catch (error) {
      setMessage(`Could not start Sarvam sign-in: ${errorMessage(error, "Could not reach the server.")}`);
    } finally { setBusy(""); }
  };

  const finished = async (data) => {
    setCreation(data.creation ? { steps: STEPS.map(([key]) => key), ...data.creation } : null);
    setCreationKey(newKey()); setUnsaved(false); setForm((f) => ({ ...f, api_key: "" }));
    const verified = data.provider?.status === "connected";
    setMessage(`Agent "${data.creation?.agent_name}" is ${data.idempotent ? "already" : "now"} connected. ${verified ? "Connection verified." : `Connection check: ${(data.provider?.status || "unverified").replaceAll("_", " ")}. Check the API key.`}`);
    await onConnected?.();
  };
  const reconnectNeeded = (error) => { const code = detail(error)?.code; if (code === "account_reconnect_required" || code === "account_not_connected") setAccount((a) => ({ ...a, status: "expired" })); return code; };
  const spoken = () => [...new Set([form.initial_language, ...LANGUAGES.filter((name) => languages.includes(name))])];

  const create = async () => {
    setBusy("create"); setMessage("Creating your agent in Sarvam… this can take a minute."); setUnsaved(false); setCreation({ steps: [] });
    try {
      const payload = { creation_key: creationKey, agent_name: form.agent_name.trim() || agentNameFor(profile?.business_name),
        business_name: profile?.business_name || "", offer: profile?.business_details || "", objective: form.objective.trim(), instructions: profile?.behaviour || "",
        connection_id: form.connection_id, agent_phone_number: form.agent_phone_number,
        initial_language: form.initial_language, supported_languages: spoken() };
      if (form.voice_id) payload.voice_id = form.voice_id;
      if (form.intro_message.trim() && form.intro_message.trim() !== DEFAULT_OPENING) payload.intro_message = form.intro_message.trim();
      if (form.api_key.trim()) payload.api_key = form.api_key.trim();
      const { data } = await api.post(`${base}/sarvam/agents`, payload);
      await finished(data);
    } catch (error) {
      if (reconnectNeeded(error) === "created_unsaved") setUnsaved(true);
      await api.get(`${base}/sarvam/agents/${creationKey}`).then(({ data }) => { if (data?.creation) setCreation(data.creation); }).catch(() => {});
      setMessage(`Could not create the agent: ${errorMessage(error, "Could not reach the server.")}`);
    } finally { setBusy(""); }
  };

  const finishConnecting = async () => {
    setBusy("finish"); setMessage("Connecting the created agent…");
    try {
      const body = form.api_key.trim() ? { api_key: form.api_key.trim() } : {};
      const { data } = await api.post(`${base}/sarvam/agents/${creationKey}/connect`, body);
      await finished(data);
    } catch (error) {
      setMessage(`Could not connect the created agent: ${errorMessage(error, "Could not reach the server.")}`);
    } finally { setBusy(""); }
  };

  // Publishes to the agent already in use: a new version in Sarvam, and calls move to it.
  const publish = async () => {
    setBusy("publish"); setMessage("Publishing your changes to Sarvam…");
    try {
      const payload = { offer: profile?.business_details || "", objective: form.objective.trim(), instructions: profile?.behaviour || "", initial_language: form.initial_language, supported_languages: spoken() };
      if (form.voice_id) payload.voice_id = form.voice_id;
      if (form.intro_message.trim() && form.intro_message.trim() !== DEFAULT_OPENING) payload.intro_message = form.intro_message.trim();
      const { data } = await api.post(`${base}/sarvam/republish`, payload);
      setMessage(`Published as version ${data.current}. Calls use it from now on.${data.intro_skipped ? " The opening line was left as it is, because inbound calls set it for each caller." : ""}`);
      await onConnected?.();
    } catch (error) {
      reconnectNeeded(error);
      setMessage(`Could not publish: ${errorMessage(error, "Could not reach the server.")}`);
    } finally { setBusy(""); }
  };

  const lines = connections.flatMap((c) => (c.phone_numbers || []).map((number) => ({ value: `${c.connection_id}|${number}`, label: `${c.name} · ${number}` })));
  const needsKey = !keySaved || unsaved;
  const failed = creation && !busy && creation.status === "failed";
  const accountText = account.status === "loading" ? "Checking…" : connected ? `Connected${account.connected_by ? ` as ${account.connected_by}` : ""}${until(account.expires_at) ? ` · signed in until ${until(account.expires_at)}` : ""}`
    : account.status === "expired" ? (configured ? "Signed out · your agent keeps working" : "Signed out") : account.status === "unavailable" ? "Status unavailable" : "Not connected";
  const accountBox = <>
    <div className="va-box" aria-label="Sarvam account"><div className="va-line">
      <span className="va-dot" data-state={account.status} aria-hidden="true" />
      <div><p>Sarvam account</p><p>{accountText}</p></div>
      <button type="button" className="va-btn" data-kind={connected ? undefined : "primary"} disabled={Boolean(busy) || account.status === "loading"} onClick={account.status === "unavailable" ? loadAccount : connect}>
        {account.status === "unavailable" ? "Retry" : connected ? "Reconnect" : account.status === "expired" ? "Reconnect Sarvam" : "Connect Sarvam account"}</button>
    </div>
    {account.status === "expired" && <p className="va-note" data-tone="warn"><b>Sign-in expired.</b> {configured ? "Calls keep running with your agent. " : ""}Reconnect Sarvam to create an agent, publish changes or change inbound calls.</p>}
    {connected && <p className="va-small">Sarvam ends every sign-in after 24 hours. That is normal and nothing breaks: your agent keeps making and answering calls. Sign in again only when you want to create an agent, publish changes or change inbound calls.</p>}</div>
    {pasting && <SarvamPasteSignIn workspaceId={workspaceId} onCancel={() => setPasting(false)}
      onConnected={async () => { setPasting(false); setMessage("Sarvam account connected."); await loadAccount(); }} />}
  </>;
  return (
    <div className="sm va" aria-label="Your own agent">
      {accountTarget ? createPortal(<div className="sm va">{accountBox}</div>, accountTarget) : accountBox}

      {connected && <>
        <label className="va-label">Call objective<textarea className="va-input" rows={2} maxLength={4000} value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value })} placeholder="What a good call achieves, e.g. find out budget, timeline and decision-maker, then offer a 20-minute meeting." /></label>
        <div className="va-g2">
          <label className="va-label">Phone line<select className="va-input" value={form.connection_id && form.agent_phone_number ? `${form.connection_id}|${form.agent_phone_number}` : ""}
            onChange={(e) => { const [connection_id, agent_phone_number] = e.target.value.split("|"); setForm({ ...form, connection_id, agent_phone_number: agent_phone_number || "" }); }}>
            {!lines.length && <option value="">No phone number in your Sarvam account yet</option>}
            {lines.map((line) => <option key={line.value} value={line.value}>{line.label}</option>)}</select><span>From your Sarvam phone connections</span></label>
          <label className="va-label">Starting language<select className="va-input" value={form.initial_language} onChange={(e) => setForm({ ...form, initial_language: e.target.value, voice_id: "" })}>{LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}</select></label>
        </div>
        <fieldset className="va-langs"><legend>Languages it can switch to ({LANGUAGES.length} available)</legend><div>{LANGUAGES.map((name) => { const on = name === form.initial_language || languages.includes(name);
          return <label key={name} data-on={on || undefined}><input type="checkbox" checked={on} disabled={name === form.initial_language} onChange={() => setLanguages(languages.includes(name) ? languages.filter((item) => item !== name) : [...languages, name])} />{name}</label>; })}</div></fieldset>
        <label className="va-label">Voice<select className="va-input" value={form.voice_id} onChange={(e) => setForm({ ...form, voice_id: e.target.value })}>
          <option value="">{configured ? "Keep the current voice" : "Default voice"}</option>
          {voices.map((v) => <option key={v.voice_id} value={v.voice_id}>{[v.name, v.gender, v.description, (v.languages || []).join(", ")].filter(Boolean).join(" · ")}</option>)}</select><span>List comes from Sarvam, filtered by the starting language</span></label>
        <label className="va-label">Opening line<input className="va-input" maxLength={300} value={form.intro_message} onChange={(e) => setForm({ ...form, intro_message: e.target.value })} /><span>{"{{lead_name}}"} is filled in for each lead</span></label>
        <label className="va-label">Agent name in Sarvam<input className="va-input" maxLength={50} value={form.agent_name} placeholder={agentNameFor(profile?.business_name)} onChange={(e) => setForm({ ...form, agent_name: e.target.value })} /><span>Up to 50 letters. Shown in your Sarvam account, not said on calls.</span></label>
        {needsKey && <label className="va-label">Sarvam Voice Agents API key<input type="password" autoComplete="new-password" className="va-input" value={form.api_key} placeholder="Used to place calls" onChange={(e) => setForm({ ...form, api_key: e.target.value })} /><span>Needed once: calls are placed with it.</span></label>}
        <div className="va-actions">
          <button type="button" className="va-btn" data-size="lg" data-kind={configured ? undefined : "primary"} disabled={Boolean(busy) || !form.connection_id || !form.agent_phone_number || (!keySaved && !form.api_key.trim())} onClick={create}>
            {busy === "create" ? "Working…" : configured ? "Create a new agent" : "Create agent"}</button>
          {configured && <button type="button" className="va-btn" data-size="lg" data-kind="primary" disabled={Boolean(busy)} onClick={publish}>{busy === "publish" ? "Publishing…" : "Save changes and publish"}</button>}
        </div>
        {configured && <p className="va-small"><b>Publishing changes:</b> languages, voice and opening line are updated on your agent. What you offer, the call objective and your instructions are kept in one “owner update” block in its prompt, which is replaced each time you publish. A new version is created and calls move to it.</p>}
      </>}
      {creation && <div className="va-box"><p className="va-title">Creating the agent</p><CreationSteps creation={creation} working={busy === "create"} />
        {unsaved && <p className="va-note"><b>It stopped halfway:</b> the agent exists in Sarvam but was not saved here. Finish connecting it; there is no need to start over.</p>}
        {failed && <p className="va-note" data-tone="bad">{creation.error || "The agent could not be created."}</p>}
        <div className="va-actions">{unsaved && <button type="button" className="va-btn" data-kind="primary" disabled={Boolean(busy)} onClick={finishConnecting}>Finish connecting</button>}
          {failed && connected && <button type="button" className="va-btn" disabled={Boolean(busy)} onClick={create}>Try again</button>}</div></div>}
      {message && <p role="status" className="va-status">{message}</p>}
      <details className="va-fold" onToggle={(e) => { const open = e.currentTarget.open; setManual(open); if (!open) onConnected?.(); }}>
        <summary>Advanced: set up an existing agent manually</summary>
        {manual && <div><Suspense fallback={<p className="va-muted">Loading…</p>}><VoiceProviders workspaceId={workspaceId} /></Suspense></div>}
      </details>
    </div>
  );
}
