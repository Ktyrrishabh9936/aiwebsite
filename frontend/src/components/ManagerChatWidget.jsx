import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { ArrowUpRight, Loader2, MessageSquare, Send, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { AiStatus, useAiStatus, aiErrorMessage } from "./AiStatus";
import { ChatText } from "./ChatText";
import { conversationId, loadManagerConversation, newManagerId } from "../lib/managerAgent";
import "../styles/salesmars.css";
import "./SettingsPanels.css";

// Route segment -> AI Manager section, so the manager starts from the page the owner is looking at.
const PAGE_SECTIONS = { "": "Overview", crm: "CRM", customers: "Customers", properties: "Properties", "products-services": "Products",
  projects: "Projects", tasks: "Tasks", manager: "Overview", agents: "AI Agents", qualification: "Qualification", brain: "Brain",
  workflows: "Workflows", blogs: "Blogs", embed: "Blogs", settings: "Settings", setup: "Settings" };

export function pageContext(pathname, search) {
  const section = PAGE_SECTIONS[pathname.split("/")[4] || ""];
  const lead = new URLSearchParams(search).get("lead");
  return [section && `[Workspace section: ${section}]`, /^[a-f0-9]{24}$/i.test(lead || "") && `[Viewing lead id: ${lead}]`].filter(Boolean).join(" ");
}

const withoutContext = (text = "") => text.replace(/^(\[(Workspace section|Viewing lead id):[^\]]*\]\s*)+/, "");

export function ManagerChatWidget({ ws }) {
  const aiStatus = useAiStatus(ws);
  const location = useLocation();
  const welcome = useMemo(() => ({ role: "assistant", content: `I'm your AI manager for ${ws.name}. I can work on any page for you: leads, customers, payments and receipts, products, properties, tasks, Brain, forms and blogs.` }), [ws.name]);
  const conversation = useMemo(() => conversationId(ws.id), [ws.id]);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([welcome]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [progress, setProgress] = useState("");
  const [unread, setUnread] = useState(false);
  const scrollRef = useRef(null);
  const pendingRef = useRef(false);

  // Shares memory with Agent Mode: the same conversation continues in either view.
  useEffect(() => {
    let live = true;
    setMessages([welcome]);
    setUnread(false);
    loadManagerConversation(ws.id, conversation).then((data) => {
      if (live && !pendingRef.current && data.messages?.length) setMessages([welcome, ...data.messages.slice(-20).map((message) => ({ ...message, content: withoutContext(message.content) }))]);
    }).catch(() => { /* A fresh conversation still works. */ });
    return () => { live = false; };
  }, [ws.id, conversation, welcome]);

  useEffect(() => {
    if (open) {
      setUnread(false);
      scrollRef.current?.scrollTo?.(0, scrollRef.current.scrollHeight);
    }
  }, [messages, open, progress]);

  const send = async (e, text) => {
    e?.preventDefault();
    const msg = (text ?? input).trim();
    if (!msg || pendingRef.current || aiStatus.state === "checking") return;
    pendingRef.current = true;
    const context = pageContext(location.pathname, location.search);
    const actions = [];
    const setLast = (patch) => setMessages((current) => [...current.slice(0, -1), { ...current[current.length - 1], ...patch }]);
    setMessages((current) => [...current, { role: "user", content: msg }, { role: "assistant", content: "", actions }]);
    setInput("");
    setStreaming(true);
    const onEvent = (event) => {
      if (event.type === "tool_started") setProgress(event.label);
      if (event.type === "tool_finished" && event.writes && ["completed", "delegated", "failed"].includes(event.status) && !event.reused) {
        actions.push({ id: event.operation_id, label: event.label, link: event.link, status: event.status, summary: event.summary });
        setLast({ actions: [...actions] });
      }
    };
    try {
      await aiStatus.run(context ? `${context} ${msg}` : msg, [], (text) => setLast({ content: text }), {
        agentMode: true, conversationId: conversation, requestId: newManagerId(), onEvent,
      });
      if (!open) setUnread(true);
    } catch (err) {
      const explanation = aiErrorMessage(err);
      toast.error(explanation);
      setLast({ content: explanation });
    } finally {
      setStreaming(false);
      setProgress("");
      pendingRef.current = false;
    }
  };

  // A request handed over from another page (?ask=…, for example Leads' "Ask the AI Manager") opens the chat and is sent once;
  // it is then taken out of the address so a reload does not send it again.
  const [params, setParams] = useSearchParams();
  const ask = params.get("ask");
  const asked = useRef("");
  // Runs after every render on purpose: `send` is rebuilt each render and the `asked` ref stops a second send.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ask) { asked.current = ""; return; }
    if (asked.current === ask || pendingRef.current || aiStatus.state === "checking") return;
    asked.current = ask;
    setParams((current) => { const next = new URLSearchParams(current); next.delete("ask"); return next; }, { replace: true });
    setOpen(true);
    send(null, ask);
  });

  return (
    <div className="sp sp-chat">
      {open && (
        <div className="sp-chat-panel">
          <div className="sp-chat-head">
            <span><Sparkles size={16} aria-hidden="true" />AI Manager</span>
            <button type="button" onClick={() => setOpen(false)} className="sp-chat-x" title="Close manager chat" aria-label="Close manager chat">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <AiStatus status={aiStatus} busy={streaming} />
          <div ref={scrollRef} className="sp-chat-log" role="log" aria-live="polite" aria-busy={streaming}>
            {messages.map((message, index) => (
              <div key={index} className="sp-chat-msg" data-from={message.role === "user" ? "user" : "ai"}>
                <div className={streaming && index === messages.length - 1 && message.role === "assistant" && message.content ? "sp-streaming" : undefined}>
                  {message.content ? (message.role === "assistant" ? <ChatText text={message.content} /> : message.content) : (streaming && index === messages.length - 1 ? <span className="sp-chat-wait"><Loader2 size={16} className="sp-spin" aria-hidden="true" />{progress || "Thinking…"}</span> : "")}
                  {message.actions?.length > 0 && (
                    <ul className="sp-chat-done" aria-label="Changes made">
                      {message.actions.map((action) => (
                        <li key={action.id} data-failed={action.status === "failed" ? "" : undefined}>
                          <span title={action.summary}>{action.status === "failed" ? "Not saved: " : action.status === "delegated" ? "Started: " : "Saved: "}{action.label}</span>
                          {action.link && action.status !== "failed" && <a href={action.link} aria-label={`Open ${action.label}`}>Open <ArrowUpRight size={12} aria-hidden="true" /></a>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ))}
          </div>
          <form onSubmit={send} className="sp-chat-form">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask or tell me what to do…"
              aria-label="Message AI manager"
              className="sp-input"
            />
            <button type="submit" disabled={streaming || aiStatus.state === "checking" || !input.trim()} className="sp-chat-send" title="Send" aria-label="Send">
              {streaming ? <Loader2 size={16} className="sp-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
            </button>
          </form>
        </div>
      )}
      <button
        onClick={() => setOpen((current) => !current)}
        type="button" className="sp-chat-open"
        title={open ? "Close AI manager" : "Open AI manager"}
      >
        <MessageSquare size={24} aria-hidden="true" />
        {unread && <span className="sp-chat-dot" />}
      </button>
    </div>
  );
}
