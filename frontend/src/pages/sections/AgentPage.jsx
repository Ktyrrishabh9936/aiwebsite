import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import api, { API, formatError } from "../../lib/api";
import Modal from "../../components/Modal";
import { Bone } from "../../components/Skeleton";
import { AgentChat, Face, InstructionsDialog, KnowsDialog, fail } from "./CrewChat";
import { Feed, FeedChangeModal, clock } from "./CrewFlow";
import "../../styles/salesmars.css";
import "./Crew.css";
import "./CrewFlow.css";
import "./AgentPage.css";

const SOURCE = { brain: ["From your Business brain", "brain"], "pre-built": ["Ready-made for this job", "built"], you: ["You wrote this", "you"],
  setting: ["Your settings", "brain"], missing: ["Missing", "missing"] };

function SectionEdit({ section, busy, onSave, onClose }) {
  const [text, setText] = useState(section.source === "you" ? section.lines.join("\n") : section.lines.join("\n"));
  return <Modal size="lg" title={section.title} subtitle="One point per line. This replaces the ready-made text for this agent; you can put the ready-made text back at any time." onClose={onClose} locked={busy}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="button" className="cw-btn" data-kind="primary" onClick={() => onSave(text)} disabled={busy || !text.trim()}>{busy ? "Saving…" : "Save"}</button></>}>
    <textarea id="playbook-section" className="cw-input" rows={10} value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} aria-label={section.title} />
  </Modal>;
}

function QuestionsEdit({ questions, busy, onSave, onClose }) {
  const [rows, setRows] = useState(questions.length ? questions : [""]);
  const set = (index) => (event) => setRows((current) => current.map((row, at) => (at === index ? event.target.value : row)));
  return <Modal size="lg" title="Questions it asks on a call" subtitle="Asked one at a time on a first call; any the form already answered are skipped." onClose={onClose} locked={busy}
    footer={<><button type="button" className="cw-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="button" className="cw-btn" data-kind="primary" onClick={() => onSave(rows.filter((row) => row.trim()))} disabled={busy}>{busy ? "Saving…" : "Save"}</button></>}>
    <div className="ap-questions">
      {rows.map((row, index) => <div key={index} className="ap-q"><span>{index + 1}</span><input id={`question-${index}`} className="cw-input" value={row} onChange={set(index)} maxLength={200} aria-label={`Question ${index + 1}`} placeholder="What is your budget?" />
        <button type="button" className="cw-text" aria-label={`Remove question ${index + 1}`} onClick={() => setRows((current) => current.filter((_, at) => at !== index))}>Remove</button></div>)}
      {rows.length < 12 && <button type="button" className="cw-add" onClick={() => setRows((current) => [...current, ""])}>+ Add a question</button>}
    </div>
  </Modal>;
}

function Playbook({ page, base, onEdit, onQuestions, onReset, onKnows, onInstructions }) {
  const { playbook, agent } = page;
  const fix = (item) => item.fix === "brain" ? <Link className="cw-btn" to={`${base}/brain`}>Add in Business brain</Link>
    : item.fix === "questions" ? <button type="button" className="cw-btn" onClick={onQuestions}>Add questions</button>
    : <button type="button" className="cw-btn" onClick={onInstructions}>Describe the job</button>;
  return <div className="ap-play">
    <section className="ap-ready" aria-label="How ready this agent is">
      <div><h2>{playbook.ready}% ready</h2><p>{agent.name} starts from a ready-made playbook for its job and your business details. {playbook.missing.length ? "Add what is missing to make it sharper:" : "It has everything it needs. Teach it more in the chat."}</p>
        <div className="ap-meter" role="progressbar" aria-valuenow={playbook.ready} aria-valuemin={0} aria-valuemax={100}><s style={{ width: `${playbook.ready}%` }} /></div></div>
      {playbook.missing.length > 0 && <ul className="ap-missing">{playbook.missing.map((item) => <li key={item.key}><span>{item.label}</span>{fix(item)}</li>)}</ul>}
      <p className="ap-taught">{playbook.taught ? `${playbook.taught} thing${playbook.taught === 1 ? "" : "s"} you taught in the chat` : "Nothing taught in the chat yet"} · <button type="button" className="cw-add" onClick={onKnows}>See what it knows</button></p>
    </section>
    <div className="ap-sections">
      {playbook.sections.map((section) => {
        const [label, tone] = SOURCE[section.source] || SOURCE["pre-built"];
        return <article key={section.key} className="ap-section" data-source={tone} data-testid={`section-${section.key}`}>
          <header><h3>{section.title}</h3><span className="ap-chip" data-tone={tone}>{label}</span></header>
          {section.lines.length ? <ul>{section.lines.map((line, index) => <li key={index}>{line}</li>)}</ul> : <p className="cf-note">Not added yet.</p>}
          <footer>
            {section.editable && <button type="button" className="cw-text" onClick={() => onEdit(section)}>Edit</button>}
            {section.source === "you" && <button type="button" className="cw-text" onClick={() => onReset(section)}>Use the ready-made text</button>}
            {(section.key === "business" || section.key === "customers") && <Link className="cw-text" to={`${base}/brain`}>Change in Business brain</Link>}
            {section.key === "questions" && <button type="button" className="cw-text" onClick={onQuestions}>Edit questions</button>}
          </footer>
        </article>;
      })}
    </div>
  </div>;
}

function Work({ page, base, onChange }) {
  return <div className="ap-work">
    <section aria-label="Its jobs">
      <h2>Its jobs in your flows</h2>
      {page.jobs.length ? <ul className="ap-jobs">{page.jobs.map((job) => <li key={job.key}>
        <div><b>{job.title}</b><small>{job.detail}{job.enabled === false ? " · switched off" : ""}</small></div>
        <span className="ap-job-n">{job.waiting ? `${job.waiting} waiting${job.next_at ? ` · next ${clock(job.next_at)}` : ""}` : "Nothing waiting"}</span>
        {job.automation_id ? <Link className="cw-text" to={`${base}/agents/automations/${job.automation_id}`}>Open</Link> : <Link className="cw-text" to={`${base}/agents`}>See in flow</Link>}
      </li>)}</ul> : <p className="cf-note">No job in a flow yet. Tell it in the chat what it should do, or add it to a flow.</p>}
    </section>
    <section aria-label="Its work"><h2>Its work</h2>
      <Feed feed={page.work} agents={[]} onChange={onChange} label="Its work" empty="Nothing done or waiting yet for this agent." /></section>
  </div>;
}

function Voice({ page, base }) {
  const voice = page.voice || {};
  return <div className="ap-voice">
    <div className="ap-section"><header><h3>Voice on calls</h3><span className="ap-chip" data-tone={voice.ready ? "you" : "missing"}>{voice.ready ? "Ready to call" : "Not set up"}</span></header>
      <ul><li>{voice.agent_name ? `Speaks as ${voice.agent_name}` : "No voice agent yet"}{voice.type === "master" ? " (free trial voice)" : voice.type === "dedicated" ? " (your own voice agent)" : ""}</li>
        {voice.trial_calls_left != null && voice.type === "master" && <li>{voice.trial_calls_left} trial calls left</li>}
        <li>Every call uses this playbook and what you taught in the chat.</li></ul>
      <footer><Link className="cw-btn" data-kind="primary" to={`${base}/agents/voice`}>Voice set-up and test call</Link></footer></div>
  </div>;
}

export function AgentPageSkeleton() {
  return <div className="sm cw ap-page" aria-busy="true" aria-label="Loading agent">
    <header className="ap-head"><Bone w={48} h={48} r={14} /><span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}><Bone w={180} h={20} /><Bone w={240} h={12} /></span></header>
    <div className="ct-tabs"><Bone w={260} h={30} /></div>
    <div className="ap-body"><Bone w="100%" h={320} r={16} /></div>
  </div>;
}

