import { formatDate, formatTime, appDate, zonedInput, inputToUtc, dayBounds, getAppTimezone } from "../lib/timezone";
import { useCallback, useEffect, useState } from "react";
import api, { formatError } from "../lib/api";
import { currentDevice, enablePush } from "../lib/pushNotifications";
import "./LeadTabs.css";

export function localDate(value = new Date()) {
  return appDate(value);
}
function calendarDate(value) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
const localTime = (value) => zonedInput(value);
const blank = () => ({ title: "", note: "", due_at: localTime(Date.now() + 3600000) });
const dateLabel = (value) => formatDate(value instanceof Date ? inputToUtc(`${calendarDate(value)}T12:00`) : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value) ? inputToUtc(value.slice(0, 16)) : value, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const timeLabel = (value) => {
  const zone = getAppTimezone();
  if (zone === "Asia/Kolkata" || zone === "Asia/Calcutta") {
    return `${formatTime(value, { hour: "numeric", minute: "2-digit" })} IST`;
  }
  return formatTime(value, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
};
const calendarDays = (month) => {
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  start.setDate(start.getDate() - start.getDay());
  return Array.from({ length: 42 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index));
};

export default function CrmReminders({ wsId, leadId, onOpenLead, apiBase, notifications = true }) {
  const [day, setDay] = useState(localDate);
  const [month, setMonth] = useState(() => new Date(`${appDate().slice(0, 7)}-01T12:00:00`));
  const [view, setView] = useState(leadId ? "all" : "day");
  const [status, setStatus] = useState(leadId ? "all" : "pending");
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState(blank);
  const [editing, setEditing] = useState(null);
  const [outcomes, setOutcomes] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [notificationStatus, setNotificationStatus] = useState(null);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const base = apiBase || `/workspaces/${wsId}/crm`;
  const today = localDate();
  const chooseDay = (value) => { setDay(value); setMonth(new Date(`${value}T00:00:00`)); setView("day"); setPage(0); };
  const enableNotifications = async () => {
    setNotificationBusy(true);
    setError("");
    try {
      if (notificationStatus?.configured === false) {
        if (typeof Notification === "undefined") throw new Error("Notifications are unavailable in this browser.");
        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error("Notifications are blocked in your browser settings.");
        setNotificationStatus({ supported: true, configured: false, enabled: true, localOnly: true });
      } else {
        await enablePush(wsId);
        setNotificationStatus(await currentDevice(wsId));
      }
      window.dispatchEvent(new Event("arevei:reminder-notifications-enabled"));
    } catch (failure) {
      setError(formatError(failure.response?.data?.detail || failure.message));
    } finally { setNotificationBusy(false); }
  };
  useEffect(() => {
    if (!notifications) return undefined;
    let live = true;
    const refresh = () => currentDevice(wsId)
      .then((value) => { if (live) setNotificationStatus(value); })
      .catch(() => { if (live) setNotificationStatus({ supported: false, configured: false, enabled: false }); });
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("arevei:push-changed", refresh);
    return () => { live = false; window.removeEventListener("focus", refresh); window.removeEventListener("arevei:push-changed", refresh); };
  }, [wsId, notifications]);
  useEffect(() => {
    let live = true;
    const params = { status, offset: page * 50, limit: 50 };
    if (leadId) params.lead_id = leadId;
    if (view === "overdue") params.overdue = true;
    if (view === "day") {
      if (!day) { setError("Choose a date"); setLoading(false); return; }
      Object.assign(params, dayBounds(day));
    }
    setLoading(true); setError("");
    api.get(`${base}/reminders`, { params }).then(({ data }) => { if (live) { setItems(data.items); setTotal(data.total); } }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [base, leadId, day, view, status, page, revision]);
  const update = useCallback(async (id, payload) => {
    setBusy(true); setError("");
    try { await api.patch(`${base}/reminders/${id}`, payload); setRevision((v) => v + 1); window.dispatchEvent(new Event("arevei:follow-up-changed")); return true; }
    catch (e) { setError(formatError(e.response?.data?.detail || e.message)); return false; }
    finally { setBusy(false); }
  }, [base]);
  const save = async (event) => {
    event.preventDefault();
    let payload;
    try { payload = { ...draft, due_at: inputToUtc(draft.due_at) }; }
    catch (error) { setError(error.message); return; }
    if (editing) { if (await update(editing, payload)) { if (!leadId) chooseDay(localDate(new Date(payload.due_at))); setEditing(null); setDraft(blank()); } return; }
    setBusy(true); setError("");
    try { await api.post(`${base}/leads/${leadId}/reminders`, payload); if (!leadId) chooseDay(localDate(new Date(payload.due_at))); setDraft(blank()); setRevision((v) => v + 1); window.dispatchEvent(new Event("arevei:follow-up-changed")); }
    catch (e) { setError(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(false); }
  };
  return <section className="lt-stack" aria-label="Lead follow-ups">
    <div><h3>{leadId ? "Lead follow-ups" : "Follow-up planner"}</h3><p className="lt-sub">Plan who to contact and record the result. Due times use {getAppTimezone()}. No automatic calls or messages are sent.</p></div>
    <div className="lx-card" aria-label="Follow-up calendar">
      <div className="lt-row lt-between"><div><h4>{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h4><p className="lt-sub">Selected: {dateLabel(`${day}T12:00:00`)}</p></div><div className="lt-row"><button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="ld-btn">‹</button><button type="button" onClick={() => chooseDay(localDate())} className="ld-btn">Today</button><button type="button" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="ld-btn">›</button></div></div>
      <div><div className="lt-cal-names">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => <span key={name}>{name}</span>)}</div>
        <div className="lt-cal">{calendarDays(month).map((date) => { const key = calendarDate(date); const selected = key === day; const isToday = key === today; return <button key={key} type="button" aria-label={dateLabel(date)} aria-current={isToday ? "date" : undefined} aria-pressed={selected} data-out={date.getMonth() !== month.getMonth() || undefined} onClick={() => chooseDay(key)}>{date.getDate()}</button>; })}</div></div>
    </div>
    {notifications && <div className="ld-box lt-row">
      <b>Follow-up notifications</b>
      {notificationStatus?.enabled ? <span className="lt-ok">{notificationStatus.localOnly ? "Browser alerts enabled" : "Enabled on this device"}</span> : notificationStatus?.supported === false ? <span className="lt-sub">Unavailable in this browser</span> : <button type="button" disabled={notificationBusy || !notificationStatus} onClick={enableNotifications} className="ld-btn">{notificationBusy ? "Enabling…" : notificationStatus?.configured === false ? "Enable browser alerts" : "Enable notifications"}</button>}
      <span className="lt-sub">{notificationStatus?.localOnly || notificationStatus?.configured === false ? "Local browser alerts require this workspace to remain open." : "Alerts are delivered for this workspace even when the installed app is closed."}</span>
    </div>}
    {(leadId || editing) && <form onSubmit={save} className="lx-card">
      <h4>{editing ? "Edit follow-up" : "Plan a follow-up"}</h4>
      <label className="sm-field">What needs to happen?<input required maxLength={200} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Call about the site visit" className="sm-input" /></label>
      <label className="sm-field">Follow-up date and time (your timezone)<input required type="datetime-local" value={draft.due_at} onChange={(e) => setDraft({ ...draft, due_at: e.target.value })} className="sm-input" /></label>
      <label className="sm-field">What to discuss or share<textarea maxLength={4000} rows={2} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="Share the brochure and confirm their budget…" className="sm-input lt-area" /></label>
      <div className="lt-row"><button type="submit" disabled={busy} className="ld-btn" data-kind="primary">{busy ? "Saving…" : editing ? "Save changes" : "Add follow-up"}</button>{editing && <button type="button" onClick={() => { setEditing(null); setDraft(blank()); }} className="ld-btn">Cancel edit</button>}</div>
    </form>}
    <div className="lt-filters">
      <select aria-label="Follow-up view" value={view} onChange={(e) => { setView(e.target.value); setPage(0); }} className="sm-input"><option value="day">By date</option><option value="overdue">Overdue</option><option value="all">All dates</option></select>
      {view === "day" && <input aria-label="Follow-up date" type="date" value={day} onChange={(e) => { if (e.target.value) chooseDay(e.target.value); }} className="sm-input" />}
      <select aria-label="Follow-up status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} className="sm-input"><option value="pending">Pending</option><option value="done">Completed</option><option value="cancelled">Cancelled</option><option value="all">All statuses</option></select>
      <button type="button" onClick={() => setRevision((v) => v + 1)} className="ld-btn">Refresh</button>
    </div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {loading ? <p role="status" className="ld-muted">Loading follow-ups…</p> : !error && <>
      {!items.length && <p className="lt-empty">No follow-ups match this view.{!leadId && " Use Follow up on a lead in Records or Pipeline to add one."}</p>}
      {items.map((item) => <article key={item.id} className="lx-card">
        <div className="lt-item-head"><strong>{item.title}</strong><div><p className={item.status === "pending" && new Date(item.scheduled_time) < new Date() ? "lt-warn" : undefined}><b>Due {timeLabel(item.scheduled_time)}</b></p><p className="lt-sub">{dateLabel(item.scheduled_time)} | {item.status === "done" ? "Completed" : item.status}</p></div></div>
        <div className="lt-row"><button type="button" disabled={!item.lead_available || !onOpenLead} onClick={() => onOpenLead(item.lead_id)} className="lt-link-btn">{item.lead_name}</button>{item.lead_phone && <span className="lt-sub">{item.lead_phone}</span>}{!item.lead_available && <span className="lt-sub">Lead unavailable or trashed</span>}</div>
        {item.objective && <p className="lt-note-body">{item.objective}</p>}
        {item.outcome && <p className="lt-outcome"><strong>Outcome:</strong> {item.outcome}</p>}
        {item.status === "pending" && <label className="sm-field">What happened?<input value={outcomes[item.id] || ""} maxLength={1000} onChange={(e) => setOutcomes((current) => ({ ...current, [item.id]: e.target.value }))} placeholder="Record the lead’s response before completing" className="sm-input" /></label>}
        <div className="lt-row">{item.status === "pending" ? <><button type="button" disabled={busy || !outcomes[item.id]?.trim()} onClick={() => update(item.id, { status: "done", outcome: outcomes[item.id].trim() })} className="ld-btn" data-kind="primary">Complete follow-up</button><button type="button" disabled={busy} onClick={() => { setEditing(item.id); setDraft({ title: item.title, note: item.objective || "", due_at: localTime(item.scheduled_time) }); }} className="ld-btn">Edit / reschedule</button><button type="button" disabled={busy} onClick={() => update(item.id, { status: "cancelled" })} className="ld-btn">Cancel follow-up</button></> : <button type="button" disabled={busy} onClick={() => update(item.id, { status: "pending" })} className="ld-btn">Reopen</button>}</div>
      </article>)}
      <div className="lt-row lt-between lt-sub"><span>{total} follow-ups</span><div className="lt-row"><button type="button" className="ld-btn" disabled={!page} onClick={() => setPage((v) => v - 1)}>Previous</button><button type="button" className="ld-btn" disabled={(page + 1) * 50 >= total} onClick={() => setPage((v) => v + 1)}>Next</button></div></div>
    </>}
  </section>;
}
