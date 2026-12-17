import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { DEFAULTS, FIELDS } from "../../components/DailyAiSettings";
import { getAppTimezone, systemTimezone } from "../../lib/timezone";
import "../../styles/salesmars.css";
import OwnerCallSetting from "../../components/OwnerCallSetting";
import "./Crew.css";
import { Card } from "../../components/Skeleton";

const APPROVAL = [["review", "I approve the plan first"], ["auto", "Run the plan automatically"]];
const MODES = [["auto", "Do it automatically"], ["approval", "Ask me first"], ["off", "Don’t"]];
const MEETING = [["owner_call", "Ask me by phone first (recommended)"], ["auto", "Book automatically"], ["app", "Ask me in the app only"]];
const MEETING_TEXT = {
  owner_call: "The AI phones you right after the call with the lead’s times and books the one you say yes to. No answer: one more call 15 minutes later, then it waits for you in the app and the email.",
  auto: "The first free time the lead suggested is booked at once and the lead is emailed. You are told and can change it.",
  app: "You get an email and an in-app request. Nothing is booked until you confirm.",
};
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const zones = (current) => [...new Set(["UTC", systemTimezone(), current, ...(Intl.supportedValuesOf?.("timeZone") || ["Asia/Kolkata", "Asia/Dubai", "Europe/London", "America/New_York"])].filter(Boolean))].sort();

// "Mon to Fri", "Mon, Wed, Sat": the chosen days in one short line.
const dayRange = (days) => { const list = [...days].sort(); if (!list.length) return "No days chosen"; const run = list.every((day, i) => i === 0 || day === list[i - 1] + 1);
  return run && list.length > 2 ? `${DAYS[list[0]]} to ${DAYS[list[list.length - 1]]}` : list.map((day) => DAYS[day]).join(", "); };

function Choice({ label, options, value, onChange }) {
  const on = (key) => value === key;
  return <div className="cw-choice"><span>{label}</span><span role="group" aria-label={label} className="cw-seg">{options.map(([key, text]) => <button key={key} type="button" aria-pressed={on(key)} onClick={() => onChange(key)}>{text}</button>)}</span></div>;
}

