import { useEffect, useRef } from "react";

// While something is in progress: ask soon, then less and less often.
export const BUSY_STEPS = [3000, 5000, 10000, 30000, 60000];

/**
 * Refreshes data without wasting requests (every request is a paid server call).
 *
 * - `busy`: something is in progress (a call ringing, a plan being made): refresh on a backoff
 *   (3s, 5s, 10s, 30s, then every minute) that starts again each time `busy` turns on.
 * - Otherwise refresh only every `idleMs` (null: never on a timer).
 * - Never while the tab is hidden; on coming back, refresh at once if the data is older than `staleMs`.
 * - `events`: window events that mean the data changed (refresh at once).
 *
 * `load` is not called on mount; the page loads its own data first.
 */
export default function useLiveRefresh(load, { busy = false, steps = BUSY_STEPS, idleMs = null, staleMs = 60000, events = [], enabled = true } = {}) {
  const loadRef = useRef(load);
  loadRef.current = load;
  const eventKey = events.join(",");
  const stepKey = steps.join(",");
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    let step = 0;
    let last = Date.now();
    let live = true;
    const delays = stepKey.split(",").map(Number);
    const next = () => (busy ? delays[Math.min(step, delays.length - 1)] : idleMs);
    const schedule = () => {
      clearTimeout(timer);
      const wait = next();
      if (!live || wait == null || document.hidden) return;
      timer = setTimeout(run, wait);
    };
    const run = async () => {
      if (!live) return;
      if (document.hidden) { timer = null; return; }
      last = Date.now();
      step += 1;
      try { await loadRef.current(); } catch { /* the page shows its own error */ }
      schedule();
    };
    const visible = () => {
      if (document.hidden) { clearTimeout(timer); return; }
      if (Date.now() - last > (busy ? 0 : staleMs)) run(); else schedule();
    };
    const changed = () => { step = 0; run(); };
    const names = eventKey ? eventKey.split(",") : [];
    document.addEventListener("visibilitychange", visible);
    names.forEach((name) => window.addEventListener(name, changed));
    schedule();
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
      names.forEach((name) => window.removeEventListener(name, changed));
    };
  }, [busy, idleMs, staleMs, eventKey, stepKey, enabled]);
}
