import { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import AuthLayout, { GoogleButton, PasswordField } from "../components/AuthLayout";
import { useAuth } from "../context/AuthContext";
import { formatError } from "../lib/api";

export default function Register() {
  const { register, googleLogin } = useAuth();
  const nav = useNavigate();
  const { state } = useLocation();
  const [name, setName] = useState(state?.name || "");
  const [email, setEmail] = useState(state?.email || "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await register(name, email, password);
      toast.success("Account created");
      nav("/welcome");
    } catch (err) {
      toast.error(formatError(err.response?.data?.detail) || "Sign up failed");
    } finally {
      setLoading(false);
    }
  };

  const withGoogle = async (token) => {
    const session = await googleLogin(token);
    // An existing account that already finished setup goes straight to its workspace.
    if (session?.user?.onboarding?.completed && session.default_workspace_id) nav(`/app/w/${session.default_workspace_id}`, { replace: true });
    else nav("/welcome");
  };

  return <AuthLayout title="Create your account">
    <form className="au-form" onSubmit={submit} data-testid="register-form">
      <div><h1>Create your account</h1><p className="au-sub">Start free. Your first 5 AI calls are on us.</p></div>
      <div className="sm-field"><label htmlFor="name">Full name</label><input id="name" className="sm-input" type="text" autoComplete="name" data-testid="register-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Sarah Mitchell" /></div>
      <div className="sm-field"><label htmlFor="email">Work email</label><input id="email" className="sm-input" type="email" autoComplete="email" data-testid="register-email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@company.com" /></div>
      <div className="sm-field"><label htmlFor="password">Password</label><PasswordField autoComplete="new-password" data-testid="register-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} aria-describedby="password-hint" placeholder="Create a password" /><span className="sm-field-hint" id="password-hint">Use at least 6 characters.</span></div>
      <button type="submit" disabled={loading} data-testid="register-submit" className="sm-pri">{loading ? <><Loader2 size={16} className="sm-spin" />Creating your account…</> : "Create account"}</button>
      <GoogleButton disabled={loading} onToken={withGoogle} onError={(err) => toast.error(formatError(err.response?.data?.detail) || "Google sign-up failed")} />
      <p className="au-legal">By creating an account you agree to the <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.</p>
      <p className="au-switch">Already have an account? <Link to="/login" data-testid="to-login">Sign in</Link></p>
    </form>
  </AuthLayout>;
}
