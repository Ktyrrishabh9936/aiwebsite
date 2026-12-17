import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff, Orbit, ListChecks, X } from "lucide-react";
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
const PANELS_KEY = "salesmars_ai_panels";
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

/** Which side panels were left open last time. Wide screens start with both open, smaller ones with none. */
function savedPanels() {
  try {
    const saved = JSON.parse(localStorage.getItem(PANELS_KEY) || "null");
    if (saved && typeof saved === "object") return { galaxy: Boolean(saved.galaxy), activity: Boolean(saved.activity) };
  } catch { /* fall through to the default */ }
  const wide = typeof window !== "undefined" && window.innerWidth >= 1240;
  return { galaxy: wide, activity: wide };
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
  const [panels, setPanels] = useState(savedPanels);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [loaded, setLoaded] = useState(false);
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

  /** The owner's own open / close choice is remembered; the AI opening a panel while it works is not. */
  function togglePanel(name) {
    setPanels((current) => {
      const next = { ...current, [name]: !current[name] };
      try { localStorage.setItem(PANELS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }
  const openPanel = useCallback((name) => setPanels((current) => (current[name] ? current : { ...current, [name]: true })), []);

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
    }).catch(() => { if (live) setActivityError("Saved work could not be loaded. New work will still appear here."); })
      .finally(() => { if (live) setLoaded(true); });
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
    // Streamed text is handled by the text callback; only real work goes into the activity feed.
    if (event.type === "answer_delta" || event.type === "answer_reset") return;
    setMessages((current) => (current.at(-1)?.role === "assistant" ? [...current.slice(0, -1), withRunEvent(current.at(-1), event)] : current));
    setActivity((current) => [...current.filter((item) => item.event_id !== event.event_id), event]);
    setLastRun((current) => ({ ...current, run_id: event.run_id, status: event.type === "run_finished" ? event.status : "running" }));
    if (event.type === "run_finished" && event.status !== "completed") setActivityError(event.label);
    // Work starts: the activity panel slides open; work on a page or a hand-over also opens the galaxy on wide screens.
    if (event.type === "tool_started" || event.type === "handover") {
      openPanel("activity");
      if (window.innerWidth >= 1240) openPanel("galaxy");
    }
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
  const handover = busy ? [...activity].reverse().find((event) => event.type === "handover" && event.run_id === lastRun?.run_id) : null;

  useEffect(() => { scrollRef.current?.scrollTo?.(0, scrollRef.current.scrollHeight); }, [messages, active]);
  useEffect(() => {
    if (!active) { recognitionRef.current?.abort(); setListening(false); }
    return () => { recognitionRef.current?.abort(); };
  }, [active]);

  function selectSection(section) {
    setSelected(section);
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
    // Called with the reply so far while it streams, then with the final answer.
    const update = (content) => setMessages((current) => [...current.slice(0, -1), { ...current.at(-1), role: "assistant", content }]);
    setActivityError("");
    try { await status.run(message, history, update, {
      agentMode: true, conversationId: conversation, requestId: newManagerId(), onEvent: receiveActivity,
    }); }
    catch (error) { update(aiErrorMessage(error)); }
    finally { setBusy(false); pendingRef.current = false; }
  }

  const working = busy ? (handover?.label || runningOperation?.label || "Thinking") : "";
  const headStatus = busy ? `Working · ${working}` : ({ loading: "Loading", checking: "Connecting", failed: "Connection needs attention", missing: "Provider setup needed" }[status.state] || "Ready");
  const glowing = currentSection || selected?.name;
  const prompts = shared ? MEMBER_PROMPTS : OWNER_PROMPTS;

  return (
    <div className="sm agent-space am-root" data-galaxy={panels.galaxy || undefined} data-activity={panels.activity || undefined} data-busy={busy || undefined}>
      <div className="am-grid">
        <section id="agent-visual-workspace" className="amw-card am-galaxy am-side" data-side="left" aria-label="Workspace galaxy" inert={!panels.galaxy}>
          <div className="am-side-head"><p className="am-eyebrow">WHERE IT WORKS</p>
            <button type="button" className="amw-icon" onClick={() => togglePanel("galaxy")} aria-label="Close where it works"><X size={16} /></button></div>
          <div className="am-map-wrap"><div className="am-map">
            <svg viewBox="0 0 420 460" aria-hidden="true">
              <defs><radialGradient id="amCore" cx="50%" cy="40%" r="60%"><stop offset="0%" stopColor="#FF9A30" /><stop offset="60%" stopColor="#FF5A1F" /><stop offset="100%" stopColor="#7A2A10" /></radialGradient>
                <radialGradient id="amGlow"><stop offset="0%" stopColor="#FF5A1F" stopOpacity="0.45" /><stop offset="100%" stopColor="#FF5A1F" stopOpacity="0" /></radialGradient></defs>
              <ellipse cx="210" cy="230" rx="120" ry="120" fill="none" stroke="#3A2A23" /><ellipse cx="210" cy="230" rx="190" ry="190" fill="none" stroke="#2C1B15" strokeDasharray="3 6" />
              {sections.map((section, i) => {
                if (section.name !== glowing) return null;
                const angle = (i * step - 90) * Math.PI / 180;
                return <line key={section.name} className="am-beam" x1="210" y1="230" x2={210 + 190 * Math.cos(angle)} y2={230 + 190 * Math.sin(angle)} stroke="#FF5A1F" strokeWidth="2" strokeDasharray="4 4" />;
              })}
              <circle cx="210" cy="230" r="70" fill="url(#amGlow)" className="am-halo" /><circle cx="210" cy="230" r="40" fill="url(#amCore)" />
            </svg>
            <button type="button" className={`am-core ${busy ? "is-thinking" : ""}`} onClick={() => selectSection(null)} aria-label="Focus AI manager on the whole workspace" aria-pressed={!selected}><span>AI Manager</span></button>
            {sections.map((section, i) => {
              const angle = (i * step - 90) * Math.PI / 180;
              const workingHere = currentSection === section.name;
              const waiting = delegated.some((operation) => operation.section === section.name);
              return <button type="button" key={section.name} className={`agent-node am-planet ${selected?.name === section.name ? "is-selected" : ""} ${workingHere ? "is-working" : ""} ${waiting ? "is-waiting" : ""}`}
                style={{ left: `${((210 + 190 * Math.cos(angle)) / 420) * 100}%`, top: `${((230 + 190 * Math.sin(angle)) / 460) * 100}%` }} data-below={Math.sin(angle) > 0.2 || undefined}
                onClick={() => selectSection(section)} aria-pressed={selected?.name === section.name} aria-label={section.name} title={workingHere ? `${runningOperation.agent} is working here` : waiting ? "Waiting for an outcome" : undefined}>
                <i /><span>{section.label}</span></button>;
            })}
          </div></div>
          <p className="amw-note">{completedWrites} saved changes · {delegated.length} pending delegations</p>
        </section>

        <section className="amw-card amw-chat" aria-label="Conversation with the AI Manager">
          <header className="am-chat-head">
            <button type="button" className="amw-icon" data-on={panels.galaxy || undefined} onClick={() => togglePanel("galaxy")} aria-label="Where it works" aria-pressed={panels.galaxy} aria-controls="agent-visual-workspace" title="Where it works"><Orbit size={17} /></button>
            <div className="am-chat-id"><span className="am-orb" data-busy={busy || undefined} aria-hidden="true"><i /></span>
              <div className="am-chat-title"><h1>AI Manager <span className="am-chat-ws">· {ws.name}</span></h1><p role="status"><span className="am-state" data-busy={busy || undefined}><i className="am-dot" data-busy={busy || undefined} />{headStatus}</span></p></div></div>
            <button type="button" className="amw-icon" data-on={panels.activity || undefined} onClick={() => togglePanel("activity")} aria-label="Activity" aria-pressed={panels.activity} aria-controls="agent-activity" title="Activity"><ListChecks size={17} />{operations.length > 0 && <b className="am-count">{Math.min(operations.length, 99)}</b>}</button>
          </header>
          <div className="am-progress" aria-hidden="true" />
          <div className="am-feed" ref={scrollRef} role="log" aria-label="Messages" aria-live="polite" aria-busy={busy}>
            {!loaded ? <div className="am-skel" aria-label="Loading the conversation"><i data-w="60" /><i data-w="85" data-me /><i data-w="72" /></div> : <>
              {!messages.length && <div className="am-ai"><span className="am-ai-mark">{spark()}</span><div className="am-ai-body"><p>{shared
                ? `I’m your AI assistant for the leads ${ws.organization || ws.name} shared with you. I can update stages, notes, follow-ups, payments, receipts and invoices on those leads.`
                : `I’m your AI Manager for ${ws.name}. Tell me what you want done — I’ll handle the leads, follow-ups and updates, and ask before any change that matters.`}</p></div></div>}
              {messages.map((message, i) => {
                if (message.role === "user") return <div key={i} className="am-user">{message.content}{message.section && <small>Focus: {sections.find((section) => section.name === message.section)?.label || message.section}</small>}</div>;
                const streaming = busy && i === messages.length - 1 && Boolean(message.content);
                return <div key={i} className="am-ai"><span className="am-ai-mark">{spark()}</span><div className={`am-ai-body ${streaming ? "is-streaming" : ""}`}>{message.content ? <ChatText text={message.content} /> : <p className="am-thinking"><Loader2 size={16} className="sm-spin" /> {working ? `${working}…` : "Thinking…"}</p>}
                  {message.proposal && message.content && !streaming && <ProposalCard groups={message.proposal} busy={busy} onReply={i === messages.length - 1 ? (text) => send(null, text) : null} />}
                  {message.content && !streaming && <SavedPills message={message} />}</div></div>;
              })}</>}
          </div>
          <form className="am-composer" onSubmit={send}>
            {(voiceError || status.detail) && <p className="sm-alert" role="alert">{voiceError || status.detail}</p>}
            {(selected || !messages.length) && <div className="amw-chips">
              {selected && <button type="button" data-focus onClick={() => { setInput(selected.prompt); inputRef.current?.focus(); }}>Ask about {selected.label} ↗</button>}
              {selected && <button type="button" onClick={() => selectSection(null)} title={shared ? "Reset to all your leads" : "Reset to the whole workspace"}>Focus: {selected.label} ×</button>}
              {!messages.length && prompts.map((prompt) => <button type="button" key={prompt} onClick={() => { setInput(prompt); inputRef.current?.focus(); }}>{prompt}</button>)}
            </div>}
            <div className="amw-input">
              <label><span className="am-hidden">Tell the AI Manager what to do</span>
                <textarea ref={inputRef} rows={1} value={input} onChange={(event) => setInput(event.target.value)} placeholder={selected ? `Tell me what to do in ${selected.label.toLowerCase()}…` : "Tell me what to do…"}
                  onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(event); } }} /></label>
              <button type="button" className={`am-mic ${listening ? "is-listening" : ""}`} onClick={toggleVoice} disabled={!SpeechRecognition || busy} aria-label={listening ? "Stop voice input" : "Start voice input"} aria-pressed={listening} title={!SpeechRecognition ? "Voice input isn’t supported in this browser" : undefined}>{listening ? <MicOff size={18} /> : <Mic size={18} />}</button>
              <button className="am-send" type="submit" disabled={!input.trim() || busy || status.state === "checking"} aria-label="Send">{busy ? <Loader2 size={18} className="sm-spin" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#100806" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>}</button>
            </div>
          </form>
        </section>

        <section id="agent-activity" className="amw-card am-activity am-side" data-side="right" aria-label="Team activity" inert={!panels.activity}>
          <div className="am-side-head"><h2>Activity</h2>
            <button type="button" className="amw-icon" onClick={() => togglePanel("activity")} aria-label="Close activity"><X size={16} /></button></div>
          {activityError && <p className="sm-alert" role="alert">{activityError}</p>}
          <div className="am-activity-list">
            {!loaded ? <div className="am-skel am-skel-list" aria-hidden="true"><i /><i /><i /></div> : !operations.length ? <p className="amw-note amw-empty">Reads, saved changes and hand-overs show here as the AI works.</p> :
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
          </div>
        </section>
        <button type="button" className="am-veil" aria-label="Close panels" tabIndex={-1} onClick={() => { if (panels.galaxy) togglePanel("galaxy"); if (panels.activity) togglePanel("activity"); }} />
      </div>
    </div>
  );
}