/** How much the AI does on its own: the daily run, approvals, limits and meeting hours. */
export default function Autonomy() {
  const { ws } = useOutletContext();
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);
  const [meta, setMeta] = useState({});
  const [calendar, setCalendar] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [planMode, setPlanMode] = useState("review");   // lead plans: "review" | "auto" | "off"
  const [planBusy, setPlanBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.get(`/workspaces/${ws.id}/ai-ops/settings`).then(({ data }) => {
      if (!live) return;
      const values = Object.fromEntries(FIELDS.map((key) => [key, data[key] ?? DEFAULTS[key]]));
      // A workspace that has never chosen a time starts from the viewer's own timezone.
      if (!data.configured) Object.assign(values, { timezone: getAppTimezone(), enabled: true });
      setForm(values); setSaved(data.configured ? values : null); setMeta(data); setPlanMode(data.lead_plans || "review");
    }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    api.get(`/workspaces/${ws.id}/ai-agents`).then(({ data }) => { if (live) setCalendar(data.channels?.calendar || {}); }).catch(() => {});
    return () => { live = false; };
  }, [ws.id]);

  const back = <Link className="cw-btn" data-size="lg" to={`/app/w/${ws.id}/agents`}>← AI crew</Link>;
  const head = (actions) => <header className="cw-head"><div><h1>How much the AI does on its own</h1><p>Daily run, approvals and limits for this workspace.</p></div><div className="cw-actions">{actions}</div></header>;
  if (!form) return <div className="sm cw">{head(back)}{error ? <p role="alert" className="sm-alert">{error}</p> : <div className="sk-stack" role="status" aria-label="Loading"><Card height={180} lines={4} /><Card height={220} lines={5} /></div>}</div>;

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const dirty = !saved || JSON.stringify(saved) !== JSON.stringify(form);
  const review = form.plan_approval === "review";
  // Saved at once, on its own: it must not wait for (or be changed by) the daily-run form.
  const runPlans = async (mode) => {
    setPlanBusy(true); setError("");
    try {
      const { data } = await api.put(`/workspaces/${ws.id}/lead-plans/settings`, { lead_plans: mode });
      setPlanMode(data.lead_plans);
      toast.success(data.lead_plans === "auto" ? "Lead plans now run on their own" : "Lead plans now wait for your approval");
    } catch (e) { setError(formatError(e.response?.data?.detail || e.message)); }
    finally { setPlanBusy(false); }
  };
  const save = async (event) => {
    event.preventDefault();
    setSaving(true); setError("");
    try {
      const body = { ...form, max_calls_per_day: Number(form.max_calls_per_day), max_emails_per_day: Number(form.max_emails_per_day), meeting_duration_minutes: Number(form.meeting_duration_minutes) };
      const { data } = await api.put(`/workspaces/${ws.id}/ai-ops/settings`, body);
      const values = Object.fromEntries(FIELDS.map((key) => [key, data[key] ?? body[key]]));
      setForm(values); setSaved(values); setMeta(data);
      toast.success(values.enabled ? "Daily AI run saved" : "Daily AI run switched off");
    } catch (e) { setError(formatError(e.response?.data?.detail || e.message)); }
    finally { setSaving(false); }
  };

  return <form className="sm cw" onSubmit={save}>
    {head(<>{back}<button type="submit" className="cw-btn" data-kind="primary" data-size="lg" disabled={saving || !dirty || !form.meeting_days.length}>{saving ? "Saving…" : "Save changes"}</button></>)}
    {error && <p role="alert" className="sm-alert">{error}</p>}
    <div className="cw-split">
      <div className="cw-col">
        <section className="cw-card"><div className="cw-card-head"><h2>What the AI may do on its own</h2></div>
          <Choice label="Approving the daily plan" options={APPROVAL} value={form.plan_approval} onChange={(value) => set("plan_approval", value)} />
          <Choice label="AI calls to leads" options={MODES} value={form.calls} onChange={(value) => set("calls", value)} />
          <Choice label="Emails to leads and customers" options={MODES} value={form.lead_emails} onChange={(value) => set("lead_emails", value)} />
          <Choice label="When a lead asks for a meeting" options={MEETING} value={form.meeting_mode === "admin_first" ? "app" : form.meeting_mode} onChange={(value) => set("meeting_mode", value)} />
          <p className="cw-small" style={{ marginTop: 6 }} data-testid="meeting-mode-text">{MEETING_TEXT[form.meeting_mode] || MEETING_TEXT.owner_call}{form.meeting_mode === "owner_call" ? " Add your phone number under “Lead plans and approvals” below." : ""}</p>
          {review && <p className="cw-small" style={{ marginTop: 12 }}>You approve the whole plan with one click. That one approval covers calls and emails set to “Do it automatically” or “Ask me first”; “Don’t” keeps them out of the plan.</p>}
        </section>
        <section className="cw-card" data-testid="lead-plan-auto"><div className="cw-card-head"><h2>Lead journey</h2></div>
          <label className="cw-toggle-row">Run lead plans on their own
            <input className="cw-check" type="checkbox" aria-label="Run lead plans on their own" checked={planMode === "auto"} disabled={planBusy || planMode === "off"}
              onChange={(event) => runPlans(event.target.checked ? "auto" : "review")} /></label>
          <p className="cw-small" style={{ margin: "6px 0 0" }}>{planMode === "auto"
            ? "On. After each call the AI writes the next steps for that lead and carries them out by itself: real calls and emails go out to leads without a click from you."
            : planMode === "off" ? "Lead plans are switched off below, so nothing is written after a call. Choose another option under “Lead plans and approvals” to use this."
              : "Off. After each call the AI writes the next steps for that lead and waits. Nothing is called or emailed until you approve that plan."}</p>
          {planMode !== "off" && <p className="cw-small" style={{ margin: "6px 0 0" }}>If you switch this on, real calls and emails go out without a click. Your daily limits, calling hours and any channel set to “Don’t” above still apply. This does not depend on the daily run.</p>}
        </section>
        <OwnerCallSetting key={planMode} wsId={ws.id} onChanged={(data) => setPlanMode(data.lead_plans)} />
        <section className="cw-card"><div className="cw-card-head"><h2>Limits</h2></div>
          <div className="cw-g3"><label className="cw-label">Most AI calls per day<input className="cw-input" type="number" min="0" max="200" required value={form.max_calls_per_day} onChange={(event) => set("max_calls_per_day", event.target.value)} /></label>
            <label className="cw-label">Most emails per day<input className="cw-input" type="number" min="0" max="500" required value={form.max_emails_per_day} onChange={(event) => set("max_emails_per_day", event.target.value)} /></label>
            <label className="cw-label">Meeting length (minutes)<input className="cw-input" type="number" min="10" max="240" step="5" required value={form.meeting_duration_minutes} onChange={(event) => set("meeting_duration_minutes", event.target.value)} /></label></div>
        </section>
      </div>
      <div className="cw-col">
        <section className="cw-card"><div className="cw-card-head"><h2>Daily run</h2></div>
          <label className="cw-toggle-row">Run the AI every day<input className="cw-check" type="checkbox" checked={form.enabled} onChange={(event) => set("enabled", event.target.checked)} /></label>
          <p className="cw-small" style={{ margin: "6px 0 14px" }}>Switch off to stop the daily plan: the follow-up steps and strategy it writes each morning. Necessary work (below) keeps running.</p>
          <div className="cw-form"><div className="cw-g2" data-tight><label className="cw-label">Run at<input className="cw-input" type="time" required value={form.run_time} onChange={(event) => set("run_time", event.target.value)} /></label>
            <label className="cw-label">Timezone<select className="cw-input" value={form.timezone} onChange={(event) => set("timezone", event.target.value)}>{zones(form.timezone).map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}</select></label></div>
            <label className="cw-label">Send the daily plan to<input className="cw-input" type="email" value={form.report_email} placeholder={meta.report_email_default || "you@company.com"} onChange={(event) => set("report_email", event.target.value)} /></label>
            <p className="cw-small">Leave blank to use {meta.report_email_default || "the workspace owner’s email"}. Replies from leads also come here.{form.enabled && meta.next_run_at && !dirty ? ` Next run: ${new Date(meta.next_run_at).toLocaleString(undefined, { timeZone: form.timezone, dateStyle: "medium", timeStyle: "short" })}.` : ""}</p></div>
          <p style={{ margin: "14px 0 0" }}><Link className="cw-link-strong" to={`/app/w/${ws.id}/daily-plan`}>Open today’s plan →</Link></p>
        </section>
        {meta.necessary?.length > 0 && <section className="cw-card" data-testid="necessary-work"><div className="cw-card-head"><h2>Always on</h2></div>
          <p className="cw-small" style={{ margin: "0 0 10px" }}>Necessary work runs by itself, with or without the daily run and plan approvals.</p>
          <ul className="cw-small" style={{ margin: 0, paddingLeft: 18 }}>{meta.necessary.map((item) => <li key={item}>{item}</li>)}</ul>
          <p className="cw-small" style={{ margin: "10px 0 0" }}>Limits that still apply: your calling hours, the most tries set in the calling workflow (up to 10 when the lead asked for a callback), do-not-call and do-not-email, your plan’s call allowance and the daily email limit. A step held by a limit waits for the next window; it is never dropped.</p>
        </section>}
        <section className="cw-card"><div className="cw-card-head"><h2>Meetings</h2></div>
          <p className="cw-voice-name" style={{ marginBottom: 12 }}>{dayRange(form.meeting_days)} · {form.meeting_hours.start} to {form.meeting_hours.end}</p>
          <div className="cw-form"><div className="cw-label">Meeting days<div className="cw-days">{DAYS.map((label, day) => <button key={label} type="button" aria-pressed={form.meeting_days.includes(day)}
            onClick={() => set("meeting_days", form.meeting_days.includes(day) ? form.meeting_days.filter((item) => item !== day) : [...form.meeting_days, day].sort())}>{label}</button>)}</div></div>
            <div className="cw-g2" data-tight><label className="cw-label">Meetings from<input className="cw-input" type="time" required value={form.meeting_hours.start} onChange={(event) => set("meeting_hours", { ...form.meeting_hours, start: event.target.value })} /></label>
              <label className="cw-label">until<input className="cw-input" type="time" required value={form.meeting_hours.end} onChange={(event) => set("meeting_hours", { ...form.meeting_hours, end: event.target.value })} /></label></div>
            {calendar && <p className="cw-small">{calendar.connected ? `Calendar connected: ${calendar.provider === "calendly" ? "Calendly booking link" : "Google Calendar"}.` : "No calendar connected."} Without one, your availability isn’t checked.</p>}</div>
        </section>
      </div>
    </div>
  </form>;
}
