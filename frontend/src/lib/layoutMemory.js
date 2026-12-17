import { useLayoutEffect, useRef } from "react";

// How tall a card was the last time it showed, per workspace, kept in this browser.
// Cards whose content arrives later (set-up list, alerts, insights) reserve that height while they load,
// so the page under them does not jump. A card that showed nothing last time reserves nothing.
const PREFIX = "salesmars_h_";

export function recallHeight(key) {
  try { return Number(localStorage.getItem(PREFIX + key)) || 0; } catch { return 0; }
}

export function rememberHeight(key, height) {
  try {
    if (height > 0) localStorage.setItem(PREFIX + key, String(Math.round(height)));
    else localStorage.removeItem(PREFIX + key);
  } catch { /* Private mode: nothing is remembered. */ }
}

/** Ref for the loaded card: its height is saved after every render. Pass ready=false while it is still loading. */
export function useRememberHeight(key, ready) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!ready) return;
    rememberHeight(key, ref.current ? ref.current.offsetHeight : 0);
  });
  return ref;
}
