import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { CalendarCheck, Loader2, Mic, MicOff, Phone, Send, Volume2, VolumeX, X } from "lucide-react";
import api, { formatError } from "../lib/api";
import "./WebsiteChat.css";
import { Lines } from "../components/Skeleton";
import { hostFromParams, prefersDarkScheme, resolveTheme, themeVars } from "../lib/embedTheme";

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];
const HINT = { name: "Your name", phone: "Your phone number with country code", email: "Your email" };
const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } };
const makeId = () => (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/[^a-zA-Z0-9-]/g, "");
const Recognition = () => (typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null);

function stored(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(`salesmars_chat_${key}`) || "null");
    if (saved?.session && Array.isArray(saved.messages)) return saved;
  } catch { /* ignore */ }
  return { session: makeId(), messages: [] };
}

function toParent(message) {
  if (window.parent && window.parent !== window) window.parent.postMessage(message, "*");
}

function bookedText(booked) {
  try { return new Date(booked.start).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }); }
  catch { return booked.start; }
}

/** Call me now: name + phone, then a real AI call from the business's calling agent. */
function CallMe({ config, onSend, onClose }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState(config.default_country || "IN");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    if (!name.trim() || phone.replace(/\D/g, "").length < 6) { setError("Please enter your name and phone number."); return; }
    setBusy(true); setError("");
    try { await onSend({ name: name.trim(), phone, country_code: country }); }
    catch (err) { setError(formatError(err.response?.data?.detail) || "The call could not be requested. Please try again."); }
    finally { setBusy(false); }
  };
  return <form className="wc-callme" onSubmit={submit} aria-label="Call me now">
    <div className="wc-callme-head"><b>Get a call now</b><button type="button" className="wc-icon" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
    <p>Our AI assistant will call you straight away.</p>
    <input className="wc-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" autoComplete="name" maxLength={120} aria-label="Your name" />
    <div className="wc-phone">
      <select className="wc-input" value={country} onChange={(event) => setCountry(event.target.value)} aria-label="Country code">
        {(config.countries || []).map((item) => <option key={item.iso} value={item.iso}>{item.iso} {item.dial}</option>)}
      </select>
      <input className="wc-input" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Phone number" type="tel" autoComplete="tel" maxLength={20} aria-label="Phone number" />
    </div>
    {error && <p className="wc-error" role="alert">{error}</p>}
    <button type="submit" className="wc-btn" disabled={busy}>{busy ? <Loader2 size={16} className="wc-spin" /> : <Phone size={16} />} Call me now</button>
  </form>;
}

