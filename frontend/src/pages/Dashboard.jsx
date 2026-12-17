import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import { SalesMarsLogo } from "../components/AuthLayout";
import { useAuth } from "../context/AuthContext";
import "../styles/salesmars.css";
import "./Dashboard.css";
import { Bone, Card } from "../components/Skeleton";

const ROLES = { sales_agent: "Sales agent", channel_partner: "Channel partner" };
const mark = (name) => (name || "W").trim().charAt(0).toUpperCase();

// "/app": opens the latest workspace straight away; with ?choose=1, or when there is none yet, it is the workspace picker.
export default function Dashboard() {
  const nav = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  const choose = new URLSearchParams(location.search).get("choose") === "1";
  const from = new URLSearchParams(location.search).get("from") || "";  // the workspace the owner came from
  const [workspaces, setWorkspaces] = useState(null);
  const [menu, setMenu] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let live = true;
    api.get("/workspaces").then((r) => {
      if (!live) return;
      const rows = Array.isArray(r.data) ? r.data : [];
      if (rows[0] && !choose) nav(`/app/w/${rows[0].id}`, { replace: true });
      else setWorkspaces(rows);
    }).catch(() => { if (live) setWorkspaces([]); });
    return () => { live = false; };
  }, [nav, choose]);

  const create = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const r = await api.post("/workspaces", { website_url: url.trim(), name: name.trim(), model_id: "claude-sonnet-5-5" });
      toast.success("Workspace created - training brain");
      nav(`/app/w/${r.data.id}/sales-strategy`, { replace: true });
    } catch (err) {
      toast.error(formatError(err.response?.data?.detail));
      setCreating(false);
    }
  };

  if (!workspaces) return <div className="sm wp"><div className="wp-wait" role="status" aria-label="Loading workspaces"><Bone w={240} h={28} r={6} /><Card height={110} lines={2} /><Card height={110} lines={2} /><Card height={110} lines={2} /></div></div>;

  const own = workspaces.filter((item) => item.access_role === "owner");
  const shared = workspaces.filter((item) => item.access_role !== "owner");
  const first = workspaces.length === 0;
  const row = (item) => <Link key={item.id} className="wp-row" to={`/app/w/${item.id}`} data-testid={`workspace-${item.id}`}>
    <span className="wp-mark" aria-hidden="true">{mark(item.name)}</span>
    <span className="wp-text"><b>{item.name}</b>
      <span>{item.access_role === "owner" ? [typeof item.lead_count === "number" && `${item.lead_count} lead${item.lead_count === 1 ? "" : "s"}`, item.website_url].filter(Boolean).join(" · ") || "1 campaign" : `Shared by ${item.shared_by || "the workspace owner"}`}</span></span>
    {item.id === from && <span className="wp-pill" data-current>Current</span>}
    {item.access_role !== "owner" && <span className="wp-pill">{ROLES[item.access_role] || "Shared"}</span>}
  </Link>;

  return <div className="sm wp">
    <header className="wp-top"><SalesMarsLogo to="/app" />
      <div className="wp-pop"><button type="button" className="wp-avatar" aria-label="Account menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{mark(user?.name || user?.email || "?")}</button>
        {menu && <div className="wp-menu" role="dialog" aria-label="Account"><p><b>{user?.name || "Account"}</b><span>{user?.email}</span></p>
          <button type="button" data-testid="side-logout" onClick={() => { logout(); nav("/"); }}>Log out</button></div>}</div></header>
    <main className="wp-main">
      <div><h1>{first ? "Create your first workspace" : "Choose a workspace"}</h1><p>1 workspace = 1 campaign. Each has its own leads, AI crew and business brain.</p></div>
      {own.length > 0 && <section aria-labelledby="wp-own" className="wp-group"><h2 id="wp-own">YOUR WORKSPACES</h2>{own.map(row)}</section>}
      {shared.length > 0 && <section aria-labelledby="wp-shared" className="wp-group"><h2 id="wp-shared">SHARED WITH YOU</h2>{shared.map(row)}</section>}
      <form className="wp-card" onSubmit={create} data-testid="create-workspace-form">
        <h2>Create a workspace</h2>
        <p>{shared.length > 0 ? "Your own workspace is separate from the ones shared with you." : "Your AI Manager reads the website to learn the business. No website yet? A name is enough."}</p>
        <div className="wp-two">
          <label className="sm-field">Workspace name<input className="sm-input" type="text" maxLength={120} placeholder="Summer campaign" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="sm-field">Website URL<input className="sm-input" data-testid="workspace-url-input" type="text" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        </div>
        <div><button type="submit" className="sm-pri wp-submit" data-testid="create-workspace-submit" disabled={creating || (!name.trim() && !url.trim())}>{creating ? <><Loader2 size={16} className="sm-spin" />Creating…</> : "Create workspace"}</button></div>
      </form>
    </main>
  </div>;
}
