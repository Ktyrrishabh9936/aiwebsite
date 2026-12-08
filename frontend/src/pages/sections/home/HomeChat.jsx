import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2, MessageSquare, X } from "lucide-react";
import { useAiStatus, aiErrorMessage } from "../../../components/AiStatus";
import { ChatText } from "../../../components/ChatText";
import { conversationId, loadManagerConversation, newManagerId } from "../../../lib/managerAgent";
import { ProposalCard, SavedPills, withRunEvent } from "../../../components/ManagerProposal";

const spark = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>;
// The app adds "[Workspace section: …]" to messages sent from other pages; the chat shows only what was typed.
const withoutContext = (text = "") => text.replace(/^(\[(Workspace section|Viewing lead id):[^\]]*\]\s*)+/, "");

function AiMessage({ children }) {
  return <div className="hm-ai"><span className="hm-ai-mark">{spark}</span><div className="hm-ai-body">{children}</div></div>;
}

/**
 * Ask AI Manager on Home: the floating button (where other pages have theirs) opens the chat over the page,
 * so Home keeps its full width. It is the same conversation as AI mode and the chat on other pages.
 */
export default function HomeChat({ ws, suggestions, onChanged, onOpenAi }) {
  const aiStatus = useAiStatus(ws);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [open, setOpen] = useState(false);
  const [conversation] = useState(() => conversationId(ws.id));
  const feed = useRef(null);

  useEffect(() => { if (open && messages.length) feed.current?.scrollTo?.(0, feed.current.scrollHeight); }, [messages, open]);
  useEffect(() => {
    let live = true;
    Promise.resolve(loadManagerConversation(ws.id, conversation)).then((data) => {
      if (live && data?.messages?.length) setMessages((current) => (current.length ? current : data.messages.slice(-20).map((message) => ({ role: message.role, content: withoutContext(message.content) }))));
    }).catch(() => { /* A fresh conversation still works. */ });
    return () => { live = false; };
  }, [ws.id, conversation]);

  const send = async (text) => {
    const message = (text ?? input).trim();
    if (!message || streaming || aiStatus.state === "checking") return;
    const history = messages.slice(-6).map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: "user", content: message }, { role: "assistant", content: "" }]);
    setInput(""); setStreaming(true);
    const reply = (content) => setMessages((current) => [...current.slice(0, -1), { ...current.at(-1), role: "assistant", content }]);
    const onEvent = (event) => setMessages((current) => [...current.slice(0, -1), withRunEvent(current.at(-1), event)]);
    try {
      await aiStatus.run(message, history, reply, { agentMode: true, conversationId: conversation, requestId: newManagerId(), onEvent });
      onChanged?.();
    } catch (e) { reply(aiErrorMessage(e)); }
    finally { setStreaming(false); }
  };

  // A request handed over from another page (?ask=…) is sent once, then taken out of the address so a reload does not send it again.
  const [params, setParams] = useSearchParams();
  const ask = params.get("ask");
  const asked = useRef("");
  // Runs after every render on purpose: `send` is rebuilt each render and the `asked` ref stops a second send.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ask) { asked.current = ""; return; }
    if (asked.current === ask || streaming || aiStatus.state === "checking") return;
    asked.current = ask;
    setParams((current) => { const next = new URLSearchParams(current); next.delete("ask"); return next; }, { replace: true });
    setOpen(true);
    send(ask);
  });

  return <>
    <button type="button" className="hm-ask" aria-expanded={open} onClick={() => setOpen(!open)}><MessageSquare size={18} aria-hidden="true" />Ask AI Manager</button>
    {open && <section className="hm-chat" role="dialog" aria-label="Ask AI Manager">
      <header className="hm-chat-head"><h2>Ask AI Manager</h2>
        <div>{onOpenAi && <button type="button" className="hm-linkbtn" onClick={onOpenAi}>Open AI mode</button>}
          <button type="button" className="hm-chat-close" aria-label="Close chat" onClick={() => setOpen(false)}><X size={18} /></button></div></header>
      <div className="hm-feed" ref={feed}>
        {messages.length === 0 && <p className="hm-empty">Ask about your leads and money, or tell it what to do: it can update leads, plan follow-ups and change settings, and it shows you each change before saving.</p>}
        {messages.map((message, index) => message.role === "user"
          ? <div key={index} className="hm-user">{message.content}</div>
          : <AiMessage key={index}>{message.content ? <div className="hm-text hm-reply"><ChatText text={message.content} /></div> : <p className="hm-text"><Loader2 size={16} className="sm-spin" /> Working on it…</p>}
            {message.proposal && message.content && <ProposalCard chips groups={message.proposal} busy={streaming} onReply={index === messages.length - 1 ? send : null} />}
            {message.content && <SavedPills message={message} />}</AiMessage>)}
      </div>
      <form className="hm-composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
        {suggestions.length > 0 && <div className="hm-chips">{suggestions.map((text) => <button key={text} type="button" onClick={() => send(text)} disabled={streaming}>{text}</button>)}</div>}
        <div className="hm-input"><label><span className="hm-hidden">Message your AI Manager</span>
          <input type="text" value={input} onChange={(event) => setInput(event.target.value)} placeholder="Ask, or tell it what to do…" /></label>
          <button type="submit" aria-label="Send" disabled={streaming || !input.trim()}>{streaming ? <Loader2 size={18} className="sm-spin" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#100806" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>}</button></div>
      </form>
    </section>}
  </>;
}
