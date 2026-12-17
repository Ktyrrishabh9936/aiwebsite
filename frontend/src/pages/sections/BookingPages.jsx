import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { formatDateTime } from "../../lib/timezone";
import Modal from "../../components/Modal";
import { apiBase } from "../../components/landingForms/InstallPanel";
import "./LeadSources.css";
import { Rows, Card } from "../../components/Skeleton";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DURATIONS = [15, 20, 30, 45, 60, 90, 120];
const ACCENTS = ["#FF5A1F", "#4f46e5", "#0057a8", "#0ea5e9", "#059669", "#d97706", "#db2777", "#111827"];
const STATUS_TONE = { confirmed: "ok", cancelled: "", proposed: "warn" };

const zones = () => { try { return Intl.supportedValuesOf("timeZone"); } catch { return ["Asia/Kolkata", "UTC"]; } };
export const bookingUrl = (key) => `${window.location.origin}/book/${key}`;

function Copy({ title, text, code }) {
  const copy = async () => { try { await navigator.clipboard.writeText(code); toast.success("Copied to clipboard"); } catch { toast.error("Select the text and copy it"); } };
  return <div className="ls-code"><div className="ls-code-head"><p>{title}</p><button type="button" className="st-btn" onClick={copy}>Copy</button></div><p>{text}</p><pre><code>{code}</code></pre></div>;
}

/** Share link and the two ways to put the booking page on a website. */
function GetCode({ page, onClose, onRotate }) {
  const url = bookingUrl(page.page_key);
  const script = `<!-- SalesMars meeting booking: ${page.name} -->\n<div data-salesmars-booking="${page.page_key}"></div>\n<script src="${apiBase()}/embed/booking.js" async></script>`;
  const iframe = `<iframe src="${url}?embed=1" title="${page.name.replaceAll('"', "&quot;")}" loading="lazy"\n  style="width:100%;min-height:640px;border:0"></iframe>`;
  return <Modal title={`Put “${page.name}” on your website`} subtitle="Visitors pick a date and a free time; each booking becomes a lead with a confirmed meeting." size="lg" onClose={onClose}
    footer={<button type="button" className="st-btn" data-kind="primary" onClick={onClose}>Done</button>}>
    {page.status !== "active" && <p className="ls-notice" data-tone="warn">This page is paused, so visitors see “Bookings are paused”. Switch it on to take bookings.</p>}
    <div className="ls-code"><div className="ls-code-head"><p>Share as a link</p><span>
      <button type="button" className="st-btn" onClick={async () => { try { await navigator.clipboard.writeText(url); toast.success("Link copied"); } catch { toast.error("Select the link and copy it"); } }}>Copy link</button>
      <a className="st-btn" href={url} target="_blank" rel="noreferrer">Open</a></span></div>
      <p>Send it in email, WhatsApp, your email signature or ads. UTM tags in the link are saved on the lead.</p><p className="ls-url">{url}</p></div>
    <Copy title="Embed with a script (recommended)" text="Paste where the calendar should appear. The frame grows to fit and passes on the page's UTM tags." code={script} />
    <Copy title="Embed with an iframe" text="For site builders that do not allow scripts." code={iframe} />
    <div className="ls-key"><div><p>Page key</p><p>{page.page_key}</p></div><button type="button" className="st-btn" onClick={onRotate}>Change key</button></div>
    <p className="st-muted">Changing the key breaks the old link and embeds straight away.</p>
  </Modal>;
}

function Bookings({ wsId, page, onClose }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    api.get(`/workspaces/${wsId}/booking-pages/${page.id}/bookings`).then(({ data }) => setRows(data.items || [])).catch(() => setRows([]));
  }, [wsId, page.id]);
  return <Modal title={`Bookings · ${page.name}`} size="lg" onClose={onClose} footer={<button type="button" className="st-btn" onClick={onClose}>Close</button>}>
    {!rows ? <div className="sk-stack" role="status" aria-label="Loading"><Rows count={3} rowHeight={52} avatar={false} /></div> : !rows.length ? <div className="ls-empty">No bookings yet. Share the link or put the page on your website.</div>
      : <div className="st-scroll"><table className="ls-table">
        <thead><tr><th scope="col">Meeting</th><th scope="col">Who</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <td>{formatDateTime(row.start)}<span>{row.duration_minutes} min{row.meeting_link ? " · video link sent" : ""}</span>{row.calendar_error && <span className="ls-req">{row.calendar_error}</span>}</td>
          <td>{row.lead_name}<span>{[row.lead_phone, row.lead_email].filter(Boolean).join(" · ")}</span>{row.topic && <span>{row.topic}</span>}</td>
          <td><span className="st-pill" data-tone={STATUS_TONE[row.status] || undefined} style={{ display: "inline-flex", textTransform: "capitalize" }}>{row.status}</span></td>
          <td><Link to={`/app/w/${wsId}/leads/${row.lead_id}`}>Open lead</Link></td>
        </tr>)}</tbody></table></div>}
  </Modal>;
}

