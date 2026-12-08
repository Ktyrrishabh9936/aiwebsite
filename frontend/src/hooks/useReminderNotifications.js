import { formatTime } from "../lib/timezone";
import { useEffect } from "react";
import api from "../lib/api";
import { currentDevice, pushSupported } from "../lib/pushNotifications";

// How often the open app re-reads today's follow-ups. Between reads, local timers fire the alerts.
export const REFRESH_MS = 10 * 60 * 1000;
// Whether this device gets server push changes rarely: ask the server at most this often.
const PUSH_CHECK_MS = 30 * 60 * 1000;

/** Local midnight to midnight: the same address all day, so the browser can reuse its CORS check. */
export function dayWindow(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start); end.setDate(end.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

/**
 * Browser alerts for follow-ups due today, for owners whose device has no server push.
 * One read of today's pending follow-ups every 10 minutes (and when a follow-up changes or the
 * tab comes back), never while the tab is hidden; each alert fires from a local timer at its time.
 */
export default function useReminderNotifications(wsId, navigate) {
  useEffect(() => {
    if (!wsId || typeof window === "undefined" || typeof Notification === "undefined") return undefined;
    let active = true;
    let loading = false;
    let lastLoad = 0;
    let push = { checked: 0, enabled: false };
    let timers = [];
    const storageKey = `arevei_reminder_notifications_${wsId}`;
    const clearTimers = () => { timers.forEach((timer) => window.clearTimeout(timer)); timers = []; };

    const notify = (item) => {
      const notified = JSON.parse(localStorage.getItem(storageKey) || "{}");
      if (notified[item.id] === item.scheduled_time) return;
      const dueAt = new Date(item.scheduled_time);
      const notification = new Notification(`Follow-up: ${item.title}`, {
        body: `${item.lead_name || "Lead"} · Due ${formatTime(dueAt, { hour: "numeric", minute: "2-digit" })}`,
        tag: `crm-reminder-${wsId}-${item.id}`,
      });
      notification.onclick = () => { window.focus(); navigate(`/app/w/${wsId}/follow-ups`); notification.close(); };
      notified[item.id] = item.scheduled_time;
      localStorage.setItem(storageKey, JSON.stringify(notified));
    };

    const load = async (force = false) => {
      if (!active || loading || document.hidden || Notification.permission !== "granted") return;
      if (!force && Date.now() - lastLoad < 60 * 1000) return;
      loading = true;
      try {
        // Server push owns notifications on subscribed devices, including while open.
        if (pushSupported() && Date.now() - push.checked > PUSH_CHECK_MS) push = { checked: Date.now(), enabled: Boolean((await currentDevice(wsId)).enabled) };
        if (push.enabled) { clearTimers(); lastLoad = Date.now(); return; }
        const { data } = await api.get(`/workspaces/${wsId}/crm/reminders`, { params: { status: "pending", ...dayWindow(), offset: 0, limit: 100 } });
        if (!active) return;
        lastLoad = Date.now();
        clearTimers();
        const now = Date.now();
        for (const item of data.items || []) {
          const due = new Date(item.scheduled_time).getTime();
          if (Number.isNaN(due)) continue;
          // Due in the last 2 minutes: alert now. Later today: a timer. Older: already missed, no alert.
          if (due <= now) { if (now - due <= 2 * 60 * 1000) notify(item); }
          else timers.push(window.setTimeout(() => active && notify(item), due - now));
        }
      } catch {
        // A temporary failure is retried on the next refresh.
      } finally {
        loading = false;
      }
    };

    const refresh = () => load(true);
    const onVisible = () => { if (!document.hidden) load(); };
    const enabled = () => { push.checked = 0; load(true); };
    const timer = window.setInterval(() => load(true), REFRESH_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("arevei:follow-up-changed", refresh);
    window.addEventListener("arevei:reminder-notifications-enabled", enabled);
    load(true);
    return () => {
      active = false;
      clearTimers();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("arevei:follow-up-changed", refresh);
      window.removeEventListener("arevei:reminder-notifications-enabled", enabled);
    };
  }, [wsId, navigate]);
}
