import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import api from "../lib/api";
import "../styles/salesmars.css";
import "./AuthLayout.css";

export function SalesMarsMark({ size = 24 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#FF5A1F" /><path d="M3 15c4 2 14 2 18-3" fill="none" stroke="#100806" strokeWidth="2" /></svg>;
}

export function SalesMarsLogo({ to }) {
  const inner = <><SalesMarsMark />SalesMars</>;
  return to ? <Link className="sm-logo" to={to} aria-label="SalesMars home">{inner}</Link> : <span className="sm-logo">{inner}</span>;
}

function usePageTitle(title) {
  useEffect(() => {
    if (!title) return undefined;
    const previous = document.title;
    document.title = `SalesMars — ${title}`;
    return () => { document.title = previous; };
  }, [title]);
}

export function PasswordField({ id = "password", className = "", ...props }) {
  const [visible, setVisible] = useState(false);
  return <span className="sm-password"><input id={id} type={visible ? "text" : "password"} className={`sm-input ${className}`} {...props} /><button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} aria-controls={id}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></span>;
}

let googleScript;
function loadGoogle() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!googleScript) {
    googleScript = new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = "https://accounts.google.com/gsi/client";
      tag.async = true;
      tag.onload = resolve;
      tag.onerror = () => { googleScript = null; reject(new Error("Google could not be loaded")); };
      document.head.appendChild(tag);
    });
  }
  return googleScript;
}

/* "Continue with Google". Renders nothing until the server reports a Google client ID. */
export function GoogleButton({ onToken, onError, disabled }) {
  const [clientId, setClientId] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (process.env.NODE_ENV === "test") return undefined; // unit tests never reach the network
    let live = true;
    Promise.resolve(api.get("/auth/config")).then((r) => { if (live) setClientId(r?.data?.google_client_id || ""); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!clientId) return null;
  const start = async () => {
    setBusy(true);
    try {
      await loadGoogle();
      window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: "openid email profile",
        callback: async (response) => {
          try {
            if (!response?.access_token) throw new Error("Google sign-in was cancelled");
            await onToken(response.access_token);
          } catch (error) { onError?.(error); }
          finally { setBusy(false); }
        },
        error_callback: () => setBusy(false),
      }).requestAccessToken();
    } catch (error) { setBusy(false); onError?.(error); }
  };
  return <>
    <div className="au-or" role="separator"><span>or</span></div>
    <button type="button" className="sm-sec au-google" onClick={start} disabled={disabled || busy} data-testid="google-sign-in">
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.500-4.800 7.200l7.700 6c4.500-4.200 6.900-10.300 6.900-17.700z" /><path fill="#FBBC05" d="M10.500 28.600c-.5-1.400-.8-3-.8-4.600s.3-3.200.8-4.600l-7.900-6.200C1 16.500 0 20.100 0 24s1 7.500 2.600 10.800l7.900-6.200z" /><path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.700-6c-2.200 1.400-4.900 2.300-8.200 2.300-6.300 0-11.600-4.200-13.500-9.900l-7.900 6.200C6.500 42.600 14.600 48 24 48z" /></svg>
      {busy ? "Opening Google…" : "Continue with Google"}
    </button>
  </>;
}

/* Sign up and sign in: brand panel on the left, form on the right. */
export default function AuthLayout({ children, title }) {
  usePageTitle(title);
  return <div className="sm au">
    <aside className="au-brand">
      <svg aria-hidden="true" viewBox="0 0 720 900" preserveAspectRatio="xMidYMid slice"><defs><radialGradient id="auP" cx="50%" cy="20%" r="80%"><stop offset="0%" stopColor="#FF9A30" /><stop offset="40%" stopColor="#FF5A1F" /><stop offset="80%" stopColor="#7A2A10" /><stop offset="100%" stopColor="#24120D" /></radialGradient><radialGradient id="auG" cx="50%" cy="100%" r="70%"><stop offset="0%" stopColor="#FF5A1F" stopOpacity="0.45" /><stop offset="100%" stopColor="#17110F" stopOpacity="0" /></radialGradient></defs><rect width="720" height="900" fill="url(#auG)" /><circle cx="360" cy="1500" r="820" fill="url(#auP)" /><circle cx="360" cy="1500" r="820" fill="none" stroke="#FF9A30" strokeOpacity="0.7" strokeWidth="2" /><ellipse cx="360" cy="520" rx="420" ry="110" fill="none" stroke="#FF9A30" strokeOpacity="0.15" /></svg>
      <div className="au-brand-top"><SalesMarsLogo to="/" /></div>
      <div className="au-brand-copy">
        <h2>Every new lead gets an AI call. You focus on strategy.</h2>
        <ul>
          <li><span>✓</span> 5 free AI calls to try it on real leads</li>
          <li><span>✓</span> An AI Manager that plans your day and asks before it acts</li>
          <li><span>✓</span> Works on web and on your phone</li>
        </ul>
        <div className="au-live"><span className="au-live-dot" /><span>Rova just qualified a new lead in <b>2 min 14 s</b></span></div>
      </div>
    </aside>
    <main className="au-main">{children}</main>
  </div>;
}

/* Reset password and team invite: one centered card under the logo. */
export function AuthCard({ children, title }) {
  usePageTitle(title);
  return <div className="sm ac"><SalesMarsLogo to="/" /><main className="ac-card">{children}</main></div>;
}
