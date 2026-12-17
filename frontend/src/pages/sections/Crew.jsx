import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { API, formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { streamAgentChat, foldAnswer } from "../../lib/managerAgent";
import { pickDriveFile } from "../../lib/googlePicker";
import Modal from "../../components/Modal";
import { ProposalCard } from "../../components/ManagerProposal";
import CrewCharacter, { CHARACTERS, FACE_KEYS, tintFor } from "../../components/CrewCharacters";
import "../../styles/salesmars.css";
import "./Crew.css";

const fail = (e) => toast.error(formatError(e.response?.data?.detail || e.message));
const FILE_TYPES = ".pdf,.docx,.txt,.md,.csv";
// Three ways to start, per kind of agent; the owner can type anything.
const STARTERS = {
  strategist: ["What should we focus on this week?", "Teach me how you plan our sales", "Upload your sales targets"],
  calling: ["How do you run a first call?", "Teach me what to ask on calls", "Upload your call script"],
  follow_up: ["Teach me how you follow up", "Upload your follow-up scripts", "Which follow-ups are overdue?"],
  proposal: ["Teach me how you write proposals", "Upload your price list", "Which leads are ready for a proposal?"],
  customer_care: ["Teach me how you look after customers", "Upload your service terms", "Which customers still have dues?"],
  automation: ["What automations do I have?", "Build an automation for new leads", "Teach me when automations should stop"],
  website_chat: ["Teach me how to answer visitors", "Upload your FAQ", "What do you tell visitors about prices?"],
  custom: ["What do you do?", "Teach me how you work", "Upload a document for you"],
};
const SETUP_STARTERS = ["Help me follow up with leads who went quiet", "Answer questions about our products", "Check which customers are due for a renewal"];

/** The agent's character face; owner-made agents get the plain face in their own colour. */
function Face({ agent, size = 28 }) {
  const who = agent?.character || "custom";
  return <span className="cr-face" style={{ width: size, height: size }} aria-hidden="true"><CrewCharacter who={who} size={size} tint={who === "custom" ? tintFor(agent?.id) : undefined} /></span>;
}

/** Placeholder rows with the same size as the loaded ones, so nothing jumps when data arrives. */
const Skeleton = ({ rows = 3, kind = "line" }) => <div className="cr-skel" data-kind={kind} aria-hidden="true">{Array.from({ length: rows }, (_, index) => <i key={index} />)}</div>;

/** Plain text with paragraphs, "- " lists and **bold**; nothing else is interpreted. */
function Text({ value }) {
  const bold = (line) => line.split(/(\*\*[^*]+\*\*)/g).map((part, index) => (part.startsWith("**") && part.endsWith("**") ? <b key={index}>{part.slice(2, -2)}</b> : part));
  return String(value || "").split(/\n{2,}/).map((block, index) => {
    const lines = block.split("\n");
    if (lines.every((line) => /^\s*[-*•]\s+/.test(line))) return <ul key={index}>{lines.map((line, row) => <li key={row}>{bold(line.replace(/^\s*[-*•]\s+/, ""))}</li>)}</ul>;
    return <p key={index}>{lines.map((line, row) => <span key={row}>{row > 0 && <br />}{bold(line)}</span>)}</p>;
  });
}

function Message({ entry, onReply, busy }) {
  if (entry.role === "user") return <li className="cr-msg" data-role="user"><p>{entry.content}</p></li>;
  return <li className="cr-msg" data-role="agent" data-failed={entry.failed || undefined}>
    {entry.content ? <div className={`cr-text ${entry.working ? "is-streaming" : ""}`}><Text value={entry.content} /></div> : entry.working ? <p className="cr-working" role="status">{entry.status || "Thinking…"}</p> : null}
    {entry.proposal && !entry.working && <ProposalCard groups={entry.proposal} onReply={onReply} busy={busy} />}
    {entry.learned?.map((text) => <p key={text} className="cr-remembered">Remembered: {text}</p>)}
  </li>;
}

/* ------------------------------------------------------------------ the "+" menu dialogs */
function LinkDialog({ busy, onSave, onClose }) {
  const [url, setUrl] = useState("");
  return <Modal as="form" title="Add a website link" subtitle="The agent reads the page and keeps what it says." onClose={onClose} locked={busy}
    onSubmit={(event) => { event.preventDefault(); onSave(url); }}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="cw-btn" data-kind="primary" disabled={busy || url.trim().length < 4}>{busy ? "Reading…" : "Add"}</button></>}>
    <label className="sm-field">Page address<input className="cw-input" autoFocus value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://yourcompany.com/pricing" maxLength={2000} /></label>
  </Modal>;
}

