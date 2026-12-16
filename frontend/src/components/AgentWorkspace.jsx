import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff } from "lucide-react";
import { useAiStatus, aiErrorMessage } from "./AiStatus";
import { ChatText } from "./ChatText";
import { conversationId, loadManagerConversation, getManagerRun, newManagerId } from "../lib/managerAgent";
import { ProposalCard, SavedPills, withRunEvent } from "./ManagerProposal";
import "../styles/salesmars.css";
import "./AgentWorkspace.css";
import useLiveRefresh from "../hooks/useLiveRefresh";

// "name" matches the section of the backend manager tools, so a planet glows while the manager works there.
// "label" is what the galaxy shows: the name of the page in the sidebar where that work lives.
const allSections = [
  { name: "Overview", label: "Home", prompt: "Give me an overview of this workspace and its priorities." },
  { name: "CRM", label: "Leads", prompt: "Review my leads and suggest who needs attention." },
  { name: "Customers", label: "Customers", prompt: "Which customers have outstanding dues, and what was collected this month?" },
  { name: "Properties", label: "Catalog", prompt: "Summarize my property inventory and what is still available.", module: "real_estate" },
  { name: "Products", label: "Catalog", prompt: "List my products and services and flag anything inactive or sold out.", module: "agency" },
  { name: "Brain", label: "Business brain", prompt: "Summarize what you know about my business and any knowledge gaps." },
  { name: "AI Agents", label: "Settings", prompt: "Who is on my sales team and how are leads assigned?" },
  { name: "Qualification", label: "AI crew", prompt: "Show my qualification questions and AI calling settings." },
  { name: "Daily Plan", label: "Follow-ups", prompt: "Which follow-ups are due today and which are overdue?" },
  { name: "Workflows", label: "Lead sources", prompt: "How are my lead sources and forms performing?" },
  { name: "Reports", label: "Reports", prompt: "How did this week go, and where are leads getting stuck?" },
];

// Shared sales members work only on the leads shared with them.
const memberSections = [
  { name: "CRM", label: "Your shared leads", prompt: "Which of my leads need attention today, and why?" },
  { name: "Customers", label: "Payments & receipts", prompt: "Which of my customers still have payments due?" },
  { name: "Performance", label: "Your results", prompt: "How am I doing on my assigned leads and sales?" },
  { name: "Help", label: "How it works", prompt: "How do I record a payment and generate a receipt?" },
];
const OWNER_PROMPTS = ["What should I focus on today?", "Who should I call first today?", "Move cold leads to Lost", "How did this week go?"];
const MEMBER_PROMPTS = ["Which of my leads should I call today?", "Which of my customers still owe payments?", "Plan follow-ups for my overdue leads"];
const spark = (size = 16, stroke = "#FF9A30") => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>;

