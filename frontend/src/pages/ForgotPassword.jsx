import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AuthCard } from "../components/AuthLayout";
import api, { formatError } from "../lib/api";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post("/auth/forgot-password", { email });
      setSent(true);
    } catch (err) {
      toast.error(formatError(err.response?.data?.detail) || "Could not send reset link");
    } finally {
      setLoading(false);
    }
  };

  return <AuthCard title="Reset password">
    {sent ? <>
      <span className="ac-success"><Check size={22} strokeWidth={3} aria-hidden="true" /></span>
      <div><h1>Check your inbox</h1><p className="au-sub">If an account exists for that email, a reset link has been sent. The link expires in 30 minutes.</p></div>
    </> : <form onSubmit={submit} data-testid="forgot-password-form" style={{ display: "contents" }}>
      <div><h1>Reset your password</h1><p className="au-sub">Enter your email and we’ll send you a reset link.</p></div>
      <div className="sm-field"><label htmlFor="email">Email</label><input id="email" className="sm-input" type="email" autoComplete="email" data-testid="forgot-password-email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@company.com" /></div>
      <button type="submit" disabled={loading} data-testid="forgot-password-submit" className="sm-pri">{loading ? <><Loader2 size={16} className="sm-spin" />Sending…</> : "Send reset link"}</button>
    </form>}
    <p className="ac-center"><Link to="/login">Back to sign in</Link></p>
  </AuthCard>;
}