function NoteDialog({ busy, onSave, onClose }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  return <Modal as="form" size="lg" title="Add a note" subtitle="Anything the agent should know: a script, a policy, prices, answers to common questions." onClose={onClose} locked={busy}
    onSubmit={(event) => { event.preventDefault(); onSave({ title, text }); }}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="cw-btn" data-kind="primary" disabled={busy || text.trim().length < 3}>{busy ? "Saving…" : "Add"}</button></>}>
    <label className="sm-field">Title (optional)<input className="cw-input" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} /></label>
    <label className="sm-field">Note<textarea className="cw-input" autoFocus rows={10} value={text} onChange={(event) => setText(event.target.value)} maxLength={60000} /></label>
  </Modal>;
}

function AppDialog({ busy, onSave, onClose }) {
  const [draft, setDraft] = useState({ name: "", url: "", header_name: "", key: "" });
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  return <Modal as="form" title="Connect an app" subtitle="Any app with an MCP server address (for example a CRM, a store or your own system). Every agent can then use it; changes still wait for your confirmation." onClose={onClose} locked={busy}
    onSubmit={(event) => { event.preventDefault(); onSave(draft); }}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="cw-btn" data-kind="primary" disabled={busy || !draft.name.trim() || !draft.url.trim()}>{busy ? "Connecting…" : "Connect"}</button></>}>
    <label className="sm-field">Name<input className="cw-input" autoFocus value={draft.name} onChange={set("name")} placeholder="Our shop" maxLength={60} /></label>
    <label className="sm-field">Server address<input className="cw-input" value={draft.url} onChange={set("url")} placeholder="https://mcp.example.com/mcp" maxLength={500} /></label>
    <div className="cr-two"><label className="sm-field">Key header (optional)<input className="cw-input" value={draft.header_name} onChange={set("header_name")} placeholder="Authorization" maxLength={60} /></label>
      <label className="sm-field">Key (optional)<input className="cw-input" type="password" autoComplete="off" value={draft.key} onChange={set("key")} maxLength={4000} /></label></div>
  </Modal>;
}

