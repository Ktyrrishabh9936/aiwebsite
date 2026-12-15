import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import api, { formatError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { SalesMarsLogo, SalesMarsMark } from "../components/AuthLayout";
import { DEFAULTS as AI_DEFAULTS, FIELDS as AI_FIELDS } from "../components/DailyAiSettings";
import { canCall } from "../components/VoiceAgentSetup";
import { COUNTRIES, countryByIso } from "../lib/countries";
import { getAppTimezone, saveTimezonePreference, systemTimezone } from "../lib/timezone";
import "../styles/salesmars.css";
import "./Onboarding.css";

/* ------------------------------------------------------------------ data */
const STEPS = [["company", "Company"], ["about", "About you"], ["business", "Your business"], ["source", "Lead source"], ["call", "Test call"]];
const STEP_KEYS = STEPS.map(([key]) => key);
// Step names saved by the earlier onboarding flow.
const LEGACY = { schedule: "about", setup: "business", interview: "business", channels: "call" };

const icon = (children) => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const ROLES = [
  { value: "founder", label: "Founder / Owner", sub: "You run the business and the sales", title: "Founder", icon: icon(<><circle cx="12" cy="7" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>) },
  { value: "agency", label: "Agency", sub: "Turns on the Agency module: products and services", title: "Agency owner", icon: icon(<><rect x="3" y="4" width="18" height="14" rx="2" /><path d="M8 21h8M12 18v3" /></>) },
  { value: "real_estate_broker", label: "Real estate broker", sub: "Turns on the Real Estate module: properties and units", title: "Broker", icon: icon(<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />) },
  { value: "sales_leader", label: "Sales leader", sub: "You run a sales team", title: "Sales leader", icon: icon(<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />) },
  { value: "marketer", label: "Marketer", sub: "You bring in the leads", title: "Marketer", icon: icon(<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8" />) },
  { value: "other", label: "Other", sub: "Tell the AI Manager in the next steps", title: "Your role", icon: icon(<><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></>) },
];
const HEARD = [["social_media", "Social media"], ["chatgpt_ai", "ChatGPT / AI tools"], ["whatsapp", "WhatsApp"], ["google_search", "Google search"], ["referral", "Friend / referral"], ["event", "Event / office visit"]];
const srcIcon = (children) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const SOURCES = [
  { value: "ads_to_crm", label: "Ads to CRM", short: "Meta lead ads", sub: "Meta / Facebook lead ads, synced through our Google Sheet connector", tag: "Recommended", tone: "ai", path: "/settings/sources/meta-sheet", icon: srcIcon(<path d="M2 15c2-8 5-9 7-4s3 7 5 4 4-8 8 0" />) },
  { value: "landing_forms", label: "Landing page forms", short: "Landing page forms", sub: "Connect your landing page form, with country codes and UTM tracking", tag: "5 min", path: "/settings/sources/forms", icon: srcIcon(<><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>) },
  { value: "manual", label: "Add leads yourself", short: "Added by you", sub: "Create a lead in the CRM; the AI calls it automatically", tag: "Now", path: "/leads", icon: srcIcon(<path d="M12 5v14M5 12h14" />) },
];
const DEFAULT_QUESTIONS = {
  real_estate: ["What budget do you have in mind?", "Which location or project are you interested in?", "When are you planning to buy or move in?", "Is this for your own use or an investment?"],
  general: ["What’s your budget for this?", "When do you want to start?", "Who else is involved in the decision?", "What made you reach out now?"],
};
const TZ_COUNTRY = {
  "Asia/Kolkata": "India", "Asia/Calcutta": "India", "Asia/Dubai": "United Arab Emirates", "Asia/Riyadh": "Saudi Arabia", "Asia/Qatar": "Qatar",
  "Asia/Singapore": "Singapore", "Europe/London": "United Kingdom", "America/New_York": "United States", "America/Chicago": "United States",
  "America/Denver": "United States", "America/Los_Angeles": "United States", "America/Toronto": "Canada", "Australia/Sydney": "Australia",
};
const TZ_ISO = { India: "IN", "United Arab Emirates": "AE", "Saudi Arabia": "SA", Qatar: "QA", Singapore: "SG", "United Kingdom": "GB", "United States": "US", Canada: "CA", Australia: "AU" };

const modulesFor = (role) => (role === "real_estate_broker" ? { real_estate: true, agency: false } : role === "agency" ? { real_estate: false, agency: true } : undefined);
const errorText = (err, fallback = "Something went wrong. Please try again.") => {
  const detail = err?.response?.data?.detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && detail.message) return detail.message;
  return detail != null ? formatError(detail) : fallback;
};
function zoneLabel(zone) {
  let short = "";
  try { short = new Intl.DateTimeFormat("en-IN", { timeZone: zone, timeZoneName: "short" }).formatToParts(new Date()).find((part) => part.type === "timeZoneName")?.value || ""; } catch { /* unknown zone */ }
  const place = TZ_COUNTRY[zone] || zone.split("/").pop().replaceAll("_", " ");
  return `${place} · ${zone}${short ? ` (${short})` : ""}`;
}
function zoneList(current) {
  const supported = Intl.supportedValuesOf?.("timeZone") || Object.keys(TZ_COUNTRY);
  return [...new Set(["UTC", systemTimezone(), current, ...supported].filter(Boolean))].sort();
}
const TIMES = Array.from({ length: 48 }, (_, i) => {
  const hour = Math.floor(i / 2), minute = i % 2 ? "30" : "00";
  return { value: `${String(hour).padStart(2, "0")}:${minute}`, label: `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}` };
});
// The AI prepares the plan shortly before the working day starts.
function planTime(workStart) {
  const [hour, minute] = workStart.split(":").map(Number);
  const total = Math.max(0, hour * 60 + minute - 30);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
async function applyDailyRun(wsId, workStart, timezone) {
  try {
    const { data } = await api.get(`/workspaces/${wsId}/ai-ops/settings`);
    const body = Object.fromEntries(AI_FIELDS.map((key) => [key, data[key] ?? AI_DEFAULTS[key]]));
    await api.put(`/workspaces/${wsId}/ai-ops/settings`, { ...body, enabled: true, run_time: planTime(workStart || "09:00"), timezone: timezone || getAppTimezone() });
  } catch { /* can be set later in Settings */ }
}

/* ------------------------------------------------------------- building blocks */
const Arrow = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
const Spark = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>;

function Heading({ step, title, children }) {
  return <div><p className="qs-eyebrow">STEP {step} OF 5</p><h1>{title}</h1><p className="qs-lead">{children}</p></div>;
}
function Footer({ onBack, busy, disabled, label = "Continue", busyLabel = "Saving…" }) {
  return <div className="qs-footer">
    {onBack ? <button type="button" className="sm-sec" onClick={onBack}>Back</button> : <span />}
    <button type="submit" className="sm-pri" disabled={disabled || busy}>{busy ? <><Loader2 size={16} className="sm-spin" />{busyLabel}</> : <>{label}<Arrow /></>}</button>
  </div>;
}
function Field({ label, hint, children }) {
  return <label className="sm-field">{label}{hint && <span className="sm-field-hint">{hint}</span>}{children}</label>;
}

/* ------------------------------------------------------------------ step 1 */
function AssistForm({ wsId, onClose }) {
  const [form, setForm] = useState({ phone: "", preferred_time: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    setBusy(true); setError("");
    try { await api.post("/onboarding/assist", { ...form, workspace_id: wsId || undefined }); setSent(true); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };
  if (sent) return <div className="qs-strip" role="status"><span><b>Request sent.</b> The SalesMars team will contact you shortly. You can keep going with the setup meanwhile.</span></div>;
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  return <div className="qs-panel">
    <div className="qs-two">
      <Field label="Phone / WhatsApp"><input className="sm-input" type="tel" value={form.phone} onChange={set("phone")} placeholder="+91 98765 43210" /></Field>
      <Field label="Best time to call"><input className="sm-input" value={form.preferred_time} onChange={set("preferred_time")} placeholder="Weekdays after 4 PM" /></Field>
    </div>
    <Field label="Anything we should know? (optional)"><textarea className="qs-textarea" rows={2} value={form.note} onChange={set("note")} /></Field>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="qs-panel-actions"><button type="button" className="sm-sec" onClick={onClose}>Cancel</button><button type="button" className="sm-pri" disabled={busy || !form.phone.trim()} onClick={send}>{busy ? "Sending…" : "Request setup"}</button></div>
  </div>;
}

function CompanyStep({ state, wsId, onDone }) {
  const [role, setRole] = useState(state.role || "");
  const [assist, setAssist] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    if (!role) return;
    setBusy(true); setError("");
    try { const { data } = await api.put("/onboarding/profile", { role }); onDone(data); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };
  return <form className="qs-card" onSubmit={submit}>
    <Heading step={1} title="What best describes you?">This helps your AI Manager tailor its questions, suggestions and setup to you.</Heading>
    <div className="qs-opts" role="group" aria-label="What best describes you">
      {ROLES.map((option) => <button key={option.value} type="button" className="qs-opt" aria-pressed={role === option.value} onClick={() => setRole(option.value)}>
        {role === option.value && <span className="qs-check">✓</span>}
        {option.icon}<span className="qs-opt-title">{option.label}</span><span className="qs-opt-sub">{option.sub}</span>
      </button>)}
    </div>
    {assist ? <AssistForm wsId={wsId} onClose={() => setAssist(false)} /> : <div className="qs-strip"><span><b>Rather have it done for you?</b> Our team can set everything up for you.</span><button type="button" className="sm-link" onClick={() => setAssist(true)}>Let our team set it up</button></div>}
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <Footer busy={busy} disabled={!role} />
  </form>;
}

/* ------------------------------------------------------------------ step 2 */
function AboutStep({ state, user, onBack, onDone }) {
  const [name, setName] = useState(user?.name || "");
  const [heard, setHeard] = useState(state.heard_from || "");
  const [workStart, setWorkStart] = useState(state.work_start || "09:00");
  const [zone, setZone] = useState(state.timezone || getAppTimezone());
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const india = TZ_COUNTRY[zone] === "India";
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      if (zone !== systemTimezone()) saveTimezonePreference("manual", zone);
      const { data } = await api.put("/onboarding/profile", { role: state.role, name: name.trim(), heard_from: heard, work_start: workStart, timezone: zone });
      onDone(data, name.trim());
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };
  return <form className="qs-card" onSubmit={submit}>
    <Heading step={2} title="Tell us a little about you">So your AI Manager knows who it’s working for.</Heading>
    <div className="qs-two">
      <Field label="Your name"><input className="sm-input" type="text" autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} /></Field>
    </div>
    <fieldset className="qs-fieldset"><legend>How did you hear about us? <span>(optional)</span></legend>
      <div className="qs-chips">{HEARD.map(([value, label]) => <button key={value} type="button" className="qs-chip" aria-pressed={heard === value} onClick={() => setHeard(heard === value ? "" : value)}>{label}</button>)}</div>
    </fieldset>
    <Field label="When does your working day start?" hint={`Your AI Manager prepares the daily plan just before this — it will be ready at ${TIMES.find((time) => time.value === planTime(workStart))?.label || planTime(workStart)} every day.`}>
      <select className="qs-select" value={workStart} onChange={(event) => setWorkStart(event.target.value)}>{TIMES.map((time) => <option key={time.value} value={time.value}>{time.label}</option>)}</select>
    </Field>
    <div className="qs-strip" data-tone="surface">
      <div className="qs-tz">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>
        <div><p>{zoneLabel(zone)}</p><p>{zone === systemTimezone() ? "Detected from your location. " : ""}Your AI Manager plans days and calls in this timezone{india ? "; prices show in ₹" : ""}.</p></div>
      </div>
      {changing
        ? <select className="qs-select" style={{ width: 240 }} aria-label="Timezone" autoFocus value={zone} onChange={(event) => { setZone(event.target.value); setChanging(false); }} onBlur={() => setChanging(false)}>{zoneList(zone).map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select>
        : <button type="button" className="sm-link" onClick={() => setChanging(true)}>Change</button>}
    </div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <Footer onBack={onBack} busy={busy} disabled={!name.trim()} />
  </form>;
}

/* ------------------------------------------------------------------ step 3 */
function Questions({ questions, onChange }) {
  const [editing, setEditing] = useState(-1);
  const set = (index, value) => onChange(questions.map((q, i) => (i === index ? value : q)));
  const close = () => { setEditing(-1); onChange(questions.filter((q) => q.trim())); };
  return <div>
    <p className="qs-q-title">Questions the AI asks every new lead</p>
    <ol className="qs-q">
      {questions.map((question, index) => <li key={index}>
        <span className="qs-q-num">{index + 1}</span>
        {editing === index
          ? <><input className="qs-q-input" aria-label={`Question ${index + 1}`} autoFocus maxLength={200} value={question} onChange={(event) => set(index, event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); close(); } }} onBlur={close} /><button type="button" className="qs-q-btn" onMouseDown={(event) => event.preventDefault()} onClick={() => { setEditing(-1); onChange(questions.filter((_, i) => i !== index)); }}>Remove</button></>
          : <><span className="qs-q-text">{question}</span><button type="button" className="qs-q-btn" aria-label={`Edit question ${index + 1}`} onClick={() => setEditing(index)}>Edit</button></>}
      </li>)}
    </ol>
    {questions.length < 8 && <button type="button" className="qs-add" onClick={() => { onChange([...questions, ""]); setEditing(questions.length); }}>+ Add a question</button>}
  </div>;
}

function BusinessStep({ state, wsId, onWorkspace, onBack, onDone }) {
  const role = state.role;
  const [website, setWebsite] = useState("");
  const [noSite, setNoSite] = useState(false);
  const [status, setStatus] = useState(wsId ? "loading" : "idle"); // idle | loading | building | ready | error
  const [form, setForm] = useState({ company: "", offer: "", ideal_customer: "" });
  const [questions, setQuestions] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [siteError, setSiteError] = useState("");
  const touched = useRef({});
  const savedSite = useRef("");
  const [pollKey, setPollKey] = useState(0);

  // Load the AI's draft and keep checking while the website is being read.
  useEffect(() => {
    if (!wsId) return undefined;
    let live = true, timer, tries = 0;
    const load = async () => {
      try {
        const { data } = await api.get(`/workspaces/${wsId}/onboarding/quick-start`);
        if (!live) return;
        if (data.website_url && !savedSite.current) { savedSite.current = data.website_url; setWebsite(data.website_url); }
        if (!data.website_url) setNoSite(true);
        setForm((current) => Object.fromEntries(["company", "offer", "ideal_customer"].map((key) => [key, touched.current[key] ? current[key] : data[key] || current[key]])));
        if (!touched.current.questions && data.questions?.length) setQuestions(data.questions);
        // Reading a website: look every 2 s for the first half minute, then every 4 s. The server ends a stuck read with an error.
        if (data.brain_status === "building") { setStatus("building"); timer = setTimeout(load, tries++ < 15 ? 2000 : 4000); }
        else { setStatus(data.brain_status === "error" ? "error" : "ready"); setSiteError(data.brain_status === "error" ? data.brain_error || "" : ""); }
      } catch (err) { if (live) { setStatus("error"); setError(errorText(err, "Could not load your business details.")); } }
    };
    timer = setTimeout(load, pollKey ? 1500 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [wsId, pollKey]);

  const cleanUrl = () => { const url = website.trim(); return url && !/^https?:\/\//i.test(url) ? `https://${url}` : url; };
  const read = async () => {
    const url = cleanUrl();
    if (!url) return;
    setBusy(true); setError(""); setSiteError("");
    try {
      if (!wsId) {
        const { data } = await api.post("/workspaces", { website_url: url, modules: modulesFor(role) });
        savedSite.current = url; setStatus("building");
        await onWorkspace(data.id);
      } else {
        // Reading again replaces the draft the owner has not edited.
        touched.current = {};
        if (url !== savedSite.current) { await api.patch(`/workspaces/${wsId}`, { website_url: url }); savedSite.current = url; }
        await api.put(`/workspaces/${wsId}/onboarding/quick-start`, { questions: [], offer: "", ideal_customer: "" });
        await api.post(`/workspaces/${wsId}/rebrain`);
        setForm((current) => ({ ...current, offer: "", ideal_customer: "" })); setQuestions([]);
        setStatus("building"); setPollKey((key) => key + 1);
      }
    } catch (err) { setError(errorText(err, "Could not read that website.")); if (!wsId && err.response?.status === 422) setNoSite(false); }
    finally { setBusy(false); }
  };
  const set = (key) => (event) => { touched.current[key] = true; setForm({ ...form, [key]: event.target.value }); };
  const setQs = (next) => { touched.current.questions = true; setQuestions(next); };
  const fallbackQuestions = DEFAULT_QUESTIONS[modulesFor(role)?.real_estate ? "real_estate" : "general"];
  const shownQuestions = questions.length || touched.current.questions ? questions : !wsId && noSite ? fallbackQuestions : questions;

  const submit = async (event) => {
    event.preventDefault();
    if (!form.company.trim()) return;
    setBusy(true); setError("");
    try {
      let id = wsId;
      if (!id) {
        const { data } = await api.post("/workspaces", { name: form.company.trim(), modules: modulesFor(role) });
        id = data.id;
        await onWorkspace(id);
      }
      await api.put(`/workspaces/${id}/onboarding/quick-start`, { ...form, questions: shownQuestions.filter((q) => q.trim()) });
      onDone();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };

  const showDraft = Boolean(wsId) || noSite;
  const reading = status === "building" || status === "loading";
  return <form className="qs-card" onSubmit={submit}>
    <Heading step={3} title="Your business, in the AI’s words">{noSite ? "Tell your AI Manager the basics. You can change them any time." : "Your AI Manager read your website and drafted this. Fix anything that’s off."}</Heading>
    {!noSite && <div className="sm-field"><label htmlFor="qs-website">Your website</label>
      <span className="qs-inline"><input id="qs-website" className="sm-input" type="text" inputMode="url" autoComplete="url" placeholder="yourcompany.com" value={website} onChange={(event) => setWebsite(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !wsId) { event.preventDefault(); read(); } }} />
        <button type="button" className="sm-sec" onClick={read} disabled={busy || reading || !website.trim()}>{wsId ? "Read it again" : "Read my website"}</button></span>
      {!wsId && <span className="sm-field-hint"><button type="button" className="sm-link" onClick={() => setNoSite(true)}>I don’t have a website yet</button></span>}
    </div>}
    {noSite && !wsId && <p className="qs-help"><button type="button" className="sm-link" onClick={() => setNoSite(false)}>I have a website</button></p>}
    {showDraft && <section className="qs-draft" aria-label="Drafted by your AI Manager">
      <p className="qs-draft-tag"><Spark />{noSite ? "YOUR BUSINESS · FILL THIS IN" : "DRAFTED BY YOUR AI MANAGER · CHECK AND EDIT"}</p>
      {reading && <p className="qs-reading" role="status"><Loader2 size={16} className="sm-spin" />Reading your website… this takes about a minute. You can fill these in meanwhile.</p>}
      {status === "error" && !noSite && <p className="sm-alert" role="status">{siteError || "We couldn’t read that website."} Fill these in yourself, or try reading it again.</p>}
      <div className="qs-two">
        <Field label="Company"><input className="sm-input" type="text" required maxLength={120} value={form.company} onChange={set("company")} /></Field>
        <Field label="What you sell"><input className="sm-input" type="text" maxLength={600} value={form.offer} onChange={set("offer")} /></Field>
      </div>
      <Field label="Your ideal customer"><input className="sm-input" type="text" maxLength={600} value={form.ideal_customer} onChange={set("ideal_customer")} /></Field>
      <Questions questions={shownQuestions} onChange={setQs} />
    </section>}
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <Footer onBack={onBack} busy={busy} disabled={!showDraft || !form.company.trim()} />
  </form>;
}

/* ------------------------------------------------------------------ step 4 */
function SourceStep({ wsId, onBack, onDone }) {
  const [source, setSource] = useState("ads_to_crm");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { api.get(`/workspaces/${wsId}/onboarding/quick-start`).then(({ data }) => { if (data.lead_source) setSource(data.lead_source); }).catch(() => {}); }, [wsId]);
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError("");
    try { await api.put(`/workspaces/${wsId}/onboarding/quick-start`, { lead_source: source }); onDone(); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };
  return <form className="qs-card" onSubmit={submit}>
    <Heading step={4} title="Where do your leads come from?">Connect one source. New leads are then called when your calling settings say.</Heading>
    <div className="qs-sources" role="group" aria-label="Lead source">
      {SOURCES.map((option) => <button key={option.value} type="button" className="qs-src" aria-pressed={source === option.value} onClick={() => setSource(option.value)}>
        <span className="qs-src-icon">{option.icon}</span>
        <span className="qs-src-body"><span className="qs-opt-title">{option.label}</span><span className="qs-opt-sub">{option.sub}</span></span>
        <span className="qs-src-tag" data-tone={option.tone}>{option.tag}</span>
      </button>)}
    </div>
    <p className="qs-help">One source is enough to start. Add more any time from Settings › Lead sources.</p>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <Footer onBack={onBack} busy={busy} />
  </form>;
}

/* ------------------------------------------------------------------ step 5 */
const maskPhone = (dial, digits) => `${dial} ${digits.slice(0, 2)}•••• •${digits.slice(-3)}`;
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function CallStep({ wsId, user, zone, onBack, onDone }) {
  const [agent, setAgent] = useState(null);
  const [draft, setDraft] = useState(null);
  const [agentName, setAgentName] = useState("");
  const [business, setBusiness] = useState("");
  const [iso, setIso] = useState(TZ_ISO[TZ_COUNTRY[zone]] || "IN");
  const [phone, setPhone] = useState("");
  const [call, setCall] = useState({ status: "idle", seconds: 0 }); // idle | starting | calling | done | failed
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const leadId = useRef("");
  const phoneRef = useRef(null);
  const dial = countryByIso(iso).dial;
  const digits = phone.replace(/\D/g, "");
  const valid = digits.length >= 6 && digits.length <= 14;

  useEffect(() => {
    let live = true;
    setLoadFailed(false);
    Promise.all([api.get(`/workspaces/${wsId}/voice-agent`).catch(() => ({ data: null })), api.get(`/workspaces/${wsId}/onboarding/quick-start`).catch(() => ({ data: null }))]).then(([voice, quick]) => {
      if (!live) return;
      setAgent(voice.data); setDraft(quick.data); setLoadFailed(!voice.data);
      // The agent's saved name, else the suggested one: an empty box behind a placeholder looked filled and kept the button off.
      setAgentName((current) => current || voice.data?.profile?.agent_name || voice.data?.defaults?.agent_name || "Priya");
      setBusiness((current) => current || quick.data?.company || voice.data?.profile?.business_name || voice.data?.defaults?.business_name || "");
    });
    return () => { live = false; };
  }, [wsId, attempt]);

  // Count the call up, and watch the test lead until the call has an outcome.
  useEffect(() => {
    if (call.status !== "calling") return undefined;
    const tick = setInterval(() => setCall((current) => (current.status === "calling" ? { ...current, seconds: current.seconds + 1 } : current)), 1000);
    // The call result: 3s, 5s, then every 10s (at most 4 minutes), never while the tab is hidden.
    let wait = 0; let poll;
    const steps = [3000, 5000, 10000];
    const next = () => { poll = setTimeout(check, steps[Math.min(wait++, steps.length - 1)]); };
    const check = async () => {
      if (document.hidden) { next(); return; }
      try {
        const { data } = await api.get(`/workspaces/${wsId}/crm/leads/${leadId.current}`);
        const state = data.qualification_call?.status;
        // "completed" means the phone was picked up, which is what verifies the number.
        const answered = ["completed", "qualified", "not_qualified"].includes(state);
        if (data.last_call_outcome || answered) setCall((current) => ({ ...current, status: "done", verified: current.verified || answered }));
        else if (["failed", "cancelled"].includes(state)) setCall((current) => ({ ...current, status: "failed" }));
      } catch { /* keep waiting */ }
      next();
    };
    next();
    const stop = setTimeout(() => setCall((current) => (current.status === "calling" ? { ...current, status: "done" } : current)), 240000);
    return () => { clearInterval(tick); clearTimeout(poll); clearTimeout(stop); };
  }, [call.status, wsId]);

  const start = async () => {
    setError(""); setCall((current) => ({ status: "starting", seconds: 0, verified: current.verified }));
    try {
      const questions = (draft?.questions || []).map((question, index) => `${index + 1}. ${question}`).join("\n");
      const profile = {
        agent_name: agentName.trim(), business_name: business.trim(),
        business_details: agent?.profile?.business_details || [draft?.offer && `We sell: ${draft.offer}`, draft?.ideal_customer && `Our ideal customer: ${draft.ideal_customer}`].filter(Boolean).join("\n"),
        behaviour: agent?.profile?.behaviour || (questions ? `Be warm, brief and helpful. Ask these questions, one at a time:\n${questions}\nThen agree a next step with the lead.` : ""),
      };
      const base = `/workspaces/${wsId}/voice-agent`;
      let state = agent;
      if (!state?.active_type && state?.trial?.status === "available") state = (await api.post(`${base}/trial`, profile)).data;
      else if (state?.active_type) state = (await api.put(base, profile)).data;
      setAgent(state);
      if (!canCall(state)) throw new Error(state?.trial?.status === "expired" ? (state.trial.ended_by === "calls" ? `You’ve used all ${state.trial.calls_total} free AI calls. Choose a plan and connect your own voice agent to keep calling.` : "Your free trial has ended. Choose a plan and connect your own voice agent to place calls.") : "AI calls aren’t available on this workspace yet. You can finish setup and connect a voice agent in Settings.");
      const number = `${dial}${digits}`;
      if (!leadId.current) {
        const { data } = await api.post(`/workspaces/${wsId}/crm/leads`, { full_name: user?.name || "Test call", phone: number, trigger_ai_call: false });
        leadId.current = data.id;
        await api.patch(`/workspaces/${wsId}/crm/leads/${data.id}/test-lead`, { is_test_lead: true }).catch(() => {});
      }
      await api.post(`/workspaces/${wsId}/crm/leads/${leadId.current}/calls/outbound`, {});
      setCall((current) => ({ status: "calling", seconds: 0, verified: current.verified }));
    } catch (err) {
      setCall((current) => ({ status: "failed", seconds: 0, verified: current.verified }));
      setError(err.response ? errorText(err, "The call could not be placed.") : err.message || "The call could not be placed.");
    }
  };

  const live = call.status === "calling" || call.status === "starting";
  const name = agentName.trim() || "Your agent";
  const title = { idle: `${name} is ready to call you`, starting: `${name} is getting ready…`, calling: `${name} is calling you…`, done: call.verified ? `${name} finished the call` : "The call ended", failed: "The call didn’t go through" }[call.status];
  const pill = { idle: ["Ready", "idle"], starting: ["Starting", undefined], calling: ["Calling", undefined], done: [call.verified ? "Answered" : "Not answered", call.verified ? "done" : "idle"], failed: ["Failed", "failed"] }[call.status];
  // Say exactly what is missing instead of leaving a dead button.
  const missing = !agent ? (loadFailed ? "Your voice agent could not be loaded." : "Loading your voice agent…")
    : !agentName.trim() ? "Type the agent’s name."
    : !business.trim() ? "Type your business name."
    : !digits ? "Type your phone number."
    : !valid ? "That phone number looks too short or too long." : "";
  const verify = !valid ? null
    : call.verified ? ["ok", "✓ Number verified: you answered the test call."]
    : call.status === "done" ? ["warn", "Not verified yet: the call was not answered. Check the number and call again."]
    : call.status === "calling" ? ["wait", "Answer the call to verify this number."]
    : ["wait", "Not verified yet. We verify it by calling you: answer the call to confirm."];
  // No free-trial agent and no own agent: the test call cannot run, so the page says so calmly instead of failing.
  const noCalling = Boolean(agent) && !agent.active_type && !["available", "active"].includes(agent.trial?.status);
  const cardAction = () => { if (noCalling) return; if (!valid) phoneRef.current?.focus(); else if (!live && !missing) start(); };
  return <form className="qs-card" onSubmit={(event) => { event.preventDefault(); onDone(); }}>
    <Heading step={5} title="Hear your AI call a lead">Answer your phone and play the lead. It takes about a minute and also verifies your number.</Heading>
    <div className="qs-callgrid">
      <div className="qs-stack">
        <div className="qs-two">
          <Field label="Agent name" hint="The name your AI gives on the call."><input className="sm-input" type="text" maxLength={50} value={agentName} onChange={(event) => setAgentName(event.target.value)} /></Field>
          <Field label="Business name" hint="Your AI calls on behalf of this business."><input className="sm-input" type="text" maxLength={120} value={business} onChange={(event) => setBusiness(event.target.value)} /></Field>
        </div>
        <div className="sm-field"><label htmlFor="qs-phone">Your phone number</label>
          <span className="qs-phone"><select className="qs-select" aria-label="Country code" value={iso} onChange={(event) => { setIso(event.target.value); leadId.current = ""; setCall((current) => ({ ...current, verified: false })); }}>{COUNTRIES.map((country) => <option key={country.iso} value={country.iso}>{country.dial} {country.name}</option>)}</select>
            <input id="qs-phone" ref={phoneRef} className="sm-input" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" value={phone} onChange={(event) => { setPhone(event.target.value); leadId.current = ""; setCall((current) => ({ ...current, verified: false })); }} /></span>
          {verify && <p className="qs-verify" data-tone={verify[0]}>{verify[1]}</p>}
        </div>
        {noCalling ? <div className="qs-note" role="status"><b>The test call isn’t switched on for your account yet.</b>
          <span>Finish setup now. Your agent name, business and questions are saved, and you can hear the call later from AI crew.</span></div>
        : <button type="button" className="sm-pri qs-callbtn" onClick={start} disabled={live || Boolean(missing)}>{call.status === "starting" ? <><Loader2 size={16} className="sm-spin" />Starting…</> : call.status === "calling" ? "Calling you now…" : call.status === "done" || call.status === "failed" ? "Call me again" : "Call me now to verify"}</button>}
        {missing && !live && !noCalling && <p className="qs-help" role="status">{missing}{loadFailed && <> <button type="button" className="sm-link" onClick={() => setAttempt((count) => count + 1)}>Try again</button></>}</p>}
        {error && <p role="alert" className="sm-alert">{error}</p>}
        {!noCalling && <p className="qs-help">You’ll hear exactly what your leads hear: {name} introduces itself, calls as {business.trim() || "your business"} and asks your questions. It runs on the SalesMars free-trial agent, nothing to set up.{agent?.trial?.calls_total ? ` This call uses 1 of your ${agent.trial.calls_total} free AI calls.` : ""}</p>}
      </div>
      <button type="button" className="qs-callcard" data-live={call.status === "calling"} onClick={cardAction} disabled={live || noCalling} aria-label={valid ? `${title}. ${live ? "" : "Press to call"} ${maskPhone(dial, digits)}` : "Add your phone number"}>
        <svg width="96" height="96" viewBox="0 0 200 200" aria-hidden="true"><circle className="qs-ring" cx="100" cy="100" r="92" fill="none" stroke="#FF5A1F" strokeOpacity="0.35" strokeWidth="2" /><circle cx="100" cy="100" r="76" fill="none" stroke="#FF5A1F" strokeOpacity="0.6" strokeWidth="2" /><circle cx="100" cy="110" r="52" fill="#FF5A1F" /><rect x="68" y="92" width="64" height="34" rx="17" fill="#100806" /><circle cx="88" cy="108" r="5" fill="#F5F0E8" /><circle cx="112" cy="108" r="5" fill="#F5F0E8" /><rect x="40" y="98" width="12" height="26" rx="6" fill="#F5F0E8" /></svg>
        <span className="qs-call-title">{noCalling ? `${name} is saved` : title}</span>
        <span className="qs-call-meta">{noCalling ? "Test call available later" : valid ? maskPhone(dial, digits) : "Add your phone number"}{!noCalling && (call.status === "calling" || call.status === "done") ? ` · ${clock(call.seconds)}` : ""}</span>
        <span className="qs-pill" data-tone={noCalling ? "idle" : pill[1]}>{noCalling ? "Later" : pill[0]}</span>
      </button>
    </div>
    <div className="qs-footer"><button type="button" className="sm-sec" onClick={onBack}>Back</button><button type="submit" className="sm-pri">{call.verified || noCalling ? "Finish setup" : "Finish without a test call"}<Arrow /></button></div>
  </form>;
}

/** When a new lead gets its AI call, read from the workspace's own calling settings. Empty until they load. */
export function callTiming(settings) {
  if (!settings) return "";
  if (settings.call_mode === "scheduled") return "get an AI call at the time you set for each day";
  if (settings.call_mode !== "automatic") return "";
  const seconds = Number(settings.initial_delay_seconds) || 0;
  if (!seconds) return "get an AI call straight away";
  const amount = seconds < 60 ? [seconds, "second"] : seconds < 3600 ? [Math.round(seconds / 60), "minute"] : [Math.round(seconds / 360) / 10, "hour"];
  return `get an AI call about ${amount[0]} ${amount[1]}${amount[0] === 1 ? "" : "s"} after they arrive`;
}

/* -------------------------------------------------------------------- done */
function DoneStep({ wsId, user, onFinish }) {
  const [draft, setDraft] = useState(null);
  const [agent, setAgent] = useState(null);
  const [connected, setConnected] = useState(false);
  const [calling, setCalling] = useState(null);
  useEffect(() => {
    api.get(`/workspaces/${wsId}/crm/qualification/profiles`).then(({ data }) => setCalling(data?.calling_settings || {})).catch(() => setCalling({}));
    api.get(`/workspaces/${wsId}/onboarding/quick-start`).then(({ data }) => setDraft(data)).catch(() => setDraft({}));
    api.get(`/workspaces/${wsId}/voice-agent`).then(({ data }) => setAgent(data)).catch(() => {});
    api.get(`/workspaces/${wsId}/onboarding/checklist`).then(({ data }) => setConnected(Boolean(data.items?.find((item) => item.key === "lead_source")?.done))).catch(() => {});
  }, [wsId]);
  const source = SOURCES.find((option) => option.value === draft?.lead_source);
  const needsConnecting = source && source.value !== "manual" && !connected;
  const firstName = (user?.name || "").trim().split(" ")[0];
  const trial = agent?.trial;
  const calls = !agent ? ["AI CALLS", "…"]
    : agent.active_type === "master" && trial?.status === "active" ? ["FREE AI CALLS", `${trial.calls_left} left`]
    : agent.active_type === "dedicated" ? ["AI CALLS", "Your own agent"]
    : trial?.status === "available" ? ["FREE AI CALLS", `${trial.calls_total} left`]
    : trial?.status === "expired" ? ["FREE AI CALLS", "Trial ended"] : ["AI CALLS", "Not set up yet"];
  const sourceText = source?.short || "your lead source";
  // "Live" is said only when it is true: an agent that can call, and a way for leads to arrive.
  const voiceReady = Boolean(agent) && (agent.active_type === "dedicated" || (agent.active_type === "master" && trial?.status === "active"));
  const sourceReady = Boolean(source) && !needsConnecting;
  const live = voiceReady && sourceReady;
  const loading = !agent || !draft;
  const timing = callTiming(calling);
  const missing = [!voiceReady && "a voice agent", !sourceReady && (source ? `your ${sourceText} connection` : "a lead source")].filter(Boolean).join(" and ");
  const when = timing ? `will ${timing}` : "are not called automatically yet: choose when in AI crew";
  return <div className="qs-done">
    <span className="qs-done-mark" data-live={live || undefined}><SalesMarsMark size={44} /></span>
    <h1>{loading ? "Checking your set-up…" : live ? `You’re live${firstName ? `, ${firstName}` : ""}.` : `Almost there${firstName ? `, ${firstName}` : ""}.`}</h1>
    {!loading && <p className="qs-lead">{live ? (source.value === "manual" ? `Leads you add to the CRM ${when}.` : `New leads from ${sourceText} ${when}.`) : `Still missing: ${missing}. No lead is called until that is done.`}</p>}
    <ul className="qs-tiles">
      <li><p>LEAD SOURCE</p><p>{source?.short || "Not chosen yet"}</p></li>
      <li><p>QUESTIONS</p><p>{draft ? `${draft.questions?.length || 0} ready` : "…"}</p></li>
      <li><p>{calls[0]}</p><p>{calls[1]}</p></li>
    </ul>
    <div className="qs-done-actions">
      <button type="button" className="sm-pri" onClick={() => onFinish("")}>Open my dashboard</button>
      {!loading && !voiceReady && <button type="button" className="sm-sec" onClick={() => onFinish("/agents/voice")}>Set up the voice agent</button>}
    </div>
    {!loading && !sourceReady && <button type="button" className="sm-link qs-done-quiet" onClick={() => onFinish(source ? source.path : "/settings/sources/add")}>{source ? `Connect ${source.label} later` : "Choose a lead source"}</button>}
    <p className="qs-done-tip">Tip: add SalesMars to your phone’s home screen to approve things on the go.</p>
  </div>;
}

/* -------------------------------------------------------------------- page */
export default function Onboarding() {
  const nav = useNavigate();
  const { user, updateOnboarding, updateUser } = useAuth();
  const [state, setState] = useState(null);
  const [wsId, setWsId] = useState("");

  useEffect(() => {
    const previous = document.title;
    document.title = "SalesMars setup";
    return () => { document.title = previous; };
  }, []);

  useEffect(() => {
    api.get("/onboarding").then(({ data }) => {
      // Completed users reaching /welcome are setting up another workspace: start fresh.
      if (data.completed) { setState({ step: "company", role: data.role, heard_from: data.heard_from, work_start: data.work_start, timezone: data.timezone }); return; }
      // Later steps need the workspace created on "Your business"; confirm it still exists before showing them.
      if (!data.workspace_id) { setState(data); return; }
      api.get(`/workspaces/${data.workspace_id}`).then(() => setWsId(data.workspace_id)).catch(() => {}).finally(() => setState(data));
    }).catch(() => setState({ step: "company" }));
  }, []);

  const go = useCallback(async (next, workspaceId) => {
    setState((current) => ({ ...current, step: next }));
    window.scrollTo(0, 0);
    try { const { data } = await api.put("/onboarding/step", { step: next, workspace_id: workspaceId || wsId || undefined }); updateOnboarding(data); } catch { /* the step is also kept locally */ }
  }, [wsId, updateOnboarding]);

  const finish = useCallback(async (skipped, path = "") => {
    try { const { data } = await api.post("/onboarding/complete", { skipped }); updateOnboarding(data); } catch { /* the dashboard still opens */ }
    localStorage.setItem("arevei_onboarded", "1");
    nav(wsId ? `/app/w/${wsId}${path}` : "/app", { replace: true });
  }, [nav, wsId, updateOnboarding]);

  if (!state) return <div className="sm qs" style={{ alignItems: "center", justifyContent: "center" }}><Loader2 size={20} className="sm-spin" aria-label="Loading" /></div>;

  let step = LEGACY[state.step] || state.step;
  if (![...STEP_KEYS, "done"].includes(step) || !state.role) step = "company";
  if (["source", "call", "done"].includes(step) && !wsId) step = "business";
  const at = step === "done" ? STEPS.length : STEP_KEYS.indexOf(step);
  const merge = (data) => { setState((current) => ({ ...current, ...data, step: current.step })); updateOnboarding(data); };
  const onWorkspace = async (id) => {
    setWsId(id);
    await api.put("/onboarding/step", { step: "business", workspace_id: id }).then(({ data }) => updateOnboarding(data)).catch(() => {});
    applyDailyRun(id, state.work_start, state.timezone);
  };

  return <div className="sm qs">
    <header className="qs-header">
      <SalesMarsLogo />
      <ol className="qs-steps" aria-label="Setup steps">
        {STEPS.map(([key, label], index) => [
          index > 0 && <li key={`${key}-line`} className="qs-line" aria-hidden="true" />,
          <li key={key} className="qs-step" aria-current={index === at ? "step" : undefined} data-done={index < at}><span className="qs-num">{index < at ? "✓" : index + 1}</span><span className="l">{label}</span></li>,
        ])}
      </ol>
      {at > 0 && at < STEPS.length ? <button type="button" className="qs-skip" onClick={() => finish(true)}>Skip for now</button> : <span />}
    </header>
    <main className="qs-main" data-center={step === "done"}>
      {step === "company" && <CompanyStep state={state} wsId={wsId} onDone={(data) => { merge(data); go("about"); }} />}
      {step === "about" && <AboutStep state={state} user={user} onBack={() => go("company")} onDone={(data, name) => { merge(data); if (name) updateUser({ name }); go("business"); }} />}
      {step === "business" && <BusinessStep state={state} wsId={wsId} onWorkspace={onWorkspace} onBack={() => go("about")} onDone={() => go("source")} />}
      {step === "source" && <SourceStep wsId={wsId} onBack={() => go("business")} onDone={() => go("call")} />}
      {step === "call" && <CallStep wsId={wsId} user={user} zone={state.timezone || getAppTimezone()} onBack={() => go("source")} onDone={() => go("done")} />}
      {step === "done" && <DoneStep wsId={wsId} user={user} onFinish={(path) => finish(false, path)} />}
    </main>
  </div>;
}
