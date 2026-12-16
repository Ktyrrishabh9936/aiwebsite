import { useEffect, useRef, useState } from "react";
import { CalendarCheck, Loader2, Send } from "lucide-react";
import api, { formatError } from "../../lib/api";

const ASK_HINT = { name: "Your name", phone: "Your phone number with country code", email: "Your email", note: "What would you like to discuss?" };

function sessionId(pageKey) {
  const store = `salesmars_bkchat_${pageKey}`;
  try {
    const saved = sessionStorage.getItem(store);
    if (saved) return saved;
    const made = (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/[^a-zA-Z0-9-]/g, "");
    sessionStorage.setItem(store, made);
    return made;
  } catch { return `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
}

export function bookedText(booked, timeZone) {
  try {
    return new Date(booked.start).toLocaleString(undefined, { timeZone, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  } catch { return booked.start; }
}

/** "Book by chat": the visitor types, the assistant replies, suggests times as chips and books the meeting.
 * Talks to POST /public/booking/{key}/chat {session_id, message} -> {reply, slots?, booked?, ask?}. */
export default function BookingChat({ pageKey, timeZone, greeting, onBooked }) {
  const [messages, setMessages] = useState(() => [{ role: "assistant", text: greeting || "Hi! Tell me when suits you and what you would like to discuss, and I will book the meeting for you." }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState("");
  const [unavailable, setUnavailable] = useState("");
  const session = useRef(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  if (!session.current) session.current = sessionId(pageKey);

  useEffect(() => { listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [messages, busy]);

  const send = async (raw) => {
    const message = String(raw || "").trim();
    if (!message || busy) return;
    setInput("");
    setMessages((list) => [...list, { role: "visitor", text: message }]);
    setBusy(true);
    try {
      let zone = timeZone || "";
      try { zone = zone || Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* keep */ }
      const { data } = await api.post(`/public/booking/${pageKey}/chat`, { session_id: session.current, message, timezone: zone, page_url: document.referrer || "" });
      setMessages((list) => [...list, { role: "assistant", text: data.reply || "", slots: data.slots || [], booked: data.booked || null }]);
      setAsk(data.ask || "");
      if (data.booked) onBooked?.(data.booked);
    } catch (err) {
      if (err.response?.status === 503) setUnavailable(formatError(err.response?.data?.detail) || "Chat booking is being set up");
      setMessages((list) => [...list, { role: "assistant", error: true, text: err.response?.status === 503
        ? "Booking by chat is not available yet. Please use “Pick a time” above."
        : formatError(err.response?.data?.detail) || "Something went wrong. Please try again." }]);
    } finally {
      setBusy(false);
      setTimeout(() => inputRef.current?.focus?.(), 0);
    }
  };

  const done = messages.some((item) => item.booked);
  return <div className="bk-chat" aria-label="Book by chat">
    <ol className="bk-chat-list" ref={listRef} aria-live="polite">
      {messages.map((item, index) => <li key={index} className="bk-msg" data-role={item.role} data-error={item.error ? "" : undefined}>
        {item.text && <p>{item.text}</p>}
        {item.slots?.length > 0 && !done && <div className="bk-chips" role="group" aria-label="Suggested times">
          {item.slots.map((slot) => <button key={slot.start} type="button" className="bk-chip" disabled={busy} onClick={() => send(`Book ${slot.label}`)}>{slot.label}</button>)}
        </div>}
        {item.booked && <div className="bk-booked-card">
          <CalendarCheck size={18} aria-hidden="true" />
          <div><b>Meeting booked</b><span>{bookedText(item.booked, timeZone)}</span>
            {item.booked.meeting_link && <a href={item.booked.meeting_link} target="_blank" rel="noreferrer">Join link</a>}</div>
        </div>}
      </li>)}
      {busy && <li className="bk-msg" data-role="assistant"><p className="bk-typing"><Loader2 size={14} className="bk-spin" aria-hidden="true" /> Typing…</p></li>}
    </ol>
    {!done && !unavailable && <form className="bk-chat-form" onSubmit={(event) => { event.preventDefault(); send(input); }}>
      <input ref={inputRef} className="bk-input" value={input} onChange={(event) => setInput(event.target.value)} maxLength={2000}
        placeholder={ASK_HINT[ask] || "Type a message"} aria-label="Message" autoComplete={ask === "email" ? "email" : ask === "phone" ? "tel" : ask === "name" ? "name" : "off"} />
      <button type="submit" className="bk-send" disabled={busy || !input.trim()} aria-label="Send"><Send size={16} /></button>
    </form>}
  </div>;
}