const blank = (timezone) => ({ name: "", duration_minutes: 30, days: [0, 1, 2, 3, 4], hours: { start: "10:00", end: "18:00" }, buffer_minutes: 0, min_notice_hours: 4,
  max_days_ahead: 30, timezone, questions: { email_required: false, note_enabled: true, note_label: "What would you like to discuss?", custom: [] },
  appearance: { title: "Book a meeting", description: "Pick a day and time that suits you. You will get a confirmation by email.", accent: "#FF5A1F", theme: "light" },
  defaults: { source_label: "Meeting booking", tags: [], trigger_ai_call: false }, status: "active" });

function Editor({ wsId, page, defaultZone, onClose, onSaved }) {
  const [draft, setDraft] = useState(() => (page ? JSON.parse(JSON.stringify(page)) : blank(defaultZone)));
  const [saving, setSaving] = useState(false);
  const [tags, setTags] = useState((page?.defaults?.tags || []).join(", "));
  const set = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const setIn = (group, patch) => setDraft((current) => ({ ...current, [group]: { ...current[group], ...patch } }));
  const custom = draft.questions.custom || [];
  const setCustom = (list) => setIn("questions", { custom: list });
  const save = async () => {
    if (!draft.name.trim()) { toast.error("Give the page a name"); return; }
    setSaving(true);
    const body = { ...draft, defaults: { ...draft.defaults, tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean) } };
    delete body.id; delete body.page_key; delete body.stats; delete body.workspace_id; delete body.created_at; delete body.updated_at;
    try {
      const { data } = page ? await api.patch(`/workspaces/${wsId}/booking-pages/${page.id}`, body) : await api.post(`/workspaces/${wsId}/booking-pages`, body);
      toast.success(page ? "Booking page saved" : "Booking page created"); onSaved(data);
    } catch (err) { toast.error(formatError(err.response?.data?.detail)); }
    finally { setSaving(false); }
  };
  const number = (key, label, min, max, hint) => <label className="ls-field">{label}
    <input className="sm-input" type="number" min={min} max={max} value={draft[key]} onChange={(event) => set({ [key]: Number(event.target.value) })} />
    {hint && <span className="ls-text">{hint}</span>}</label>;

  return <Modal title={page ? `Edit “${page.name}”` : "New booking page"} size="lg" onClose={onClose} locked={saving}
    footer={<><button type="button" className="st-btn" onClick={onClose} disabled={saving}>Cancel</button>
      <button type="button" className="st-btn" data-kind="primary" onClick={save} disabled={saving}>{saving ? "Saving…" : page ? "Save" : "Create page"}</button></>}>
    <label className="ls-field">Page name<input className="sm-input" value={draft.name} onChange={(event) => set({ name: event.target.value })} placeholder="e.g. 30-minute intro call" maxLength={80} /></label>

    <h3 className="ls-sub-head">When people can book</h3>
    <label className="ls-field">Meeting length
      <select className="sm-input" value={draft.duration_minutes} onChange={(event) => set({ duration_minutes: Number(event.target.value) })}>{DURATIONS.map((value) => <option key={value} value={value}>{value} minutes</option>)}</select></label>
    <div className="ls-field">Days
      <div className="ls-domains" role="group" aria-label="Days">{DAYS.map((name, index) => {
        const on = draft.days.includes(index);
        return <button key={name} type="button" className="st-pill" data-tone={on ? "ok" : undefined} aria-pressed={on} style={{ cursor: "pointer" }}
          onClick={() => set({ days: on ? draft.days.filter((day) => day !== index) : [...draft.days, index].sort() })}>{name}</button>;
      })}</div></div>
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
      <label className="ls-field">From<input className="sm-input" type="time" value={draft.hours.start} onChange={(event) => setIn("hours", { start: event.target.value })} /></label>
      <label className="ls-field">Until<input className="sm-input" type="time" value={draft.hours.end} onChange={(event) => setIn("hours", { end: event.target.value })} /></label>
    </div>
    <label className="ls-field">Timezone of these hours
      <select className="sm-input" value={draft.timezone} onChange={(event) => set({ timezone: event.target.value })}>{zones().map((name) => <option key={name} value={name}>{name}</option>)}</select>
      <span className="ls-text">Visitors see the times in their own timezone.</span></label>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
      {number("buffer_minutes", "Break between meetings (min)", 0, 120)}
      {number("min_notice_hours", "Minimum notice (hours)", 0, 336)}
      {number("max_days_ahead", "Bookable days ahead", 1, 90)}
    </div>

    <h3 className="ls-sub-head">What visitors fill in</h3>
    <p className="ls-text">Name and phone number are always asked (the phone number is how the lead is matched and called).</p>
    <label className="ls-field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" checked={draft.questions.email_required} onChange={(event) => setIn("questions", { email_required: event.target.checked })} /> Email is required (otherwise optional)</label>
    <label className="ls-field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" checked={draft.questions.note_enabled} onChange={(event) => setIn("questions", { note_enabled: event.target.checked })} /> Ask what they want to discuss</label>
    {draft.questions.note_enabled && <label className="ls-field">Question text<input className="sm-input" value={draft.questions.note_label} onChange={(event) => setIn("questions", { note_label: event.target.value })} maxLength={120} /></label>}
    {custom.map((item, index) => <div key={index} style={{ display: "grid", gridTemplateColumns: "1fr auto auto auto", gap: 8, alignItems: "center" }}>
      <input className="sm-input" aria-label={`Question ${index + 1}`} value={item.label} maxLength={120} placeholder="e.g. Company size" onChange={(event) => setCustom(custom.map((row, i) => (i === index ? { ...row, label: event.target.value } : row)))} />
      <select className="sm-input" aria-label="Answer type" value={item.type || "short"} onChange={(event) => setCustom(custom.map((row, i) => (i === index ? { ...row, type: event.target.value } : row)))}><option value="short">Short answer</option><option value="long">Long answer</option></select>
      <label style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={Boolean(item.required)} onChange={(event) => setCustom(custom.map((row, i) => (i === index ? { ...row, required: event.target.checked } : row)))} /> Required</label>
      <button type="button" className="st-btn" onClick={() => setCustom(custom.filter((_, i) => i !== index))}>Remove</button>
    </div>)}
    {custom.length < 5 && <button type="button" className="st-btn" style={{ alignSelf: "flex-start" }} onClick={() => setCustom([...custom, { label: "", type: "short", required: false }])}>Add a question</button>}

    <h3 className="ls-sub-head">Look</h3>
    <label className="ls-field">Heading<input className="sm-input" value={draft.appearance.title} maxLength={80} onChange={(event) => setIn("appearance", { title: event.target.value })} /></label>
    <label className="ls-field">Short description<textarea className="sm-input" rows={2} value={draft.appearance.description} maxLength={300} onChange={(event) => setIn("appearance", { description: event.target.value })} /></label>
    <div className="ls-field">Colour<div className="ls-domains">{ACCENTS.map((color) => <button key={color} type="button" aria-label={`Colour ${color}`} aria-pressed={draft.appearance.accent === color}
      onClick={() => setIn("appearance", { accent: color })} style={{ width: 28, height: 28, borderRadius: "50%", background: color, border: draft.appearance.accent === color ? "3px solid var(--sm-text, #fff)" : "1px solid transparent", cursor: "pointer" }} />)}</div></div>
    <label className="ls-field">Background
      <select className="sm-input" value={draft.appearance.theme} onChange={(event) => setIn("appearance", { theme: event.target.value })}><option value="light">Light</option><option value="dark">Dark</option></select></label>

    <h3 className="ls-sub-head">New leads from this page</h3>
    <label className="ls-field">Source shown on the lead<input className="sm-input" value={draft.defaults.source_label} maxLength={60} onChange={(event) => setIn("defaults", { source_label: event.target.value })} /></label>
    <label className="ls-field">Tags (comma separated)<input className="sm-input" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="e.g. Website, Demo" /></label>
    <label className="ls-field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" checked={draft.defaults.trigger_ai_call} onChange={(event) => setIn("defaults", { trigger_ai_call: event.target.checked })} /> Also give new leads the AI qualification call before the meeting</label>
  </Modal>;
}

