import { useState } from "react";
import { toast } from "sonner";
import { API } from "../../lib/api";

export function apiBase() {
  const configured = (process.env.REACT_APP_PUBLIC_FORM_BASE_URL || "").replace(/\/+$/, "");
  if (configured) return configured;
  return API.startsWith("http") ? API : `${window.location.origin}${API}`;
}

function CopyButton({ value, label = "Copy", what }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); toast.success("Copied to clipboard"); setTimeout(() => setCopied(false), 1500); }
    catch { toast.error("Copy failed. Select the text and copy it manually"); }
  };
  return <button type="button" className="st-btn" onClick={copy} aria-label={what ? `${label} ${what}` : undefined}>{copied ? "Copied" : label}</button>;
}

function Option({ title, text, code, children }) {
  return <div className="ls-code"><div className="ls-code-head"><p>{title}</p><CopyButton value={code} what={title} /></div><p>{text}</p>{children}<pre><code>{code}</code></pre></div>;
}

function DomainInput({ domains, onChange }) {
  const [value, setValue] = useState("");
  const add = () => {
    const clean = value.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase();
    if (!clean) return;
    if (!/^[a-z0-9.-]+(:\d+)?$/.test(clean)) { toast.error("Enter a domain like example.com"); return; }
    if (!domains.includes(clean)) onChange([...domains, clean]);
    setValue("");
  };
  return <>
    {domains.length > 0 && <div className="ls-domains">{domains.map((domain) => <span key={domain} className="ls-domain">{domain}<button type="button" aria-label={`Remove ${domain}`} onClick={() => onChange(domains.filter((item) => item !== domain))}>×</button></span>)}</div>}
    <div className="ls-add"><input className="sm-input" value={value} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} placeholder="example.com" aria-label="Add allowed website" />
      <button type="button" className="st-btn" onClick={add}>Add</button></div>
    <p className="ls-text" style={{ marginTop: 6 }}>{domains.length ? "Only these websites may show and submit the form. Server tools such as Zapier and Make can still post directly." : "Leave empty to allow any website."}</p>
  </>;
}

/** "Get code" for one form: share link, the three install options, the API address, allowed websites and the form key. */
export default function InstallPanel({ form, onOriginsChange, onRotate, dirty = false }) {
  const base = apiBase();
  const key = form.form_key;
  const shareUrl = `${base}/public/forms/${key}/view`;
  const submitUrl = `${base}/public/forms/${key}/submit`;
  const rawLambda = /\.lambda-url\.[^.]+\.on\.aws/i.test(base);
  const iframe = `<!-- Responsive SalesMars form; UTMs are forwarded automatically -->\n<iframe data-arevei-frame\n  data-src="${shareUrl}"\n  src="${shareUrl}"\n  title="${form.name.replaceAll('"', '&quot;')}"\n  loading="lazy"\n  referrerpolicy="strict-origin-when-cross-origin"\n  style="width:100%;min-height:640px;border:0"></iframe>\n<script src="${base}/embed/form-frame.js" async></script>`;
  const embed = `<!-- SalesMars landing page form: ${form.name} -->\n<div data-arevei-form="${key}"></div>\n<script src="${base}/embed/form.js" async></script>`;
  const connect = `<!-- Keep your existing design and send a copy to SalesMars -->\n<form data-arevei>\n  <input name="name" required>\n  <input name="email" type="email">\n  <input name="country_code" value="+91" type="hidden">\n  <input name="phone" required>\n  <textarea name="message"></textarea>\n  <button type="submit">Send</button>\n</form>\n<script src="${base}/embed/form-connect.js"\n  data-form-key="${key}"\n  data-map='{"full_name":"name","requirement":"message"}'></script>`;
  const curl = `curl -X POST "${submitUrl}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"full_name":"Priya Sharma","phone":"9876543210","country_code":"IN","utm_source":"facebook","utm_campaign":"launch"}'`;

  return <div>
    <p className="ls-text" style={{ marginTop: 4 }}>Three ways to put this form on your site. Pick one.</p>
    {dirty && <p className="ls-notice" data-tone="warn" role="status">Save your changes before sharing so visitors see the latest fields and design.</p>}
    {rawLambda && <p className="ls-notice" data-tone="warn">A raw AWS Lambda URL is currently used. It works, and the URL is not a secret, but a branded API domain is safer to operate and easier to trust. Set PUBLIC_BASE_URL on the backend and REACT_APP_PUBLIC_FORM_BASE_URL on the frontend after putting API Gateway or CloudFront/WAF in front.</p>}
    <div className="ls-code"><div className="ls-code-head"><p>Share this form as a page</p><span><CopyButton value={shareUrl} label="Copy link" /><a className="st-btn" href={shareUrl} target="_blank" rel="noreferrer">Open</a></span></div>
      <p>Send this link in email, WhatsApp, ads or social posts. UTM tags in the link are captured.</p><p className="ls-url">{shareUrl}</p></div>
    <Option title="Embed with an iframe" text="Simplest. Works on WordPress, Webflow, Framer, Wix, Squarespace or custom HTML. The frame height adjusts by itself." code={iframe} />
    <Option title="JavaScript form" text="The form is drawn directly in your page, not in a frame." code={embed} />
    <Option title="Connect your existing form" text="Keep your own design and send a copy of each submission." code={connect} />
    <Option title="API or webhook" text="Post leads from your own system, Zapier or Make." code={curl}><p className="ls-url"><b>POST</b>{submitUrl}</p></Option>
    <div style={{ paddingTop: 12 }}><p className="ls-sub" style={{ marginTop: 0 }}>Allowed websites</p><DomainInput domains={form.allowed_origins || []} onChange={onOriginsChange} /></div>
    <div className="ls-key"><div><p>Public form key</p><p>{key}</p></div><button type="button" className="st-btn" onClick={onRotate}>Rotate key</button></div>
  </div>;
}
