import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import api, { API, formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import Modal from "../../components/Modal";
import CrewCharacter, { CHARACTERS, FACE_KEYS, tintFor } from "../../components/CrewCharacters";
import { AgentChat, Face, Skeleton, fail } from "./CrewChat";
import CrewFlow from "./CrewFlow";
import "../../styles/salesmars.css";
import "./Crew.css";

/* ------------------------------------------------------------------ ⋯ menu dialogs */
function InstructionsDialog({ agent, busy, onSave, onClose }) {
  const [draft, setDraft] = useState({ name: agent.name, character: agent.character || "custom", description: agent.description, instructions: agent.instructions });
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  return <Modal as="form" size="lg" title="Instructions" subtitle={`What ${agent.name} always follows. You can also change it just by telling the agent in its chat.`} onClose={onClose} locked={busy}
    onSubmit={(event) => { event.preventDefault(); onSave(draft); }}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="cw-btn" data-kind="primary" disabled={busy || !draft.name.trim()}>{busy ? "Saving…" : "Save"}</button></>}>
    <label className="sm-field">Name<input className="cw-input" value={draft.name} onChange={set("name")} maxLength={60} /></label>
    <div className="sm-field" role="radiogroup" aria-label="Face">Face
      <div className="cr-faces">{FACE_KEYS.map((key) => <button key={key} type="button" role="radio" aria-checked={draft.character === key} aria-label={key === "custom" ? "Plain face" : CHARACTERS[key].name}
        title={key === "custom" ? "Plain face" : CHARACTERS[key].name} onClick={() => setDraft((current) => ({ ...current, character: key }))}>
        <CrewCharacter who={key} size={40} tint={key === "custom" ? tintFor(agent.id) : undefined} /></button>)}</div></div>
    <label className="sm-field">What it’s for<input className="cw-input" value={draft.description} onChange={set("description")} maxLength={400} /></label>
    <label className="sm-field">Master instructions<textarea className="cw-input" rows={12} value={draft.instructions} onChange={set("instructions")} maxLength={6000} placeholder="You …" /></label>
  </Modal>;
}

function KnowsDialog({ ws, agent, onChanged, onClose }) {
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState("");
  const url = `/workspaces/${ws.id}/ai-agents/${agent.id}`;
  useEffect(() => { api.get(`${url}/knowledge`).then(({ data }) => setItems(data.items)).catch((e) => { setItems([]); fail(e); }); }, [url]);
  const remove = async (key, request, after) => {
    setBusy(key);
    try { const { data } = await request(); after(data); onChanged(); } catch (e) { fail(e); } finally { setBusy(""); }
  };
  const memory = [...(agent.memory || [])].reverse();
  const empty = items !== null && !items.length && !memory.length;
  return <Modal size="lg" title={`What ${agent.name} knows`} subtitle="Files, links and notes you gave it, and what it learned from your chats. Remove anything it should forget." onClose={onClose}
    footer={<button type="button" className="cw-btn" onClick={onClose}>Close</button>}>
    {items === null ? <Skeleton rows={3} kind="row" /> : empty ? <p className="cr-empty-note">Nothing yet. Teach it in the chat or add files with +.</p>
      : <ul className="cr-knows">
        {items.map((item) => <li key={item.id}><div><p>{item.name}</p><span>{item.kind === "link" ? "Link" : item.kind === "drive" ? "Google Drive" : item.kind === "note" ? "Note" : "File"}{item.summary ? ` · ${item.summary}` : ""}</span></div>
          <button type="button" className="cw-text" disabled={busy === item.id} aria-label={`Remove ${item.name}`} onClick={() => remove(item.id, () => api.delete(`${url}/knowledge/${item.id}`), (data) => setItems(data.items))}>Remove</button></li>)}
        {memory.map((item) => <li key={item.id}><div><p>{item.text}</p><span>{item.source === "owner" ? "You added this" : "Learned in chat"}</span></div>
          <button type="button" className="cw-text" disabled={busy === item.id} aria-label={`Forget: ${item.text}`} onClick={() => remove(item.id, () => api.delete(`${url}/memory/${item.id}`), () => {})}>Forget</button></li>)}
      </ul>}
  </Modal>;
}