/** "now", "4 min", "2 h" or a date for older work. */
function age(value) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (!value || Number.isNaN(minutes)) return "";
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h`;
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export const isSharedMember = (ws) => Boolean(ws?.access_role) && ws.access_role !== "owner";

export function workspaceSections(modules) {
  // Matches backend workspace_modules defaults: real estate on, agency off.
  const enabled = { real_estate: true, agency: false, ...(modules || {}) };
  return allSections.filter((section) => !section.module || enabled[section.module]);
}

export function AgentWorkspace({ ws, active }) {
  const status = useAiStatus(ws);
  const shared = isSharedMember(ws);
  const sections = shared ? memberSections : workspaceSections(ws.modules);
  const step = 360 / sections.length;
  const [selected, setSelected] = useState(null);
  const [showWorkspace, setShowWorkspace] = useState(false);
  const workspaceRef = useRef(null);
  const conversationRef = useRef(null);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [conversation] = useState(() => conversationId(ws.id));
  const [activity, setActivity] = useState([]);
  const [lastRun, setLastRun] = useState(null);
  const [activityError, setActivityError] = useState("");
  const recognitionRef = useRef(null);
  const inputRef = useRef(null);
  const scrollRef = useRef(null);
  const pendingRef = useRef(false);
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  useEffect(() => {
    if (showWorkspace) workspaceRef.current?.scrollIntoView?.({ block: "start" });
  }, [showWorkspace]);

  function returnToChat() {
    setShowWorkspace(false);
    conversationRef.current?.scrollIntoView?.({ block: "start" });
    inputRef.current?.focus();
  }

  useEffect(() => {
    let live = true;
    loadManagerConversation(ws.id, conversation).then((data) => {
      if (!live || pendingRef.current) return;
      const restored = (data.messages || []).map((message) => ({ ...message, content: (message.content || "").replace(/^(\[(Workspace section|Viewing lead id):[^\]]*\]\s*)+/, "") }));
      // A proposal the owner has not answered yet comes back with its buttons.
      const open = (data.runs?.at(-1)?.events || []).find((event) => event.type === "proposal");
      if (open && restored.at(-1)?.role === "assistant") restored[restored.length - 1] = { ...restored.at(-1), proposal: open.groups };
      setMessages(restored);
      setActivity((data.runs || []).flatMap((run) => run.events || []));
      setLastRun(data.runs?.at(-1) || null);
    }).catch(() => { if (live) setActivityError("Saved work could not be loaded. New work will still appear here."); });
    return () => { live = false; };
  }, [ws.id, conversation]);

  // Only work still going on is watched: the last run while it runs, and handed-off jobs (a qualification call) until they report.
  const monitoredRuns = [...new Set([lastRun?.status === "running" ? lastRun.run_id : null, ...activity.filter((event) => event.status === "delegated").map((event) => event.run_id)].filter(Boolean))].join(",");
  const refreshRuns = useCallback(async () => {
    if (!monitoredRuns) return;
    try {
      const runs = await Promise.all(monitoredRuns.split(",").map((id) => getManagerRun(ws.id, id)));
      setActivity((current) => [...current.filter((event) => !runs.some((run) => run.run_id === event.run_id)), ...runs.flatMap((run) => run.events || [])].sort((a, b) => (a.at || "").localeCompare(b.at || "")));
      setLastRun((current) => runs.find((run) => run.run_id === current?.run_id) || current);
      setActivityError("");
    } catch { setActivityError("Work status could not refresh. Showing the last confirmed activity."); }
  }, [ws.id, monitoredRuns]);
  const watching = Boolean(active && monitoredRuns && !busy);
  useEffect(() => { if (watching) refreshRuns(); }, [watching, refreshRuns]);
  // 3s, 5s, 10s, 30s, then every minute, and nothing once the work has finished or the tab is hidden.
  useLiveRefresh(refreshRuns, { busy: true, enabled: watching });

  function receiveActivity(event) {
    setMessages((current) => (current.at(-1)?.role === "assistant" ? [...current.slice(0, -1), withRunEvent(current.at(-1), event)] : current));
    setActivity((current) => [...current.filter((item) => item.event_id !== event.event_id), event]);
    setLastRun((current) => ({ ...current, run_id: event.run_id, status: event.type === "run_finished" ? event.status : "running" }));
    if (event.type === "run_finished" && event.status !== "completed") setActivityError(event.label);
  }

  const finishedRuns = new Map(activity.filter((event) => event.type === "run_finished").map((event) => [event.run_id, event.status]));
  const operations = [...activity.reduce((map, event) => {
    if (event.operation_id) map.set(`${event.run_id}:${event.operation_id}`, event);
    return map;
  }, new Map()).values()].map((operation) => operation.status === "running" && finishedRuns.has(operation.run_id)
    ? { ...operation, status: "failed", summary: "Execution stopped; this action's outcome is not confirmed." } : operation);
  const runningOperation = [...operations].reverse().find((operation) => operation.status === "running");
  const currentSection = runningOperation?.section;
  const completedWrites = operations.filter((operation) => operation.writes && operation.status === "completed" && !operation.reused).length;
  const delegated = operations.filter((operation) => operation.status === "delegated" && !["completed", "failed", "cancelled", "no_answer", "busy"].includes(operation.job_status));

  useEffect(() => { scrollRef.current?.scrollTo?.(0, scrollRef.current.scrollHeight); }, [messages, active]);
  useEffect(() => {
    if (!active) { recognitionRef.current?.abort(); setListening(false); }
    return () => { recognitionRef.current?.abort(); };
  }, [active]);

  function selectSection(section) {
    setSelected(section);
    returnToChat();
    inputRef.current?.focus();
  }

  function toggleVoice() {
    if (listening) { recognitionRef.current?.stop(); return; }
    if (!SpeechRecognition) return;
    setVoiceError("");
    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results).map((result) => result[0].transcript).join(" ");
      setInput((value) => `${value}${value ? " " : ""}${transcript}`);
      inputRef.current?.focus();
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = (event) => {
      setListening(false);
      if (event.error !== "aborted") setVoiceError(event.error === "not-allowed" ? "Microphone access was denied. Allow access in your browser or type below." : "Voice input could not finish. Please try again or type below.");
    };
    try { recognition.start(); setListening(true); }
    catch { setVoiceError("Voice input is unavailable. You can still type your message."); }
  }

  async function send(event, reply) {
    event?.preventDefault();
    const text = (reply || input).trim();
    if (!text || pendingRef.current) return;
    pendingRef.current = true;
    recognitionRef.current?.stop();
    const message = selected ? `[Workspace section: ${selected.name}] ${text}` : text;
    const history = messages.slice(-6).map(({ role, content, request }) => ({ role, content: request || content }));
    setMessages((current) => [...current, { role: "user", content: text, request: message, section: selected?.name }, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    const update = (content) => setMessages((current) => [...current.slice(0, -1), { ...current.at(-1), role: "assistant", content }]);
    setActivityError("");
    try { await status.run(message, history, update, {
      agentMode: true, conversationId: conversation, requestId: newManagerId(), onEvent: receiveActivity,
    }); }
    catch (error) { update(aiErrorMessage(error)); }
    finally { setBusy(false); pendingRef.current = false; }
  }

  const statusLabel = busy ? (runningOperation?.label || "Choosing the next action") : ({ loading: "Loading AI configuration", checking: "Connecting", failed: "Connection needs attention", missing: "Provider setup needed" }[status.state] || "");
  const glowing = currentSection || selected?.name;
  const prompts = shared ? MEMBER_PROMPTS : OWNER_PROMPTS;

  return (
    <div className={`sm agent-space am ${showWorkspace ? "show-workspace" : ""}`}>
      <div className="am-title"><p>AI MODE</p><h1>Ask in plain words. The AI Manager reads your records and makes the changes you ask for.</h1></div>
      <div className="am-grid">
        <section id="agent-visual-workspace" ref={workspaceRef} className="am-card am-galaxy" aria-label="Workspace galaxy">
          <button type="button" className="am-mobile" onClick={returnToChat}>Back to chat</button>
          <p className="am-eyebrow">WORKSPACE GALAXY</p>
          <div className="am-map">
            <svg viewBox="0 0 420 460" aria-hidden="true">
              <defs><radialGradient id="amCore" cx="50%" cy="40%" r="60%"><stop offset="0%" stopColor="#FF9A30" /><stop offset="60%" stopColor="#FF5A1F" /><stop offset="100%" stopColor="#7A2A10" /></radialGradient>
                <radialGradient id="amGlow"><stop offset="0%" stopColor="#FF5A1F" stopOpacity="0.45" /><stop offset="100%" stopColor="#FF5A1F" stopOpacity="0" /></radialGradient></defs>
              <ellipse cx="210" cy="230" rx="120" ry="120" fill="none" stroke="#3A2A23" /><ellipse cx="210" cy="230" rx="190" ry="190" fill="none" stroke="#2C1B15" strokeDasharray="3 6" />
              {sections.map((section, i) => {
                if (section.name !== glowing) return null;
                const angle = (i * step - 90) * Math.PI / 180;
                return <line key={section.name} x1="210" y1="230" x2={210 + 190 * Math.cos(angle)} y2={230 + 190 * Math.sin(angle)} stroke="#FF5A1F" strokeWidth="2" strokeDasharray="4 4" />;
              })}
              <circle cx="210" cy="230" r="70" fill="url(#amGlow)" /><circle cx="210" cy="230" r="40" fill="url(#amCore)" />
            </svg>
            <button type="button" className={`am-core ${busy ? "is-thinking" : ""}`} onClick={() => selectSection(null)} aria-label="Focus AI manager on the whole workspace" aria-pressed={!selected}><span>AI Manager</span></button>
            {sections.map((section, i) => {
              const angle = (i * step - 90) * Math.PI / 180;
              const working = currentSection === section.name;
              const waiting = delegated.some((operation) => operation.section === section.name);
              return <button type="button" key={section.name} className={`agent-node am-planet ${selected?.name === section.name ? "is-selected" : ""} ${working ? "is-working" : ""} ${waiting ? "is-waiting" : ""}`}
                style={{ left: `${((210 + 190 * Math.cos(angle)) / 420) * 100}%`, top: `${((230 + 190 * Math.sin(angle)) / 460) * 100}%` }} data-below={Math.sin(angle) > 0.2 || undefined}
                onClick={() => selectSection(section)} aria-pressed={selected?.name === section.name} aria-label={section.name} title={working ? `${runningOperation.agent} is working here` : waiting ? "Waiting for an outcome" : undefined}>
                <i /><span>{section.label}</span></button>;
            })}
          </div>
          <p className="am-note">The glowing planet is where the AI Manager is working right now. Click a planet to focus the conversation there.</p>
          <p className="am-note">{completedWrites} saved changes · {delegated.length} pending delegations</p>
        </section>

        <section ref={conversationRef} className="am-card am-chat" aria-label="Conversation with the AI Manager">
          <div className="am-feed" ref={scrollRef} role="log" aria-label="Messages" aria-live="polite" aria-busy={busy}>
            {!messages.length && <div className="am-ai"><span className="am-ai-mark">{spark()}</span><div className="am-ai-body"><p>{shared
              ? `I’m your AI assistant for the leads ${ws.organization || ws.name} shared with you. I can update stages, notes, follow-ups, payments, receipts and invoices on those leads.`
              : `I’m your AI Manager for ${ws.name}. Tell me what you want done — I’ll handle the leads, follow-ups and updates, and ask before any change that matters.`}</p></div></div>}
            {messages.map((message, i) => message.role === "user"
              ? <div key={i} className="am-user">{message.content}{message.section && <small>Focus: {sections.find((section) => section.name === message.section)?.label || message.section}</small>}</div>
              : <div key={i} className="am-ai"><span className="am-ai-mark">{spark()}</span><div className="am-ai-body">{message.content ? <ChatText text={message.content} /> : <p className="am-thinking"><Loader2 size={16} className="sm-spin" /> {statusLabel || "Thinking…"}</p>}
                {message.proposal && message.content && <ProposalCard groups={message.proposal} busy={busy} onReply={i === messages.length - 1 ? (text) => send(null, text) : null} />}
                {message.content && <SavedPills message={message} />}</div></div>)}
          </div>
          <form className="am-composer" onSubmit={send}>
            {(voiceError || status.detail) && <p className="sm-alert" role="alert">{voiceError || status.detail}</p>}
            <div className="am-chips">
              {selected && <button type="button" data-focus onClick={() => { setInput(selected.prompt); inputRef.current?.focus(); }}>Ask about {selected.label} ↗</button>}
              {selected && <button type="button" onClick={() => selectSection(null)} title={shared ? "Reset to all your leads" : "Reset to the whole workspace"}>Focus: {selected.label} ×</button>}
              {prompts.map((prompt) => <button type="button" key={prompt} onClick={() => { setInput(prompt); inputRef.current?.focus(); }}>{prompt}</button>)}
            </div>
            <div className="am-input">
              <label><span className="am-hidden">Tell the AI Manager what to do</span>
                <textarea ref={inputRef} rows={1} value={input} onChange={(event) => setInput(event.target.value)} placeholder={selected ? `Tell me what to do in ${selected.label.toLowerCase()}…` : "Tell me what to do — I’ll handle the leads, follow-ups and updates"}
                  onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(event); } }} /></label>
              <button type="button" className={`am-mic ${listening ? "is-listening" : ""}`} onClick={toggleVoice} disabled={!SpeechRecognition || busy} aria-label={listening ? "Stop voice input" : "Start voice input"} aria-pressed={listening} title={!SpeechRecognition ? "Voice input isn’t supported in this browser" : undefined}>{listening ? <MicOff size={18} /> : <Mic size={18} />}</button>
              <button className="am-send" type="submit" disabled={!input.trim() || busy || status.state === "checking"} aria-label="Send">{busy ? <Loader2 size={18} className="sm-spin" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#100806" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>}</button>
            </div>
          </form>
          <button type="button" className="am-mobile" aria-expanded={showWorkspace} aria-controls="agent-visual-workspace" onClick={() => setShowWorkspace(true)}>See it working{busy ? " · Working" : operations.length ? ` · ${operations.length} actions` : ""}</button>
        </section>

        <section className="am-card am-activity" aria-label="Team activity">
          <h2>Team activity</h2><p className="am-note">Confirmed reads, saved changes and handovers — only real work in the app shows here.</p>
          {activityError && <p className="sm-alert" role="alert">{activityError}</p>}
          {!operations.length ? <p className="am-note am-empty">Ask your AI Manager to read information, update a lead, or coordinate a follow-up. Each action will appear here.</p> :
            <ul aria-live="polite">{operations.slice(-24).reverse().map((operation) => {
              const waiting = operation.status === "delegated";
              const failed = operation.status === "failed" || waiting && ["failed", "cancelled", "no_answer", "busy"].includes(operation.job_status);
              const done = operation.status === "completed" || waiting && operation.job_status === "completed";
              const state = failed ? "failed" : done ? "completed" : operation.status;
              const asking = operation.status === "needs_confirmation";
              // ask_agent: the manager handed the task to a crew specialist, whose own steps carry delegated_to.
              const tag = failed ? "FAILED" : asking ? "WAITING" : waiting ? (done ? "HANDED OVER" : "WAITING") : operation.handed_to && done ? "HANDED OVER" : done ? (operation.writes ? "SAVED" : "READ") : "WORKING";
              const place = sections.find((section) => section.name === operation.section)?.label || operation.section;
              return <li key={`${operation.run_id}:${operation.operation_id}`} data-status={state} data-tag={tag}>
                <i />
                <div><p className="am-activity-head"><span>{tag}</span><span>{(waiting && !done && !failed) || asking ? "pending" : age(operation.at)}</span></p>
                  <p className="am-activity-title">{operation.label}</p>
                  <p className="am-activity-sub">{[place, operation.delegated_to ? `Handed to ${operation.delegated_to}` : operation.agent && operation.agent !== "AI Manager" ? `Specialist · ${operation.agent}` : ""].filter(Boolean).join(" · ")}{operation.link && <> · <a href={operation.link}>Open saved record</a></>}</p>
                  {(waiting || failed || operation.summary) && <p className="am-activity-sub">{waiting ? `Qualification: ${operation.job_status || operation.job?.state || "pending"}` : operation.summary}</p>}</div>
              </li>;
            })}</ul>}
        </section>
      </div>
    </div>
  );
}
