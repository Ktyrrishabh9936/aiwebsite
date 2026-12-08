import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cachedGet } from "../lib/cache";
import "../styles/salesmars.css";
import "./SetupStatus.css";

const LABEL = { blocking: "AI calls are off", warning: "Needs attention", setup: "Set up", optional: "Optional" };
const hiddenKey = (wsId) => `salesmars_setup_hidden_${wsId}`;

function readHidden(wsId) {
  try { return JSON.parse(sessionStorage.getItem(hiddenKey(wsId)) || "[]"); } catch { return []; }
}

/**
 * The strip at the top of every page: what is not set up yet, and the page that fixes it.
 * Items that stop AI calls cannot be hidden; the others can be hidden until the browser tab closes.
 */
export default function SetupStatus({ wsId, path }) {
  const [items, setItems] = useState([]);
  const [hidden, setHidden] = useState(() => readHidden(wsId));
  const [open, setOpen] = useState(false);
  const loadedAt = useRef(0);

  const load = useCallback(() => {
    loadedAt.current = Date.now();
    cachedGet(`/workspaces/${wsId}/setup-status`, undefined, (data) => setItems(data.items || [])).catch(() => {});
  }, [wsId]);
  useEffect(() => { setItems([]); setHidden(readHidden(wsId)); setOpen(false); load(); }, [wsId, load]);
  // Setting something up happens on another page: check again after moving, at most every 15 seconds.
  useEffect(() => { setOpen(false); if (Date.now() - loadedAt.current > 15000) load(); }, [path, load]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) load(); }, 120000);
    window.addEventListener("arevei:manager-changed", load);
    return () => { clearInterval(timer); window.removeEventListener("arevei:manager-changed", load); };
  }, [load]);

  const hide = (key) => {
    const next = [...new Set([...hidden, key])];
    setHidden(next);
    try { sessionStorage.setItem(hiddenKey(wsId), JSON.stringify(next)); } catch { /* Hidden for this page view only. */ }
  };
  const shown = items.filter((item) => !item.dismissible || !hidden.includes(item.key));
  if (shown.length === 0) return null;
  const [first, ...rest] = shown;

  return <section className="sm su" data-level={first.level} aria-label="Setup status" data-testid="setup-status">
    <div className="su-bar">
      <span className="su-tag">{LABEL[first.level]}</span>
      <p className="su-text"><b>{first.title}</b> <span>{first.how}</span></p>
      <div className="su-actions">
        <Link className="su-btn" to={first.href}>{first.action}</Link>
        {rest.length > 0 && <button type="button" className="su-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : `${rest.length} more`}</button>}
        {rest.length === 0 && first.dismissible && <button type="button" className="su-more" onClick={() => hide(first.key)}>Hide</button>}
      </div>
    </div>
    {open && <ul className="su-list">{shown.map((item) => <li key={item.key} data-level={item.level}>
      <span className="su-dot" aria-hidden="true" />
      <p><b>{item.title}</b><span>{item.how}</span></p>
      <div className="su-actions"><Link className="su-btn" to={item.href}>{item.action}</Link>
        {item.dismissible ? <button type="button" className="su-more" onClick={() => hide(item.key)}>Hide</button> : <span className="su-fixed">Stays until fixed</span>}</div>
    </li>)}</ul>}
  </section>;
}