/* ------------------------------------------------------------------ page */
function CrewChatPage({ ws }) {
  const base = `/app/w/${ws.id}`;
  const [team, setTeam] = useState(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [creating, setCreating] = useState(false);
  const [more, setMore] = useState(false);
  const [dialog, setDialog] = useState("");
  const [saving, setSaving] = useState(false);
  const [google, setGoogle] = useState({});

  const loadTeam = useCallback(() => cachedGet(`/workspaces/${ws.id}/ai-agents`, undefined, (data) => { setTeam(data); setError(""); }).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [ws.id]);
  const refresh = useCallback(() => api.get(`/workspaces/${ws.id}/ai-agents`).then(({ data }) => setTeam(data)).catch(() => {}), [ws.id]);
  const loadGoogle = useCallback(() => api.get(`/google/workspaces/${ws.id}`).then(({ data }) => setGoogle(data || {})).catch(() => setGoogle({})), [ws.id]);
  useEffect(() => { loadTeam(); loadGoogle(); }, [loadTeam, loadGoogle]);

  const connectGoogle = () => {
    const width = 550, height = 650;
    window.open(`${API}/google/connect?workspace_id=${ws.id}`, "Google Connect", `width=${width},height=${height},left=${window.screen.width / 2 - width / 2},top=${window.screen.height / 2 - height / 2}`);
    const listener = (event) => { if (event.data?.type === "GOOGLE_CONNECTED") { toast.success("Google Drive connected"); loadGoogle(); window.removeEventListener("message", listener); } };
    window.addEventListener("message", listener);
  };
  const newAgent = async () => {
    setCreating(true);
    try { const { data } = await api.post(`/workspaces/${ws.id}/ai-agents/new`); setTeam(data); if (data.created_id) setSelected(data.created_id); }
    catch (e) { fail(e); } finally { setCreating(false); }
  };

  if (!team) return <div className="cr-chatpage" aria-busy="true">{error ? <p role="alert" className="sm-alert">{error}</p>
    : <div className="cr-shell"><div className="cr-side"><Skeleton rows={1} kind="button" /><Skeleton rows={7} kind="agent" /></div>
      <div className="cr-main"><div className="cr-head"><Skeleton rows={1} kind="head" /></div><div className="cr-chat"><div className="cr-log"><Skeleton rows={3} kind="chat" /></div></div></div></div>}</div>;
  const agent = team.agents.find((item) => item.id === selected) || team.agents[0];
  const patch = async (changes, message) => {
    setSaving(true);
    try { const { data } = await api.patch(`/workspaces/${ws.id}/ai-agents/${agent.id}`, changes); setTeam(data); if (message) toast.success(message); setDialog(""); }
    catch (e) { fail(e); } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${agent.name}? Its chat, files and memory are deleted too.`)) return;
    try { const { data } = await api.delete(`/workspaces/${ws.id}/ai-agents/${agent.id}`); setTeam(data); setSelected(""); toast.success("Agent deleted"); } catch (e) { fail(e); }
  };
  const pick = (id) => { setSelected(id); setMore(false); };

  return <div className="cr-chatpage">
    <div className="cr-shell">
      <nav className="cr-side" aria-label="Your agents">
        <button type="button" className="cr-newagent" onClick={newAgent} disabled={creating}>{creating ? "Creating…" : "+ New agent"}</button>
        <ul>{team.agents.map((item) => <li key={item.id}><button type="button" aria-current={item.id === agent?.id ? "true" : undefined} data-testid={`agent-${item.role}`} data-off={!item.enabled || undefined} onClick={() => pick(item.id)}>
          <Face agent={item} size={28} />
          <span className="cr-who"><span className="cr-name">{item.name}</span><span className="cr-line">{item.setup_needed ? "Not set up yet" : item.builtin ? item.title : item.description || item.title}</span></span></button></li>)}</ul>
        <p className="cr-links"><Link to={`${base}/agents/autonomy`}>Autonomy</Link> · <Link to={`${base}/agents/voice`}>Voice agent</Link> · <Link to={`${base}/agents/automations`}>Automations</Link></p>
      </nav>
      <label className="cr-pick">Agent
        <select className="cw-input" value={agent?.id || ""} onChange={(event) => pick(event.target.value)}>{team.agents.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      </label>

      {agent && <section className="cr-main" aria-label={agent.name}>
        <header className="cr-head">
          <Face agent={agent} size={40} />
          <div><h1>{agent.name}{!agent.enabled && <span className="cr-off"> · switched off</span>}</h1><p>{agent.setup_needed ? "New agent: tell it what to do below." : agent.builtin ? agent.title : agent.description || agent.title}</p></div>
          <div className="cr-more">
            <button type="button" className="cr-round" aria-label={`${agent.name} options`} aria-expanded={more} onClick={() => setMore((open) => !open)}>⋯</button>
            {more && <ul className="cr-menu" data-side="right" role="menu">
              <li><button type="button" role="menuitem" onClick={() => { setMore(false); setDialog("instructions"); }}>Instructions</button></li>
              <li><button type="button" role="menuitem" onClick={() => { setMore(false); setDialog("knows"); }}>What it knows</button></li>
              {agent.kind === "website_chat" && <li><Link role="menuitem" to={`${base}/settings?source=chat`}>Install on website</Link></li>}
              <li><button type="button" role="menuitem" onClick={() => { setMore(false); patch({ enabled: !agent.enabled }, `${agent.name} switched ${agent.enabled ? "off" : "on"}`); }}>{agent.enabled ? "Switch off" : "Switch on"}</button></li>
              {!agent.builtin && <li><button type="button" role="menuitem" data-tone="danger" onClick={() => { setMore(false); remove(); }}>Delete agent</button></li>}
            </ul>}
          </div>
        </header>
        <AgentChat key={agent.id} ws={ws} agent={agent} google={google} onGoogle={connectGoogle} onChanged={refresh} />
      </section>}
    </div>
    {dialog === "instructions" && agent && <InstructionsDialog agent={agent} busy={saving} onClose={() => setDialog("")} onSave={(draft) => patch(draft, "Instructions saved")} />}
    {dialog === "knows" && agent && <KnowsDialog ws={ws} agent={agent} onChanged={refresh} onClose={() => setDialog("")} />}
  </div>;
}

const VIEWS = [["flow", "How it runs"], ["chat", "Chat with agents"]];
// Where each lead source is set up (Settings → Lead sources).
const SOURCE_SETUP = { meta: "sheet", sheet: "sheet", website_chat: "chat", booking: "booking", landing_form: "forms", inbound: "forms" };

/** AI crew: the live flow of what really runs (default), the agents' chat, and the connectors. */
export default function Crew() {
  const { ws } = useOutletContext();
  const base = `/app/w/${ws.id}`;
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some(([key]) => key === params.get("view")) ? params.get("view") : "flow";
  const navigate = useNavigate();
  const go = (next) => setParams(next === "flow" ? {} : { view: next }, { replace: true });
  return <div className="sm cw cr-page cf-wrap">
    <header className="cf-top">
      <div><h1>AI crew</h1><p>{view === "flow" ? "What happens to every lead, who does it and when. Click a box to change it." : "Teach your agents by talking to them."}</p></div>
      <nav className="cf-views" aria-label="AI crew views">{VIEWS.map(([key, label]) => <button key={key} type="button" aria-current={view === key ? "page" : undefined} onClick={() => go(key)}>{label}</button>)}</nav>
    </header>
    {view === "flow" ? <CrewFlow ws={ws} base={base} onConnect={(key) => navigate(`${base}/settings?source=${SOURCE_SETUP[key] || "sheet"}`)} /> : <CrewChatPage ws={ws} />}
  </div>;
}