/* ------------------------------------------------------------------ the chat */
function AgentChat({ ws, agent, google, onGoogle, onChanged }) {
  const [log, setLog] = useState(null);
  const [live, setLive] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState([]);
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState("");
  const [error, setError] = useState("");
  const end = useRef(null);
  const fileInput = useRef(null);
  const url = `/workspaces/${ws.id}/ai-agents/${agent.id}`;
  const load = useCallback(() => api.get(`${url}/chat`).then(({ data }) => { setLog(data.log || []); setError(""); }).catch((e) => { setLog([]); setError(formatError(e.response?.data?.detail || e.message)); }), [url]);
  useEffect(() => { setLog(null); setLive(null); setText(""); setAdding([]); load(); }, [load]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [log, live]);

  const send = async (message) => {
    const words = message.trim();
    if (!words || busy) return;
    setBusy(true); setError(""); setText("");
    setLog((current) => [...(current || []), { role: "user", content: words }]);
    setLive({ role: "assistant", working: true, learned: [] });
    try {
      await streamAgentChat(ws.id, agent.id, words, (event) => setLive((turn) => {
        if (!turn) return turn;
        if (event.type === "handover") return { ...turn, status: `Asking ${event.agent}…` };
        if (event.type === "tool_started") return { ...turn, status: event.delegated_to ? `${event.delegated_to} is working on it…` : event.tool === "read_knowledge" ? "Reading what you gave me…" : "Working on it…" };
        if (event.type === "learned") return { ...turn, learned: [...turn.learned, event.text] };
        if (event.type === "proposal") return { ...turn, proposal: event.groups };
        // The reply streams in piece by piece; a preamble before an action is withdrawn (answer_reset).
        if (event.type === "answer_delta" || event.type === "answer_reset" || event.type === "answer") return { ...turn, content: foldAnswer(turn.content, event) };
        return turn;
      }));
    } catch (e) { setError(e.message); }
    finally { await load(); setLive(null); setBusy(false); onChanged(); }
  };

  // Everything added with + becomes this agent's knowledge; then the agent is told, so it reads it and says what it learned.
  const add = async (label, request) => {
    setMenu(false);
    setAdding((current) => [...current, label]);
    try { const { data } = await request(); return data.saved?.name || label; }
    catch (e) { fail(e); return null; }
    finally { setAdding((current) => current.filter((item) => item !== label)); }
  };
  const announce = (names) => { const added = names.filter(Boolean); if (added.length) { onChanged(); send(`Added ${added.join(", ")}`); } };
  const uploadFiles = async (files) => {
    const names = [];
    for (const file of files) {
      const form = new FormData();
      form.append("file", file);
      names.push(await add(file.name, () => api.post(`${url}/knowledge/upload`, form)));
    }
    announce(names);
  };
  const fromDrive = async () => {
    setMenu(false);
    if (!google.picker_ready) { onGoogle(); return; }
    try {
      const { data } = await api.get(`/google/workspaces/${ws.id}/picker`);
      const doc = await pickDriveFile({ accessToken: data.access_token, apiKey: data.api_key, appId: data.app_id });
      if (doc) announce([await add(doc.name, () => api.post(`${url}/knowledge/drive`, { file_id: doc.id }))]);
    } catch (e) { fail(e); }
  };
  const fresh = async () => {
    if (!window.confirm(`Start a new conversation with ${agent.name}? What it learned and its files stay.`)) return;
    try { await api.delete(`${url}/chat`); setLog([]); } catch (e) { fail(e); }
  };

  const entries = [...(log || []), ...(live ? [live] : [])];
  const lastProposal = entries.map((entry, index) => (entry.proposal ? index : -1)).filter((index) => index >= 0).pop();
  const starters = agent.setup_needed ? SETUP_STARTERS : STARTERS[agent.kind] || STARTERS.custom;
  const start = (starter) => (/^upload/i.test(starter) ? fileInput.current?.click() : send(starter));
  const working = busy || adding.length > 0;

  return <div className="cr-chat">
    {log === null ? <div className="cr-log" aria-label="Loading the conversation"><Skeleton rows={3} kind="chat" /></div> : !entries.length
      ? <div className="cr-empty"><Face agent={agent} size={88} /><p>{agent.setup_needed ? "Tell me what you want me to do. I’ll ask a few questions and set myself up." : `Talk to me like a colleague. Teach me how you want things done, add files with +, or give me work.`}</p>
        <div className="cr-starters">{starters.map((starter) => <button key={starter} type="button" onClick={() => start(starter)} disabled={working}>{starter}</button>)}</div></div>
      : <ol className="cr-log" aria-live="polite" aria-label={`Conversation with ${agent.name}`}>
        {entries.map((entry, index) => <Message key={index} entry={entry} busy={busy} onReply={index === lastProposal && index === entries.length - 1 && !busy ? send : undefined} />)}
        <li ref={end} aria-hidden="true" className="cr-end" />
      </ol>}
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <form className="cr-compose" onSubmit={(event) => { event.preventDefault(); send(text); }}>
      {adding.length > 0 && <div className="cr-chips" role="status">{adding.map((name) => <span key={name} className="cr-chip">Adding {name}…</span>)}</div>}
      <div className="cr-box">
        <div className="cr-plus">
          <button type="button" className="cr-round" aria-label="Add files, links or apps" aria-expanded={menu} onClick={() => setMenu((open) => !open)} disabled={working}>+</button>
          {menu && <ul className="cr-menu" role="menu">
            <li><button type="button" role="menuitem" onClick={() => { setMenu(false); fileInput.current?.click(); }}>Upload files</button></li>
            <li><button type="button" role="menuitem" onClick={() => { setMenu(false); setDialog("link"); }}>Add a website link</button></li>
            <li><button type="button" role="menuitem" onClick={() => { setMenu(false); setDialog("note"); }}>Add a note</button></li>
            <li><button type="button" role="menuitem" onClick={fromDrive}>{google.picker_ready ? "From Google Drive" : "Connect Google Drive"}</button></li>
            <li><button type="button" role="menuitem" onClick={() => { setMenu(false); setDialog("app"); }}>Connect an app</button></li>
          </ul>}
        </div>
        <textarea rows={1} maxLength={8000} value={text} placeholder={agent.setup_needed ? "What should this agent do?" : `Message ${agent.name}`} aria-label={`Message ${agent.name}`}
          onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(text); } }} disabled={busy} />
        <button type="submit" className="cr-round" data-kind="send" aria-label="Send" disabled={busy || !text.trim()}>↑</button>
      </div>
      <input ref={fileInput} type="file" accept={FILE_TYPES} multiple hidden data-testid="crew-file" onChange={(event) => { const files = [...(event.target.files || [])]; event.target.value = ""; if (files.length) uploadFiles(files); }} />
      {(log || []).length > 0 && <button type="button" className="cr-new" onClick={fresh} disabled={busy}>New conversation</button>}
    </form>
    {dialog === "link" && <LinkDialog busy={adding.length > 0} onClose={() => setDialog("")}
      onSave={async (address) => { setDialog(""); announce([await add(address, () => api.post(`${url}/knowledge/link`, { url: address }))]); }} />}
    {dialog === "note" && <NoteDialog busy={adding.length > 0} onClose={() => setDialog("")}
      onSave={async (note) => { setDialog(""); announce([await add(note.title || "note", () => api.post(`${url}/knowledge/note`, note))]); }} />}
    {dialog === "app" && <AppDialog busy={adding.includes("app")} onClose={() => setDialog("")}
      onSave={async (draft) => {
        setAdding((current) => [...current, "app"]);
        try { await api.post(`/workspaces/${ws.id}/connectors/mcp`, draft); setDialog(""); toast.success(`${draft.name} connected. Every agent can use it now.`); onChanged(); }
        catch (e) { fail(e); } finally { setAdding((current) => current.filter((item) => item !== "app")); }
      }} />}
  </div>;
}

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
export default function Crew() {
  const { ws } = useOutletContext();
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

  if (!team) return <div className="sm cw cr-page" aria-busy="true">{error ? <p role="alert" className="sm-alert">{error}</p>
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

  return <div className="sm cw cr-page">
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
