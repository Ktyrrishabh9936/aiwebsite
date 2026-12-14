import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { Building2, PackageOpen } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import SettingsNav from "../../components/SettingsNav";
import Modal from "../../components/Modal";

// What each business type adds to the workspace. Both can be on; turning one off hides its page and keeps its data.
export const BUSINESS_TYPES = [
  { key: "real_estate", name: "Real Estate", icon: Building2, page: "Properties", to: "properties",
    adds: ["Properties in the sidebar: projects, towers and units with price and availability", "A lead’s deal can be linked to a unit, and the unit is marked sold when the deal is won"] },
  { key: "agency", name: "Agency", icon: PackageOpen, page: "Projects", to: "products-services",
    adds: ["Projects in the sidebar: the services and products you sell, with price and stock", "A lead’s deal can be linked to a product or service, and its stock goes down when the lead becomes a customer"] },
];

/** Settings › Workspace: which business this workspace runs, Real Estate, Agency or both. */
export function BusinessType({ ws, busy, onSave }) {
  // The same defaults as the server: no saved choice means Real Estate.
  const on = (key) => (key === "real_estate" ? ws.modules?.real_estate !== false : ws.modules?.agency === true);
  const none = !BUSINESS_TYPES.some((type) => on(type.key));
  return <section className="st-card st-biz" aria-labelledby="st-biz-title">
    <div className="st-biz-head"><div><h2 id="st-biz-title">Business type</h2><p className="st-muted">Choose what this workspace sells. The sidebar and a lead’s deal follow it. Both can be on.</p></div></div>
    <div className="st-biz-grid">{BUSINESS_TYPES.map(({ key, name, icon: Icon, page, to, adds }) => {
      const active = on(key);
      return <article key={key} className="st-biz-card" data-on={active || undefined} data-testid={`business-${key}`}>
        <div className="st-biz-top"><span className="st-biz-icon" aria-hidden="true"><Icon size={20} /></span><h3>{name}</h3>
          <button type="button" role="switch" aria-checked={active} aria-label={`${name} ${active ? "on" : "off"}`} className="st-switch" disabled={busy === key}
            onClick={() => onSave(key, { modules: { real_estate: on("real_estate"), agency: on("agency"), [key]: !active } }, `${name} turned ${active ? "off" : "on"}`)}><span /></button></div>
        <ul>{adds.map((line) => <li key={line}>{line}</li>)}</ul>
        <div className="st-biz-foot">{active ? <><span className="st-on">On</span><Link to={`/app/w/${ws.id}/${to}`}>Open {page} →</Link></> : <span className="st-muted">Off · its page is hidden, nothing is deleted</span>}</div>
      </article>; })}</div>
    {none && <p className="st-muted st-biz-note">Neither is on, so the sidebar shows Products & services. Turn on the one that fits your business.</p>}
  </section>;
}
const CURRENCIES = ["INR", "USD", "GBP", "EUR", "AED", "AUD", "CAD", "SGD"];
const host = (url) => String(url || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");

export default function Workspaces() {
  const { ws, setWs, refresh } = useOutletContext();
  const navigate = useNavigate();
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState("");
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  useEffect(() => { api.get("/workspaces").then(({ data }) => setList(data || [])).catch(() => setList([])); }, []);

  const save = async (key, body, message) => {
    setBusy(key);
    try { const { data } = await api.patch(`/workspaces/${ws.id}`, body); setWs(data); toast.success(message); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(""); }
  };
  const retrain = async () => {
    if (!window.confirm("Read the website again and rebuild the business brain? Your own edits to the brain may be replaced.")) return;
    setBusy("brain");
    try { await api.post(`/workspaces/${ws.id}/rebrain`); await refresh(); toast.success("Reading the website. The business brain updates in a few minutes."); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(""); }
  };
  const create = async (event) => {
    event.preventDefault();
    setBusy("new");
    try { const { data } = await api.post("/workspaces", { website_url: url, model_id: ws.model_id }); toast.success("Workspace created. Your AI Manager is reading the website."); navigate(`/app/w/${data.id}`); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); setBusy(""); }
  };
  const shared = (item) => item.access_role && item.access_role !== "owner";
  const duplicate = async (item) => {
    if (!window.confirm(`Make a copy of ${item.name}? Its settings, pipeline, templates, business brain, questions and AI agents are copied. Leads, calls, payments, team access and voice accounts are not.`)) return;
    setBusy(`copy-${item.id}`);
    try { const { data } = await api.post(`/workspaces/${item.id}/duplicate`); toast.success(`${data.name} is ready. Connect its lead sources and voice account next.`); navigate(`/app/w/${data.id}`); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); setBusy(""); }
  };
  const sources = (item) => (item.lead_sources || []).map((name) => ({ website: "website form" }[name] || name)).map((name, index) => (index ? name : name[0].toUpperCase() + name.slice(1))).join(" + ");
  const about = (item) => shared(item) ? `Shared with you by ${item.shared_by || "the workspace owner"}` : [host(item.website_url), sources(item)].filter(Boolean).join(" · ") || "No lead source connected yet";
  const leads = (item) => item.lead_count == null ? "" : `${Number(item.lead_count).toLocaleString("en-IN")} ${item.lead_count === 1 ? "lead" : "leads"}`;

  return <div className="sm st">
    <SettingsNav ws={ws} current="workspace" title="Workspaces" subtitle="Each workspace is one campaign." actions={<button type="button" className="st-btn" data-kind="primary" onClick={() => setAdding(true)}>+ New workspace</button>} />
    <div className="st-banner"><b>One workspace runs one campaign</b> with its own AI agent, questions and lead sources. To run a different campaign, add a workspace — or duplicate one to copy its setup.</div>
    {adding && <Modal as="form" bodyClassName="st" title="New workspace" subtitle="One workspace runs one campaign." onClose={() => setAdding(false)} locked={busy === "new"} onSubmit={create}
      footer={<><button type="button" className="st-btn" onClick={() => setAdding(false)}>Cancel</button><button type="submit" className="st-btn" data-kind="primary" disabled={busy === "new" || !url.trim()}>{busy === "new" ? "Creating…" : "Create workspace"}</button></>}>
      <label className="sm-field">Website<input className="sm-input" required value={url} onChange={(event) => setUrl(event.target.value)} placeholder="yourcompany.com" /></label>
      <p className="st-muted">Paste a website URL; we train its business brain.</p></Modal>}
    <BusinessType ws={ws} busy={busy} onSave={save} />
    <div className="st-two">
      <section className="st-card st-form"><h2 style={{ margin: 0 }}>Workspace currency and brain</h2>
        <label className="sm-field">Currency<select className="sm-input" value={ws.currency || "INR"} disabled={busy === "currency"} onChange={(event) => save("currency", { currency: event.target.value }, "Currency updated")}>
          {[...new Set([ws.currency || "INR", ...CURRENCIES])].map((code) => <option key={code} value={code}>{code}</option>)}</select></label>
        <p className="st-muted">{ws.website_url ? <>The business brain was trained from <b style={{ color: "var(--sm-warm-ivory)" }}>{host(ws.website_url)}</b>.</> : "This workspace has no website yet."}{ws.brain_status === "building" ? " It is being rebuilt now." : ""}</p>
        <button type="button" className="st-btn" disabled={busy === "brain" || ws.brain_status === "building" || !ws.website_url} onClick={retrain}>Re-train from website</button></section>
    </div>
    <div className="st-grid">
      {(list || []).map((item) => <article key={item.id} className="st-card st-ws" data-current={item.id === ws.id || undefined}><div className="st-ws-head"><h2>{item.name}</h2>{item.id === ws.id ? <span className="st-tag">Current</span> : shared(item) ? <span className="st-tag" data-tone="shared">Shared</span> : null}</div>
        <p>{about(item)}</p>{leads(item) && <p className="st-ws-count">{leads(item)}</p>}
        <div className="st-actions"><button type="button" className="st-btn" disabled={item.id === ws.id} onClick={() => navigate(`/app/w/${item.id}`)}>Open</button>
          {!shared(item) && <button type="button" className="st-btn" disabled={Boolean(busy)} onClick={() => duplicate(item)}>{busy === `copy-${item.id}` ? "Copying…" : "Duplicate"}</button>}</div></article>)}
      <button type="button" className="st-new" onClick={() => setAdding(true)}>+ New workspace<span>Paste a website URL; we train its business brain</span></button>
    </div>
  </div>;
}