/** Public website chat (/chat/:key), shown inside the bubble the SalesMars script adds to the owner's website. */
export default function WebsiteChat() {
  const { key } = useParams();
  const [params] = useSearchParams();
  const embedded = params.get("embed") === "1";
  const parent = params.get("parent") || "";
  const [config, setConfig] = useState(null);
  const [error, setError] = useState("");
  const [state, setState] = useState(() => stored(key));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState("");
  const [callOpen, setCallOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [speak, setSpeak] = useState(false);
  const listRef = useRef(null);
  const recognizer = useRef(null);
  const canListen = Boolean(Recognition());
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    api.get(`/public/chat/${key}`, { params: parent ? { parent } : {} }).then(({ data }) => setConfig(data))
      .catch((err) => setError(formatError(err.response?.data?.detail) || "This chat cannot be opened."));
  }, [key, parent]);
  useEffect(() => { try { localStorage.setItem(`salesmars_chat_${key}`, JSON.stringify({ ...state, messages: state.messages.slice(-40) })); } catch { /* ignore */ } }, [key, state]);
  useEffect(() => { listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [state.messages, busy, callOpen]);
  useEffect(() => () => { try { recognizer.current?.abort?.(); window.speechSynthesis?.cancel?.(); } catch { /* ignore */ } }, []);

  const add = (message) => setState((current) => ({ ...current, messages: [...current.messages, message] }));
  const say = useCallback((words) => {
    if (!speak || !canSpeak || !words) return;
    try { window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(words)); } catch { /* ignore */ }
  }, [speak, canSpeak]);

  const extra = () => {
    const utm = {}; UTM.forEach((name) => { const value = params.get(name); if (value) utm[name] = value; });
    return { parent, page_url: params.get("page_url") || "", utm, timezone: browserZone() };
  };

  const send = async (raw) => {
    const message = String(raw || "").trim();
    if (!message || busy) return;
    setInput("");
    add({ role: "visitor", text: message });
    setBusy(true);
    try {
      const { data } = await api.post(`/public/chat/${key}/message`, { session_id: state.session, message, ...extra() });
      add({ role: "assistant", text: data.reply || "", slots: data.slots || [], booked: data.booked || null });
      setAsk(data.ask || "");
      say(data.reply);
      if (data.booked) toParent({ type: "salesmars:booked", detail: data.booked });
      if (data.lead_saved) toParent({ type: "salesmars:chat-lead", detail: {} });
    } catch (err) {
      add({ role: "assistant", error: true, text: formatError(err.response?.data?.detail) || "Something went wrong. Please try again." });
    } finally { setBusy(false); }
  };

  const callMe = async (details) => {
    const { data } = await api.post(`/public/chat/${key}/call-me`, { session_id: state.session, ...details, ...extra() });
    setCallOpen(false);
    add({ role: "assistant", text: data.message, error: !data.ok });
    say(data.message);
    toParent({ type: "salesmars:chat-lead", detail: {} });
  };

  const listen = () => {
    const Engine = Recognition();
    if (!Engine) return;
    if (listening) { recognizer.current?.stop?.(); return; }
    const engine = new Engine();
    engine.lang = navigator.language || "en-IN";
    engine.interimResults = false;
    engine.maxAlternatives = 1;
    engine.onresult = (event) => { const words = event.results?.[0]?.[0]?.transcript || ""; if (words) send(words); };
    engine.onend = () => setListening(false);
    engine.onerror = () => setListening(false);
    recognizer.current = engine;
    setListening(true);
    setSpeak(true); // someone talking to the chat usually wants to hear the answer
    try { engine.start(); } catch { setListening(false); }
  };

  const look = config?.appearance || {};
  // Auto theme: chat.js passes the website's colours and font (sm_* params); a direct link follows light/dark.
  const resolved = useMemo(() => resolveTheme(config?.appearance, { host: embedded ? hostFromParams(params) : null, prefersDark: prefersDarkScheme() }), [config, embedded, params]);
  const style = { ...themeVars(resolved, "wc"), "--wc-bg": resolved.card };
  if (error) return <div className="wc" data-theme="light" style={style}><div className="wc-wait">{error}</div></div>;
  if (!config) return <div className="wc" data-theme="light" style={style}><div className="wc-wait" role="status" aria-label="Loading"><Lines count={3} /></div></div>;
  const paused = config.status !== "active";
  const done = state.messages.some((item) => item.booked);

  return <div className="wc" data-theme={resolved.dark ? "dark" : "light"} data-embedded={embedded ? "" : undefined} style={style}>
    <header className="wc-head">
      <div className="wc-avatar" aria-hidden="true">{(config.business || look.title || "S").slice(0, 1).toUpperCase()}</div>
      <div className="wc-title"><b>{look.title || "Chat with us"}</b><span>{config.business}</span></div>
      {canSpeak && config.voice_enabled && <button type="button" className="wc-icon" aria-pressed={speak} aria-label={speak ? "Stop reading replies aloud" : "Read replies aloud"}
        onClick={() => { if (speak) { try { window.speechSynthesis.cancel(); } catch { /* ignore */ } } setSpeak(!speak); }}>{speak ? <Volume2 size={18} /> : <VolumeX size={18} />}</button>}
      {embedded && <button type="button" className="wc-icon" aria-label="Close chat" onClick={() => toParent({ type: "salesmars:chat-close" })}><X size={18} /></button>}
    </header>

    <ol className="wc-list" ref={listRef} aria-live="polite">
      <li className="wc-msg" data-role="assistant"><p>{look.greeting || "Hi! How can I help you today?"}</p></li>
      {state.messages.map((item, index) => <li key={index} className="wc-msg" data-role={item.role} data-error={item.error ? "" : undefined}>
        {item.text && <p>{item.text}</p>}
        {item.slots?.length > 0 && !done && index === state.messages.length - 1 && <div className="wc-chips" role="group" aria-label="Suggested times">
          {item.slots.map((slot) => <button key={slot.start} type="button" className="wc-chip" disabled={busy} onClick={() => send(`Book ${slot.label}`)}>{slot.label}</button>)}
        </div>}
        {item.booked && <div className="wc-booked"><CalendarCheck size={18} aria-hidden="true" />
          <div><b>Meeting booked</b><span>{bookedText(item.booked)}</span>{item.booked.meeting_link && <a href={item.booked.meeting_link} target="_blank" rel="noreferrer">Join link</a>}</div></div>}
      </li>)}
      {busy && <li className="wc-msg" data-role="assistant"><p className="wc-typing"><Loader2 size={14} className="wc-spin" /> Typing…</p></li>}
      {callOpen && <li className="wc-msg wc-msg-wide"><CallMe config={config} onSend={callMe} onClose={() => setCallOpen(false)} /></li>}
    </ol>

    {paused ? <p className="wc-paused">This chat is not available right now.</p> : <>
      {config.call_me_enabled && !callOpen && <div className="wc-actions"><button type="button" className="wc-pill" onClick={() => setCallOpen(true)}><Phone size={14} /> Call me now</button></div>}
      <form className="wc-form" onSubmit={(event) => { event.preventDefault(); send(input); }}>
        <input className="wc-input" value={input} onChange={(event) => setInput(event.target.value)} maxLength={1000} placeholder={listening ? "Listening…" : HINT[ask] || "Type a message"}
          aria-label="Message" autoComplete={ask === "phone" ? "tel" : ask === "email" ? "email" : ask === "name" ? "name" : "off"} />
        {canListen && config.voice_enabled && <button type="button" className="wc-icon" data-on={listening ? "" : undefined} onClick={listen} aria-label={listening ? "Stop listening" : "Speak"}>
          {listening ? <MicOff size={18} /> : <Mic size={18} />}</button>}
        <button type="submit" className="wc-send" disabled={busy || !input.trim()} aria-label="Send"><Send size={16} /></button>
      </form></>}
    <p className="wc-powered">Powered by <a href="https://salesmars.si" target="_blank" rel="noreferrer">SalesMars</a></p>
  </div>;
}
