import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import SettingsNav, { canManage } from "../../components/SettingsNav";
import AIUsageDashboard from "../../components/AIUsageDashboard";
import BillingDashboard from "../../components/BillingDashboard";

export default function SettingsDeveloper() {
  const { ws, setWs, refresh } = useOutletContext();
  const { user } = useAuth();
  const [origins, setOrigins] = useState("");
  const [busy, setBusy] = useState("");
  const [usage, setUsage] = useState(false);
  useEffect(() => { setOrigins((ws.allowed_blog_origins || []).join("\n")); }, [ws.allowed_blog_origins]);

  const run = async (key, request, message) => {
    setBusy(key);
    try { const { data } = await request(); setWs?.(data); await refresh?.(); toast.success(message); }
    catch (error) { toast.error(formatError(error.response?.data?.detail || error.message)); }
    finally { setBusy(""); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(ws.public_key || ""); toast.success("Key copied"); } catch { toast.error("Select the key and copy it."); }
  };
  const rotate = () => {
    if (window.confirm("Rotate the publishable blog key? Websites using the old key will stop loading your blog list.")) run("rotate", () => api.post(`/workspaces/${ws.id}/public-key/rotate`), "Key rotated");
  };
  const saveOrigins = (event) => {
    event.preventDefault();
    run("origins", () => api.patch(`/workspaces/${ws.id}`, { allowed_blog_origins: origins.split(/\r?\n|,/).map((origin) => origin.trim()).filter(Boolean) }), "Allowed websites saved");
  };

  return <div className="sm st">
    <SettingsNav ws={ws} current="developer" />
    <div className="st-two">
      <section className="st-card"><h2>Publishable blog key</h2>
        <p className="st-muted" style={{ marginBottom: 12 }}>Safe to use in a website’s front end. It can only read published blog posts; it cannot create, edit, publish or delete anything.</p>
        <div className="st-actions" style={{ flexWrap: "nowrap" }}><code className="st-code">{ws.public_key}</code><button type="button" className="st-btn" onClick={copy}>Copy</button>
          <button type="button" className="st-btn" disabled={busy === "rotate"} onClick={rotate}>{busy === "rotate" ? "Rotating…" : "Rotate"}</button></div></section>
      <form className="st-card st-form" onSubmit={saveOrigins}><h2 style={{ margin: 0 }}>Allowed websites</h2>
        <label className="sm-field">Websites that may read your blog with this key<textarea className="sm-input" rows={5} value={origins} onChange={(event) => setOrigins(event.target.value)} placeholder={"https://example.com\nhttps://www.example.com"} /></label>
        <p className="st-muted">Optional. Leave empty to allow any website. Add one address per line to restrict browser requests.</p>
        <button type="submit" className="st-btn" data-kind="primary" disabled={busy === "origins"}>{busy === "origins" ? "Saving…" : "Save allowed websites"}</button></form>
    </div>
    <section className="st-card"><div className="st-head"><h2>AI usage detail</h2><button type="button" className="sm-link" aria-expanded={usage} onClick={() => setUsage(!usage)}>{usage ? "Hide" : "Show"}</button></div>
      <p className="st-muted">Tokens, calls and cost by AI process and model. The summary is on Plan & usage.</p></section>
    {usage && <div className="st-legacy">{canManage(ws, user) && <BillingDashboard wsId={ws.id} />}<AIUsageDashboard wsId={ws.id} /></div>}
  </div>;
}