/** One agent: chat to teach it, its playbook, its jobs and work, and (for calling agents) its voice. */
export default function AgentPage() {
  const { ws } = useOutletContext();
  const { agentId } = useParams();
  const base = `/app/w/${ws.id}`;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(null);
  const [error, setError] = useState("");
  const [google, setGoogle] = useState({});
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const url = `/workspaces/${ws.id}/ai-crew/agents/${agentId}`;
  const load = useCallback(() => api.get(url).then(({ data }) => { setPage(data); setError(""); }).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [url]);
  useEffect(() => { setPage(null); load(); api.get(`/google/workspaces/${ws.id}`).then(({ data }) => setGoogle(data || {})).catch(() => setGoogle({})); }, [load, ws.id]);

  if (!page) return error ? <div className="sm cw ap-page"><p role="alert" className="sm-alert">{error}</p><Link className="cw-btn" to={`${base}/agents`}>Back to AI crew</Link></div> : <AgentPageSkeleton />;
  const { agent } = page;
  const calling = agent.kind === "calling";
  const tabs = [["chat", "Chat"], ["playbook", "Playbook"], ["work", "Work"], ...(calling ? [["voice", "Voice"]] : [])];
  const tab = tabs.some(([key]) => key === params.get("tab")) ? params.get("tab") : "chat";
  const playbookOf = (key) => page.playbook.sections.find((section) => section.key === key);

  const savePlaybook = async (body, message) => {
    setBusy(true);
    try { const { data } = await api.put(`${url}/playbook`, body); setPage(data); toast.success(message); setDialog(null); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const patch = async (changes, message) => {
    setBusy(true);
    try { await api.patch(`/workspaces/${ws.id}/ai-agents/${agent.id}`, changes); await load(); toast.success(message); setDialog(null); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${agent.name}? Its chat, files and memory are deleted too.`)) return;
    try { await api.delete(`/workspaces/${ws.id}/ai-agents/${agent.id}`); toast.success("Agent deleted"); navigate(`${base}/agents`); } catch (e) { fail(e); }
  };
  const connectGoogle = () => {
    window.open(`${API}/google/connect?workspace_id=${ws.id}`, "Google Connect", "width=550,height=650");
    const listener = (event) => { if (event.data?.type === "GOOGLE_CONNECTED") { toast.success("Google Drive connected"); api.get(`/google/workspaces/${ws.id}`).then(({ data }) => setGoogle(data || {})).catch(() => {}); window.removeEventListener("message", listener); } };
    window.addEventListener("message", listener);
  };

  return <div className="sm cw ap-page" data-tab={tab}>
    <header className="ap-head">
      <Link className="ap-back" to={`${base}/agents`} aria-label="Back to AI crew">←</Link>
      <Face agent={agent} size={48} />
      <div className="ap-who"><h1>{agent.name}{!agent.enabled && <span className="cr-off"> · switched off</span>}</h1>
        <p>{agent.setup_needed ? "New agent: tell it in the chat what it should do." : agent.builtin ? `${agent.title} · ${agent.description}` : agent.description || agent.title}</p></div>
      <button type="button" className="ap-ready-chip" onClick={() => setParams({ tab: "playbook" }, { replace: true })}>Playbook {page.playbook.ready}% ready</button>
      <div className="cr-more">
        <button type="button" className="cr-round" aria-label={`${agent.name} options`} aria-expanded={more} onClick={() => setMore((open) => !open)}>⋯</button>
        {more && <ul className="cr-menu" data-side="right" role="menu">
          <li><button type="button" role="menuitem" onClick={() => { setMore(false); setDialog({ kind: "instructions" }); }}>Name, face and instructions</button></li>
          <li><button type="button" role="menuitem" onClick={() => { setMore(false); setDialog({ kind: "knows" }); }}>What it knows</button></li>
          {agent.kind === "website_chat" && <li><Link role="menuitem" to={`${base}/settings?source=chat`}>Install on website</Link></li>}
          <li><button type="button" role="menuitem" onClick={() => { setMore(false); patch({ enabled: !agent.enabled }, `${agent.name} switched ${agent.enabled ? "off" : "on"}`); }}>{agent.enabled ? "Switch off" : "Switch on"}</button></li>
          {!agent.builtin && <li><button type="button" role="menuitem" data-tone="danger" onClick={() => { setMore(false); remove(); }}>Delete agent</button></li>}
        </ul>}
      </div>
    </header>
    <div className="ct-tabs" role="tablist" aria-label={agent.name}>
      {tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setParams(key === "chat" ? {} : { tab: key }, { replace: true })}>{label}</button>)}
    </div>
    <div className="ap-body">
      {tab === "chat" && <section className="cr-main ap-chat" aria-label={`Chat with ${agent.name}`}><AgentChat key={agent.id} ws={ws} agent={agent} google={google} onGoogle={connectGoogle} onChanged={load} /></section>}
      {tab === "playbook" && <Playbook page={page} base={base} onEdit={(section) => setDialog({ kind: "section", section })} onQuestions={() => setDialog({ kind: "questions" })}
        onReset={(section) => savePlaybook({ section: section.key, text: "" }, "Ready-made text back")} onKnows={() => setDialog({ kind: "knows" })} onInstructions={() => setDialog({ kind: "instructions" })} />}
      {tab === "work" && <Work page={page} base={base} onChange={(row) => setDialog({ kind: "change", row })} />}
      {tab === "voice" && <Voice page={page} base={base} />}
    </div>
    {dialog?.kind === "section" && <SectionEdit section={dialog.section} busy={busy} onClose={() => setDialog(null)} onSave={(text) => savePlaybook({ section: dialog.section.key, text }, `${dialog.section.title} saved`)} />}
    {dialog?.kind === "questions" && <QuestionsEdit questions={playbookOf("questions")?.lines || []} busy={busy} onClose={() => setDialog(null)} onSave={(questions) => savePlaybook({ section: "questions", questions }, "Questions saved")} />}
    {dialog?.kind === "instructions" && <InstructionsDialog agent={agent} busy={busy} onClose={() => setDialog(null)} onSave={(draft) => patch(draft, "Saved")} />}
    {dialog?.kind === "knows" && <KnowsDialog ws={ws} agent={agent} onChanged={load} onClose={() => setDialog(null)} />}
    {dialog?.kind === "change" && <FeedChangeModal ws={ws} flow={{ agents: [{ id: agent.id, name: agent.name, role: agent.role, enabled: true }] }} row={dialog.row} onClose={() => setDialog(null)} onSaved={load} />}
  </div>;
}
