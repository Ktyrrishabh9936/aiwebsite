import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { CalendarCheck, ChevronLeft, ChevronRight, Clock, Globe, Loader2, MessageSquare } from "lucide-react";
import api, { formatError } from "../lib/api";
import BookingChat, { bookedText } from "../components/booking/BookingChat";
import "./BookMeeting.css";
import { Bone } from "../components/Skeleton";
import { hostFromParams, prefersDarkScheme, resolveTheme, themeVars } from "../lib/embedTheme";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];

const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };
const allZones = () => { try { return Intl.supportedValuesOf("timeZone"); } catch { return []; } };
/** "2026-12-14" for an instant, as the calendar date in a timezone. */
const dayKey = (value, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
const timeLabel = (value, timeZone) => new Date(value).toLocaleTimeString(undefined, { timeZone, hour: "numeric", minute: "2-digit" });
const pad = (n) => String(n).padStart(2, "0");

function postToParent(message) {
  if (window.parent && window.parent !== window) window.parent.postMessage(message, "*");
}

/** Public page: pick a date, then a free time, then your details. Also works inside the embed iframe. */
export default function BookMeeting() {
  const { key } = useParams();
  const [params] = useSearchParams();
  const embedded = params.get("embed") === "1";
  const [config, setConfig] = useState(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("pick");          // pick | chat
  const [zone, setZone] = useState(browserZone);
  const [month, setMonth] = useState(null);           // {y, m} with m 0-11
  const [slots, setSlots] = useState(null);           // ISO list for the shown month
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [form, setForm] = useState({ name: "", phone: "", country_code: "", email: "", note: "", answers: {}, _hp: "" });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [booked, setBooked] = useState(null);

  useEffect(() => {
    api.get(`/public/booking/${key}`).then(({ data }) => {
      setConfig(data);
      setForm((current) => ({ ...current, country_code: data.default_country || "IN" }));
      const today = new Date(); setMonth({ y: today.getFullYear(), m: today.getMonth() });
    }).catch((err) => setError(formatError(err.response?.data?.detail) || "This booking page cannot be opened."));
  }, [key]);

  // Tell the embedding page how tall we are.
  useEffect(() => {
    if (!embedded || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => postToParent({ type: "salesmars:booking-resize", height: Math.ceil(document.documentElement.scrollHeight) }));
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [embedded]);

  const loadMonth = useCallback(async (target) => {
    // A day either side so every date of the month is covered in any timezone.
    const start = new Date(Date.UTC(target.y, target.m, 1) - 86400000).toISOString();
    const end = new Date(Date.UTC(target.y, target.m + 1, 1) + 86400000).toISOString();
    setLoadingSlots(true);
    try { const { data } = await api.get(`/public/booking/${key}/slots`, { params: { start, end } }); setSlots(data.slots || []); return data.slots || []; }
    catch (err) { setError(formatError(err.response?.data?.detail)); setSlots([]); return []; }
    finally { setLoadingSlots(false); }
  }, [key]);

  useEffect(() => { if (config && month && config.status === "active") loadMonth(month); }, [config, month, loadMonth]);

  const byDay = useMemo(() => {
    const groups = new Map();
    (slots || []).forEach((slot) => { const k = dayKey(slot, zone); groups.set(k, [...(groups.get(k) || []), slot]); });
    return groups;
  }, [slots, zone]);

  // First open: jump to the next month when this one has no free day left.
  const [jumped, setJumped] = useState(false);
  useEffect(() => {
    if (jumped || slots === null || loadingSlots || !month) return;
    const prefix = `${month.y}-${pad(month.m + 1)}`;
    setJumped(true);
    if (![...byDay.keys()].some((k) => k.startsWith(prefix))) setMonth((current) => ({ y: current.y + (current.m === 11 ? 1 : 0), m: (current.m + 1) % 12 }));
  }, [slots, loadingSlots, byDay, month, jumped]);

  const zones = useMemo(() => { const list = allZones(); return list.includes(zone) ? list : [zone, ...list]; }, [zone]);
  // Auto theme: inside a website the loader passes the site's colours and font (sm_* params); a direct link follows light/dark.
  const look = useMemo(() => resolveTheme(config?.appearance, { host: embedded ? hostFromParams(params) : null, prefersDark: prefersDarkScheme() }), [config, embedded, params]);
  const shell = (children) => <main className="bk" data-theme={look.dark ? "dark" : "light"} data-embedded={embedded ? "" : undefined} data-blend={look.blend ? "" : undefined} style={themeVars(look, "bk")}>
    <div className="bk-card">{children}</div>
    <p className="bk-powered">Powered by <a href="https://salesmars.si" target="_blank" rel="noreferrer">SalesMars</a></p>
  </main>;

  if (error && !config) return shell(<div className="bk-note" role="alert"><b>This booking page cannot be opened</b><span>{error}</span></div>);
  if (!config || !month) return shell(<div className="bk-wait-box" role="status" aria-label="Loading"><Bone w="55%" h={24} r={6} /><Bone w="80%" h={13} /><Bone h={300} r={14} /></div>);

  const head = <header className="bk-head">
    {config.business && <p className="bk-business">{config.business}</p>}
    <h1>{config.appearance?.title || "Book a meeting"}</h1>
    {config.appearance?.description && <p className="bk-desc">{config.appearance.description}</p>}
    <p className="bk-meta"><Clock size={14} aria-hidden="true" /> {config.duration_minutes} minutes</p>
  </header>;

  if (booked) return shell(<>{head}<div className="bk-done" role="status">
    <span className="bk-done-icon" aria-hidden="true"><CalendarCheck size={26} /></span>
    <h2>You're booked</h2>
    <p className="bk-done-when">{bookedText(booked, zone)}</p>
    <p className="bk-muted">{zone.replace(/_/g, " ")} · {booked.duration_minutes || config.duration_minutes} minutes</p>
    {booked.meeting_link ? <a className="bk-btn" href={booked.meeting_link} target="_blank" rel="noreferrer">Open the meeting link</a>
      : <p className="bk-muted">{config.business || "The team"} will send you the meeting details.</p>}
    {form.email && <p className="bk-muted">A confirmation is on its way to {form.email}.</p>}
  </div></>);

  if (config.status !== "active") return shell(<>{head}<div className="bk-note"><b>Bookings are paused</b><span>This page is not taking bookings right now. Please try again later.</span></div></>);

  const finish = (result) => { setBooked(result); postToParent({ type: "salesmars:booked", booking: { start: result.start, end: result.end } }); };
  const prefix = `${month.y}-${pad(month.m + 1)}`;
  const firstWeekday = (new Date(Date.UTC(month.y, month.m, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate();
  const todayKey = dayKey(new Date(), zone);
  const now = new Date();
  const canGoBack = month.y > now.getFullYear() || (month.y === now.getFullYear() && month.m > now.getMonth());
  const limit = new Date(Date.now() + (config.max_days_ahead + 1) * 86400000);
  const canGoNext = Date.UTC(month.y, month.m + 1, 1) <= limit.getTime();
  const shift = (delta) => { setDay(""); setTime(""); setMonth((current) => { const total = current.y * 12 + current.m + delta; return { y: Math.floor(total / 12), m: total % 12 }; }); };
  const monthName = new Date(Date.UTC(month.y, month.m, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  const daySlots = day ? byDay.get(day) || [] : [];
  const questions = config.questions || {};
  const set = (field, value) => { setForm((current) => ({ ...current, [field]: value })); setErrors((current) => ({ ...current, [field]: undefined })); };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true); setErrors({}); setError("");
    const utm = Object.fromEntries(UTM.map((name) => [name, params.get(name)]).filter(([, value]) => value));
    try {
      const { data } = await api.post(`/public/booking/${key}/book`, { ...form, start: time, utm, page_url: params.get("page_url") || (embedded ? "" : window.location.href), timezone: zone });
      finish(data);
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (detail?.errors) setErrors(detail.errors);
      setError(formatError(detail?.message || detail) || "The meeting could not be booked.");
      if (err.response?.status === 409) { setTime(""); loadMonth(month); }
    } finally { setSaving(false); }
  };

  return shell(<>
    {head}
    <div className="bk-switch" role="tablist" aria-label="How to book">
      <button type="button" role="tab" aria-selected={mode === "pick"} onClick={() => setMode("pick")}><CalendarCheck size={15} aria-hidden="true" /> Pick a time</button>
      <button type="button" role="tab" aria-selected={mode === "chat"} onClick={() => setMode("chat")}><MessageSquare size={15} aria-hidden="true" /> Book by chat</button>
    </div>

    {mode === "chat" ? <BookingChat pageKey={key} timeZone={zone} onBooked={finish} /> : !time ? <>
      <div className="bk-pick">
        <section className="bk-cal" aria-label="Choose a date">
          <div className="bk-cal-head">
            <button type="button" className="bk-icon" onClick={() => shift(-1)} disabled={!canGoBack} aria-label="Previous month"><ChevronLeft size={18} /></button>
            <h2>{monthName}</h2>
            <button type="button" className="bk-icon" onClick={() => shift(1)} disabled={!canGoNext} aria-label="Next month"><ChevronRight size={18} /></button>
          </div>
          <div className="bk-grid" role="grid" aria-busy={loadingSlots}>
            {WEEK.map((name) => <span key={name} className="bk-wd" aria-hidden="true">{name}</span>)}
            {Array.from({ length: firstWeekday }, (_, index) => <span key={`gap-${index}`} />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const k = `${prefix}-${pad(index + 1)}`;
              const open = byDay.has(k);
              return <button key={k} type="button" className="bk-day" data-open={open ? "" : undefined} data-today={k === todayKey ? "" : undefined}
                aria-pressed={day === k} disabled={!open} onClick={() => setDay(k)}
                aria-label={`${new Date(`${k}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}${open ? `, ${byDay.get(k).length} times free` : ", no free time"}`}>{index + 1}</button>;
            })}
          </div>
          {!loadingSlots && slots && ![...byDay.keys()].some((k) => k.startsWith(prefix)) && <p className="bk-muted bk-empty">No free times this month.{canGoNext ? " Try the next month." : ""}</p>}
          <label className="bk-zone"><Globe size={14} aria-hidden="true" /><span className="sr-only">Your timezone</span>
            <select value={zone} onChange={(event) => { setZone(event.target.value); setDay(""); }}>{zones.map((name) => <option key={name} value={name}>{name.replace(/_/g, " ")}</option>)}</select>
          </label>
        </section>
        <section className="bk-times" aria-label="Choose a time">
          {!day ? <p className="bk-muted">{loadingSlots ? "Checking free times…" : "Choose a date to see the free times."}</p> : <>
            <h2>{new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</h2>
            <div className="bk-slot-list">{daySlots.map((slot) => <button key={slot} type="button" className="bk-slot" onClick={() => setTime(slot)}>{timeLabel(slot, zone)}</button>)}</div>
          </>}
        </section>
      </div>
      {error && <p className="bk-error" role="alert">{error}</p>}
    </> : <form className="bk-form" onSubmit={submit} noValidate>
      <div className="bk-chosen">
        <div><b>{bookedText({ start: time }, zone)}</b><span>{config.duration_minutes} minutes · {zone.replace(/_/g, " ")}</span></div>
        <button type="button" className="bk-link" onClick={() => setTime("")}>Change</button>
      </div>
      <label className="bk-field">Your name<input className="bk-input" value={form.name} onChange={(event) => set("name", event.target.value)} autoComplete="name" required aria-invalid={Boolean(errors.name)} />
        {errors.name && <span className="bk-field-error">{errors.name}</span>}</label>
      <div className="bk-field">Phone number
        <div className="bk-phone">
          <select className="bk-input" aria-label="Country code" value={form.country_code} onChange={(event) => set("country_code", event.target.value)}>
            {(config.countries || []).map((country) => <option key={country.iso} value={country.iso}>{country.iso} {country.dial}</option>)}
          </select>
          <input className="bk-input" type="tel" value={form.phone} onChange={(event) => set("phone", event.target.value)} autoComplete="tel-national" required aria-label="Phone number" aria-invalid={Boolean(errors.phone)} />
        </div>
        {errors.phone && <span className="bk-field-error">{errors.phone}</span>}</div>
      <label className="bk-field">Email{questions.email_required ? "" : <span className="bk-optional"> (optional)</span>}
        <input className="bk-input" type="email" value={form.email} onChange={(event) => set("email", event.target.value)} autoComplete="email" aria-invalid={Boolean(errors.email)} />
        {errors.email && <span className="bk-field-error">{errors.email}</span>}</label>
      {(questions.custom || []).map((question) => <label key={question.key} className="bk-field">{question.label}{question.required ? "" : <span className="bk-optional"> (optional)</span>}
        {question.type === "long"
          ? <textarea className="bk-input" rows={3} value={form.answers[question.key] || ""} onChange={(event) => setForm((current) => ({ ...current, answers: { ...current.answers, [question.key]: event.target.value } }))} aria-invalid={Boolean(errors[question.key])} />
          : <input className="bk-input" value={form.answers[question.key] || ""} onChange={(event) => setForm((current) => ({ ...current, answers: { ...current.answers, [question.key]: event.target.value } }))} aria-invalid={Boolean(errors[question.key])} />}
        {errors[question.key] && <span className="bk-field-error">{errors[question.key]}</span>}</label>)}
      {questions.note_enabled !== false && <label className="bk-field">{questions.note_label || "What would you like to discuss?"}<span className="bk-optional"> (optional)</span>
        <textarea className="bk-input" rows={3} value={form.note} onChange={(event) => set("note", event.target.value)} /></label>}
      <input className="bk-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form._hp} onChange={(event) => set("_hp", event.target.value)} />
      {error && <p className="bk-error" role="alert">{error}</p>}
      <button type="submit" className="bk-btn" disabled={saving}>{saving ? <><Loader2 size={16} className="bk-spin" aria-hidden="true" /> Booking…</> : "Confirm booking"}</button>
    </form>}
  </>);
}
