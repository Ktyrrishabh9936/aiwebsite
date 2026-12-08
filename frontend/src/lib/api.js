import axios from "axios";
import { getAppTimezone } from "./timezone";

const backendUrl = (process.env.REACT_APP_BACKEND_URL || "").replace(/\/+$/, "");
const API = `${backendUrl}/api`;

const api = axios.create({ baseURL: API });

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("arevei_token");
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  cfg.headers["X-App-Timezone"] = getAppTimezone();
  return cfg;
});

// Any successful change tells the screen cache (lib/cache.js) that what it holds may be out of date.
api.interceptors.response.use((response) => {
  const method = (response.config?.method || "get").toLowerCase();
  if (method !== "get" && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("arevei:api-changed", { detail: { url: response.config?.url || "" } }));
  }
  return response;
});

// Two parts of the screen often ask for the same thing at the same moment (the shell and the page, or two cards).
// The second ask joins the first request instead of sending another one.
const inFlight = new Map();
const plainGet = api.get.bind(api);
api.get = (url, config) => {
  if (config?.signal || config?.cancelToken || (config?.responseType && config.responseType !== "json")) return plainGet(url, config);
  let key;
  try { key = `${localStorage.getItem("arevei_token") || ""}|${url}|${JSON.stringify(config?.params || null)}|${JSON.stringify(config?.headers || null)}`; }
  catch { return plainGet(url, config); }
  const running = inFlight.get(key);
  if (running) return running;
  const request = plainGet(url, config).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
};

export function formatError(detail) {
  if (detail == null) return "Something went wrong.";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail))
    return detail.map((e) => (e?.msg ? e.msg : JSON.stringify(e))).join(" ");
  if (detail?.msg) return detail.msg;
  return String(detail);
}

export { API };
export default api;
