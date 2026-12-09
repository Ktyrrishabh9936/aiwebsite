import api, { API } from "../../lib/api";

// The site's own API routes (Next.js app/api/**) now live on our backend under /api/site/*.
// Each call returns the same JSON the Next route returned, including error bodies ({ ok: false, error }).
async function send(request) {
  try {
    const res = await request;
    return { ok: true, status: res.status, data: res.data };
  } catch (e) {
    if (e.response) return { ok: false, status: e.response.status, data: e.response.data || {} };
    throw e; // network failure
  }
}

export const startDemo = (body) => send(api.post("/site/demo/start", body));
export const demoStatus = (id) => send(api.get("/site/demo/status", { params: { id } }));
export const setupRequest = (body) => send(api.post("/site/setup-request", body));

/** Sent with navigator.sendBeacon when the visitor leaves the demo. A text/plain body needs no CORS preflight. */
export function sendDemoActivity(payload) {
  const url = `${API}/site/demo/activity`;
  const body = JSON.stringify(payload);
  if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: "text/plain;charset=UTF-8" }))) return;
  fetch(url, { method: "POST", body, keepalive: true, headers: { "Content-Type": "text/plain;charset=UTF-8" } }).catch(() => {});
}
