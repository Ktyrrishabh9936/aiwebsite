import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AuthCard, PasswordField } from "../components/AuthLayout";
import api, { formatError } from "../lib/api";

export default function ResetPassword() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const token = useMemo(() => params.get("token") || "", [params]);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const canSubmit = token && password.length >= 6 && password === confirmPassword;

  const submit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    try {
      await api.post("/auth/reset-password", { token, password });
      setDone(true);
      toast.success("Password reset successfully");
      setTimeout(() => nav("/login"), 1200);
    } catch (err) {
      toast.error(formatError(err.response?.data?.detail) || "Could not reset password");
    } finally {
      setLoading(false);
    }
  };

  return <AuthCard title="Set a new password">
    {done ? <>
      <span className="ac-success"><Check size={22} strokeWidth={3} aria-hidden="true" /></span>
      <div><h1>Password updated</h1><p className="au-sub">Taking you to sign in.</p></div>
    </> : <form onSubmit={submit} data-testid="reset-password-form" style={{ display: "contents" }}>
      <div><h1>Set a new password</h1><p className="au-sub">Choose a new password for your SalesMars account.</p></div>
      {!token && <p role="alert" className="sm-alert">This reset link is missing a token. Request a new link from the reset password page.</p>}
      <div className="sm-field"><label htmlFor="password">New password</label><PasswordField autoComplete="new-password" data-testid="reset-password-new" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} placeholder="At least 6 characters" /></div>
      <div className="sm-field"><label htmlFor="confirmPassword">Confirm password</label><PasswordField id="confirmPassword" autoComplete="new-password" data-testid="reset-password-confirm" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required minLength={6} placeholder="Repeat password" />{confirmPassword && password !== confirmPassword && <span className="sm-alert">Passwords do not match.</span>}</div>
      <button type="submit" disabled={loading || !canSubmit} data-testid="reset-password-submit" className="sm-pri">{loading ? <><Loader2 size={16} className="sm-spin" />Updating…</> : "Update password"}</button>
    </form>}
    <p className="ac-center"><Link to="/login">Back to sign in</Link></p>
  </AuthCard>;
}
