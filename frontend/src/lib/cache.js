import api from "./api";

// What each screen last showed, kept in memory for this tab only.
// A screen that is opened again shows this at once and replaces it when the fresh answer arrives,
// so going back to Leads or Home does not start from an empty page.
// Nothing here outlives a reload, a sign-out, or any change the person makes: every successful
// save, and every change the AI Manager makes, empties it.
const STALE_FOR_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 150;
const store = new Map();
// Off under test, so one test never shows another test's data; cache.test.js switches it on for itself.
let enabled = process.env.NODE_ENV !== "test";
export function setCacheEnabled(value) { enabled = Boolean(value); store.clear(); }

let epoch = 0;   // goes up on every change, so an answer asked for before a save is never remembered after it

export function clearCache() { store.clear(); epoch += 1; }

if (typeof window !== "undefined") {
  window.addEventListener("arevei:api-changed", clearCache);
  window.addEventListener("arevei:manager-changed", clearCache);
  window.addEventListener("storage", (event) => { if (event.key === "arevei_token") clearCache(); });
}

function keyOf(url, config) {
  let token = "";
  try { token = localStorage.getItem("arevei_token") || ""; } catch { token = ""; }
  return `${token.slice(-24)}|${url}|${JSON.stringify(config?.params || null)}`;
}

/** The last answer for this request, if this tab still holds one. */
export function peekCached(url, config) {
  if (!enabled) return undefined;
  const hit = store.get(keyOf(url, config));
  return hit && Date.now() - hit.at < STALE_FOR_MS ? hit.data : undefined;
}

/**
 * GET with the last answer shown first.
 * `apply(data)` is called at once with the remembered answer (when there is one) and again with the fresh one.
 * Resolves with the fresh data; rejects like api.get when the request fails.
 */
export async function cachedGet(url, config, apply) {
  const key = keyOf(url, config);
  const remembered = peekCached(url, config);
  if (remembered !== undefined) apply?.(remembered, true);
  const asked = epoch;
  const { data } = await (config === undefined ? api.get(url) : api.get(url, config));
  if (enabled && asked === epoch) {
    if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value);
    store.set(key, { data, at: Date.now() });
  }
  apply?.(data, false);
  return data;
}
