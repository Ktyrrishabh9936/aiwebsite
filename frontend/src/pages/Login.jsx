import { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import AuthLayout, { GoogleButton, PasswordField } from "../components/AuthLayout";
import { useAuth } from "../context/AuthContext";
import { formatError } from "../lib/api";

export default function Login() {
  const { login, googleLogin } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const enter = (session) => {
      toast.success("Welcome back");
      const returnTo = location.state?.from;
      // A saved return path can belong to a previous user/session (or to a
      // workspace that was deleted). The login response is authoritative, so
      // enter the current user's workspace first instead of rendering a stale
      // workspace URL as "Workspace not found".
      const onboarding = session?.user?.onboarding;
      // Resume guided onboarding on any device until it is completed or skipped.
      if (onboarding && !onboarding.completed) nav("/welcome", { replace: true });
      else if (session?.default_workspace_id) nav(`/app/w/${session.default_workspace_id}`, { replace: true });
      else if (typeof returnTo === "string" && returnTo.startsWith("/app/") && !returnTo.startsWith("//")) nav(returnTo, { replace: true });
      else nav("/app");
  };

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      enter(await login(email, password));
    } catch (err) {
      toast.error(formatError(err.response?.data?.detail) || "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return <AuthLayout title="Sign in">
    <form className="au-form" onSubmit={submit} data-testid="login-form">
      <div><h1>Welcome back</h1><p className="au-sub">Sign in to see what your AI Manager did today.</p></div>
      <div className="sm-field"><label htmlFor="email">Email</label><input id="email" className="sm-input" type="email" autoComplete="email" data-testid="login-email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@company.com" /></div>
      <div className="sm-field"><span className="sm-field-row"><label htmlFor="password">Password</label><Link to="/forgot-password" data-testid="login-forgot-password-link">Forgot password?</Link></span><PasswordField autoComplete="current-password" data-testid="login-password" value={password} onChange={(e) => setPassword(e.target.value)} required placeholder="Enter your password" /></div>
      <button type="submit" disabled={loading} data-testid="login-submit" className="sm-pri">{loading ? <><Loader2 size={16} className="sm-spin" />Signing in…</> : "Sign in"}</button>
      <GoogleButton disabled={loading} onToken={async (token) => enter(await googleLogin(token))} onError={(err) => toast.error(formatError(err.response?.data?.detail) || "Google sign-in failed")} />
      <p className="au-switch">New to SalesMars? <Link to="/register" data-testid="to-register">Create an account</Link></p>
      <p className="au-note">Invited by your team? Open the invite link your workspace owner shared with you.</p>
    </form>
  </AuthLayout>;
}
