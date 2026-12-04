import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AuthCard, PasswordField } from "../components/AuthLayout";
import { useAuth } from "../context/AuthContext";
import api, { formatError } from "../lib/api";

const roleLabel = (role) => (role === "channel_partner" ? "a channel partner" : `a ${String(role || "sales agent").replaceAll("_", " ")}`);
const daysLeft = (expiresAt) => {
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000);
  return Number.isFinite(days) && days > 0 ? `Link expires in ${days} day${days === 1 ? "" : "s"}` : "";
};

export default function JoinWorkspace() {
  const { token } = useParams();
  const { user, ready, login, register, logout } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState("");
  // Signed-out visitors first see the invitation, then pick: create an account or sign in.
  const [mode, setMode] = useState(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`/membership-invitations/${token}`).then(({ data }) => { setInvite(data); setName(data.name); }).catch((err) => setError(formatError(err.response?.data?.detail))); }, [token]);
  const accept = async (event) => {
    event.preventDefault();
    if (!user && !mode) { setMode("new"); return; }
    setBusy(true); setError("");
    try {
      if (!user) { if (mode === "new") await register(name, invite.email, password); else await login(invite.email, password); }
      const { data } = await api.post(`/membership-invitations/${token}/accept`, {});
      localStorage.setItem("arevei_onboarded", "true");
      // Invited teammates join an existing workspace and skip owner onboarding.
      await api.post("/onboarding/complete", { skipped: false }).catch(() => {});
      navigate(`/app/w/${data.workspace_id}/crm`, { replace: true });
    } catch (err) { setError(formatError(err.response?.data?.detail)); }
    finally { setBusy(false); }
  };

  if (!invite) return <AuthCard title="Join workspace">
    <div><h1>Join workspace</h1><p className="au-sub">{error ? "Request a new invitation from the owner." : "Loading invitation…"}</p></div>
    {error && <p role="alert" className="sm-alert">{error}</p>}
  </AuthCard>;

  const wrongAccount = user && user.email?.toLowerCase() !== invite.email;
  const expiry = daysLeft(invite.expires_at);
  const submitLabel = user ? "Accept invitation" : mode === "existing" ? "Sign in and accept" : "Accept and create account";
  return <AuthCard title={`Join ${invite.workspace_name}`}>
    <div className="ac-invite-head"><span className="ac-invite-mark">{(invite.workspace_name || "W").trim().charAt(0).toUpperCase()}</span><div><p className="ac-invite-eyebrow">INVITATION</p><p className="ac-invite-name">{invite.workspace_name}</p></div></div>
    <h1 className="ac-invite-title">{invite.invited_by ? `${invite.invited_by} invited you` : "You’re invited"} to join as {roleLabel(invite.role)}</h1>
    <ul className="ac-perks"><li>✓ You’ll see the leads assigned to you</li><li>✓ Update stages, notes, follow-ups and payments</li><li>✓ Use the AI Manager on your leads</li></ul>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {wrongAccount ? <>
      <div className="sm-field"><label htmlFor="invite-email">Your email</label><input id="invite-email" className="sm-input" type="email" value={invite.email} readOnly /></div>
      <p className="ac-small">Sign out and use the invited email to continue.</p>
      <button type="button" onClick={logout} className="sm-sec">Sign out</button>
    </> : <form onSubmit={accept} style={{ display: "contents" }}>
      <div className="sm-field"><label htmlFor="invite-email">Your email</label><input id="invite-email" className="sm-input" type="email" value={invite.email} readOnly /></div>
      {!user && mode === "new" && <div className="sm-field"><label htmlFor="invite-name">Full name</label><input id="invite-name" className="sm-input" type="text" autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} /></div>}
      {!user && mode && <div className="sm-field"><label htmlFor="password">{mode === "new" ? "Create password" : "Password"}</label><PasswordField required minLength={6} autoComplete={mode === "new" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === "new" ? "Create a password" : "Enter your password"} autoFocus />{mode === "new" && <span className="sm-field-hint">Use at least 6 characters.</span>}</div>}
      <button type="submit" disabled={busy || !ready} className="sm-pri">{busy ? <><Loader2 size={16} className="sm-spin" />Joining…</> : submitLabel}</button>
      {!user && <p className="ac-small">{mode === "existing" ? <>New here? <button type="button" className="sm-link" onClick={() => setMode("new")}>Create an account</button></> : <>Already have an account? <button type="button" className="sm-link" onClick={() => setMode("existing")}>Sign in to accept</button></>}{expiry && ` · ${expiry}`}</p>}
      {user && expiry && <p className="ac-small">{expiry}</p>}
    </form>}
  </AuthCard>;
}