/** Settings › Lead sources › Meeting booking: booking pages, their code and their bookings. */
export default function BookingPages() {
  const { ws } = useOutletContext();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);     // null | "new" | page
  const [code, setCode] = useState(null);
  const [list, setList] = useState(null);
  const load = useCallback(() => {
    api.get(`/workspaces/${ws.id}/booking-pages`).then(({ data: body }) => setData(body)).catch(() => setData({ items: [], calendar_connected: false }));
  }, [ws.id]);
  useEffect(() => { load(); }, [load]);
  const defaultZone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return "Asia/Kolkata"; } })();

  const toggle = async (page) => {
    try { await api.patch(`/workspaces/${ws.id}/booking-pages/${page.id}`, { status: page.status === "active" ? "paused" : "active" }); load(); }
    catch (err) { toast.error(formatError(err.response?.data?.detail)); }
  };
  const remove = async (page) => {
    if (!window.confirm(`Delete “${page.name}”? Its link and embeds stop working. Meetings already booked stay.`)) return;
    try { await api.delete(`/workspaces/${ws.id}/booking-pages/${page.id}`); load(); } catch (err) { toast.error(formatError(err.response?.data?.detail)); }
  };
  const rotate = async (page) => {
    if (!window.confirm("Change the key? The current link and embeds stop working straight away.")) return;
    try { const { data: next } = await api.post(`/workspaces/${ws.id}/booking-pages/${page.id}/rotate-key`); setCode(next); load(); }
    catch (err) { toast.error(formatError(err.response?.data?.detail)); }
  };

  if (!data) return <div className="sk-stack" role="status" aria-label="Loading"><Card height={120} lines={2} /><Card height={220} lines={4} /></div>;
  return <div>
    {data.calendar_connected
      ? <p className="ls-notice" data-tone="ok">Google Calendar is connected: busy times in your calendar are hidden from visitors, and each booking gets a calendar event with a Google Meet link.</p>
      : <p className="ls-notice" data-tone="warn">Google Calendar is not connected, so free times come only from the hours you set here and from meetings already in SalesMars, and no video link is created. Connect it in Settings › Voice & channels.</p>}
    <div className="st-head" style={{ marginTop: 12 }}><h2 style={{ fontSize: 16 }}>Booking pages</h2>
      <button type="button" className="st-btn" data-kind="primary" onClick={() => setEditing("new")}>New booking page</button></div>
    {!data.items.length ? <div className="ls-empty" style={{ marginTop: 12 }}>No booking page yet. Create one, then share its link or put it on your website.</div>
      : <ul className="ls-srcs" aria-label="Booking pages">{data.items.map((page) => <li key={page.id} className="ls-src">
        <div className="ls-src-main">
          <p className="ls-src-name">{page.name}<span className="st-pill" data-tone={page.status === "active" ? "ok" : "warn"}>{page.status === "active" ? "Taking bookings" : "Paused"}</span></p>
          <p>{page.duration_minutes} min · {page.days.map((day) => DAYS[day]).join(", ")} · {page.hours.start}–{page.hours.end} ({page.timezone})</p>
          <p className="ls-src-facts">{page.stats?.bookings || 0} booking{page.stats?.bookings === 1 ? "" : "s"}{page.stats?.last_booking_at ? ` · last ${formatDateTime(page.stats.last_booking_at)}` : ""}</p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button type="button" className="st-btn" data-kind="primary" onClick={() => setCode(page)}>Get link & code</button>
          <button type="button" className="st-btn" onClick={() => setList(page)}>Bookings</button>
          <button type="button" className="st-btn" onClick={() => setEditing(page)}>Edit</button>
          <button type="button" className="st-btn" onClick={() => toggle(page)}>{page.status === "active" ? "Pause" : "Switch on"}</button>
          <button type="button" className="st-btn" onClick={() => remove(page)}>Delete</button>
        </div>
      </li>)}</ul>}
    {editing && <Editor wsId={ws.id} page={editing === "new" ? null : editing} defaultZone={defaultZone} onClose={() => setEditing(null)}
      onSaved={(saved) => { const created = editing === "new"; setEditing(null); load(); if (created) setCode(saved); }} />}
    {code && <GetCode page={code} onClose={() => setCode(null)} onRotate={() => rotate(code)} />}
    {list && <Bookings wsId={ws.id} page={list} onClose={() => setList(null)} />}
  </div>;
}
