import { useEffect, useState } from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { Building2, Loader2, PackageOpen } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import SettingsNav from "../../components/SettingsNav";
import Modal from "../../components/Modal";

// The two modules, as on the earlier Settings page: install one, or both; deactivating hides it and keeps its data.
export const BUSINESS_TYPES = [
  { key: "real_estate", name: "Real Estate", icon: Building2, text: "Property inventory linked to CRM opportunities and completed sales." },
  { key: "agency", name: "Agency", icon: PackageOpen, text: "Products and services linked to CRM opportunities and product stock." },
];

/** Settings › Workspace › Workspace modules: the earlier module cards, in the SalesMars look. */
export function BusinessType({ ws, busy, onSave }) {
  // The same defaults as the server: no saved choice means Real Estate.
  const on = (key) => (key === "real_estate" ? ws.modules?.real_estate !== false : ws.modules?.agency === true);
  return <section className="st-card st-biz" aria-labelledby="st-biz-title">
    <h2 id="st-biz-title">Workspace modules</h2>
    <p className="st-muted">Install the sales tools this workspace needs. Deactivating a module hides it and keeps its existing data.</p>
    <div className="st-biz-grid">{BUSINESS_TYPES.map(({ key, name, icon: Icon, text }) => {
      const active = on(key);
      return <article key={key} className="st-biz-card" data-on={active || undefined} data-testid={`business-${key}`}>
        <span className="st-biz-icon" aria-hidden="true"><Icon size={16} /></span>
        <div className="st-biz-body">
          <div className="st-biz-top"><h3>{name}</h3><span className="st-biz-state">{active ? "Active" : "Not installed"}</span></div>
          <p>{text}</p>
          <button type="button" className="st-btn" data-kind={active ? undefined : "primary"} disabled={busy === key}
            onClick={() => onSave(key, { modules: { real_estate: on("real_estate"), agency: on("agency"), [key]: !active } }, `${name} ${active ? "deactivated" : "activated"}`)}>
            {busy === key && <Loader2 size={14} className="sm-spin" aria-hidden="true" />}{active ? "Deactivate" : "Install & activate"}</button>
        </div>
      </article>; })}</div>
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
  const [site, setSite] = useState(null);   // { item, url, retrain } while the Edit website window is open
  const loadList = () => api.get("/workspaces").then(({ data }) => setList(data || [])).catch(() => setList([]));
  useEffect(() => { loadList(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The Business brain page links here with ?edit=website to open the Edit website window straight away.
  const [params, setParams] = useSearchParams();
  useEffect(() => { if (params.get("edit") === "website") { editSite(ws); setParams({}, { replace: true }); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const editSite = (item) => setSite({ item, url: item.website_url || "", retrain: true });
  const saveSite = async (event) => {
    event.preventDefault();
    const { item, retrain: rebuild } = site;
    setBusy("site");
    try {
      const { data } = await api.patch(`/workspaces/${item.id}`, { website_url: site.url.trim() });
      if (rebuild) await api.post(`/workspaces/${item.id}/rebrain`);
      if (item.id === ws.id) { setWs(data); if (rebuild) await refresh(); }
      await loadList();
      setSite(null);
      toast.success(rebuild ? "Website updated. The business brain is reading the new website; it updates in a few minutes." : "Website updated.");
    } catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(""); }
  };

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
    {site && <Modal as="form" bodyClassName="st" title="Edit website" subtitle={site.item.name} onClose={() => setSite(null)} locked={busy === "site"} onSubmit={saveSite}
      footer={<><button type="button" className="st-btn" onClick={() => setSite(null)} disabled={busy === "site"}>Cancel</button><button type="submit" className="st-btn" data-kind="primary" disabled={busy === "site" || !site.url.trim() || (site.url.trim() === (site.item.website_url || "") && !site.retrain)}>{busy === "site" ? <><Loader2 size={14} className="sm-spin" aria-hidden="true" />Checking the website…</> : "Save website"}</button></>}>
      <label className="sm-field">Website<input className="sm-input" required autoFocus type="text" inputMode="url" value={site.url} onChange={(event) => setSite({ ...site, url: event.target.value })} placeholder="yourcompany.com" /></label>
      <p className="st-muted">We open the link once to check it works before saving.</p>
      <label className="st-check"><input type="checkbox" checked={site.retrain} onChange={(event) => setSite({ ...site, retrain: event.target.checked })} /> Re-train the business brain from this website now</label>
    </Modal>}
    <BusinessType ws={ws} busy={busy} onSave={save} />
    <div className="st-two">
      <section className="st-card st-form"><h2 style={{ margin: 0 }}>Workspace currency and brain</h2>
        <label className="sm-field">Currency<select className="sm-input" value={ws.currency || "INR"} disabled={busy === "currency"} onChange={(event) => save("currency", { currency: event.target.value }, "Currency updated")}>
          {[...new Set([ws.currency || "INR", ...CURRENCIES])].map((code) => <option key={code} value={code}>{code}</option>)}</select></label>
        <p className="st-muted st-site">{ws.website_url ? <span>The business brain was trained from <b style={{ color: "var(--sm-warm-ivory)" }}>{host(ws.website_url)}</b>.</span> : "This workspace has no website yet."}{ws.brain_status === "building" ? " It is being rebuilt now." : ""}</p>
        <div className="st-actions"><button type="button" className="st-btn" onClick={() => editSite(ws)} disabled={Boolean(busy)}>{ws.website_url ? "Edit website" : "Add website"}</button>
          <button type="button" className="st-btn" disabled={busy === "brain" || ws.brain_status === "building" || !ws.website_url} onClick={retrain}>Re-train from website</button></div></section>
    </div>
    <div className="st-grid">
      {(list || []).map((item) => <article key={item.id} className="st-card st-ws" data-current={item.id === ws.id || undefined}><div className="st-ws-head"><h2>{item.name}</h2>{item.id === ws.id ? <span className="st-tag">Current</span> : shared(item) ? <span className="st-tag" data-tone="shared">Shared</span> : null}</div>
        <p>{about(item)}</p>{leads(item) && <p className="st-ws-count">{leads(item)}</p>}
        <div className="st-actions"><button type="button" className="st-btn" disabled={item.id === ws.id} onClick={() => navigate(`/app/w/${item.id}`)}>Open</button>
          {!shared(item) && <button type="button" className="st-btn" disabled={Boolean(busy)} onClick={() => editSite(item)}>Edit website</button>}
          {!shared(item) && <button type="button" className="st-btn" disabled={Boolean(busy)} onClick={() => duplicate(item)}>{busy === `copy-${item.id}` ? "Copying…" : "Duplicate"}</button>}</div></article>)}
      <button type="button" className="st-new" onClick={() => setAdding(true)}>+ New workspace<span>Paste a website URL; we train its business brain</span></button>
    </div>
  </div>;
}
