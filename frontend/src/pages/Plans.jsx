import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import api, { formatError } from "../lib/api";
import { money, moneyIn, startCheckout, taxNote } from "../lib/checkout";
import { SalesMarsLogo } from "../components/AuthLayout";
import LimitPrompt from "../components/LimitPrompt";
import "../styles/salesmars.css";
import "./Plans.css";
import { Bone, Tiles } from "../components/Skeleton";

const FEATURES = {
  free: [["AI Manager chat and daily plan"], ["CRM pipeline and lead records"], ["1 workspace (1 campaign)"], ["Phone app (PWA)"], ["No AI calls after the trial", "off"]],
  growth: [["Everything in Free"], ["New leads called within minutes, by your calling settings"], ["AI Chat with your AI Manager"], ["Connect your own voice agent"], ["3 team members · 500 leads a month"], ["AI credits included"], ["Email follow-ups"], ["WhatsApp messages prepared for you to send"]],
  growth_pro: [["Everything in Growth"], ["AI Manager runs your pipeline (AI-assisted sales)"], ["7 team members · 900 leads a month"], ["Multiple workspaces within your team"], ["More AI credits every month"], ["Duplicate a workspace"], ["AI Insights"]],
  custom: [["Everything in Growth Pro"], ["As many workspaces as you need"], ["Custom integrations"], ["Dedicated support"]],
};
const CARDS = [
  { id: "free", level: "LEVEL 1 · SIMPLE", name: "Free", blurb: "Keep your CRM and AI Manager after the trial." },
  { id: "growth", level: "LEVEL 2 · GROWTH", name: "Growth", blurb: "For owners ready to let the AI call and follow up." },
  { id: "growth_pro", level: "LEVEL 3 · PRO", name: "Growth Pro", blurb: "The full sales brain, for several campaigns.", recommended: true },
  { id: "custom", level: "LEVEL 3 · TAILORED", name: "Custom", blurb: "For agencies and larger sales teams." },
];
const COUNTRIES = [["IN", "India"], ["US", "United States"], ["GB", "United Kingdom"], ["AE", "United Arab Emirates"],
  ...[["AU", "Australia"], ["AT", "Austria"], ["BH", "Bahrain"], ["BD", "Bangladesh"], ["BE", "Belgium"], ["BR", "Brazil"], ["CA", "Canada"], ["DK", "Denmark"], ["EG", "Egypt"], ["FI", "Finland"],
    ["FR", "France"], ["DE", "Germany"], ["HK", "Hong Kong"], ["ID", "Indonesia"], ["IE", "Ireland"], ["IL", "Israel"], ["IT", "Italy"], ["JP", "Japan"], ["KE", "Kenya"], ["KW", "Kuwait"],
    ["MY", "Malaysia"], ["MX", "Mexico"], ["NP", "Nepal"], ["NL", "Netherlands"], ["NZ", "New Zealand"], ["NG", "Nigeria"], ["NO", "Norway"], ["OM", "Oman"], ["PH", "Philippines"], ["PL", "Poland"],
    ["PT", "Portugal"], ["QA", "Qatar"], ["SA", "Saudi Arabia"], ["SG", "Singapore"], ["ZA", "South Africa"], ["KR", "South Korea"], ["ES", "Spain"], ["LK", "Sri Lanka"], ["SE", "Sweden"],
    ["CH", "Switzerland"], ["TH", "Thailand"], ["TR", "Türkiye"], ["VN", "Vietnam"]], ["ZZ", "Another country"]];
const shortDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

function Features({ plan }) {
  return <ul className="pl-list">{FEATURES[plan].map(([text, flag]) => <li key={text} data-off={flag === "off" || undefined}>{flag === "off" ? "—" : "✓"} {text}</li>)}</ul>;
}

function WorkspaceSwitch({ workspaces, current, onPick }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => { if (event.key === "Escape" || (event.type === "mousedown" && !box.current?.contains(event.target))) setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  if (!current) return null;
  return <div className="pl-switch" ref={box}>
    <button type="button" className="pl-ws" aria-label="Switch workspace" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="pl-ws-mark">{(current.name || "W").trim().charAt(0).toUpperCase()}</span>
      <span className="pl-ws-text"><span>Workspace · 1 campaign</span>{current.name}</span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B9A99C" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    {open && <div className="pl-menu" role="menu">{workspaces.map((ws) => <button key={ws.id} type="button" role="menuitemradio" aria-checked={ws.id === current.id} onClick={() => { onPick(ws.id); setOpen(false); }}>{ws.name}</button>)}</div>}
  </div>;
}

function TrialBanner({ data, wsId }) {
  const { trial, current, region } = data;
  if (current.plan !== "free") {
    return <section className="pl-trial" aria-label="Your plan">
      <div className="pl-trial-main"><PhoneMark /><div>
        <p className="pl-trial-title">{current.name} · {money(region, current.price)}/month{taxNote(region)}</p>
        <p className="pl-trial-sub">{data.subscription?.auto_renew ? `Renews automatically on ${shortDate(current.period_end)}` : `Paid until ${shortDate(current.period_end)}${data.subscription ? " · will not renew" : ""}`} · {region.name} pricing. AI calls run on your own connected voice agent.</p>
        {data.subscription && !data.subscription.auto_renew && data.subscription.status !== "cancelled" && data.subscription.status !== "active" && <p className="pl-trial-sub pl-warn">The last payment did not go through. Update your card to keep the plan.</p>}
      </div></div>
      {data.subscription && wsId && <Link className="pl-btn" to={`/app/w/${wsId}/settings/billing`}>Manage billing</Link>}
    </section>;
  }
  if (!trial || trial.status === "unavailable") return null;
  const ended = trial.status === "expired";
  return <section className="pl-trial" aria-label="Your trial">
    <div className="pl-trial-main"><PhoneMark /><div>
      <p className="pl-trial-title">{ended ? "Your free trial has ended" : `Free trial · ${trial.calls_left} of ${trial.calls_total} AI calls left`}</p>
      <p className="pl-trial-sub">{ended ? "You’re on the Free plan — your leads and settings stay. Choose a plan and connect your own voice agent to keep calling."
        : `Calls use the SalesMars voice agent. When your trial ends you move to the Free plan — your leads and settings stay.${trial.status === "active" ? ` ${trial.days_left} day${trial.days_left === 1 ? "" : "s"} left to use them.` : ""}`}</p>
    </div></div>
    <div className="pl-pips" role="img" aria-label={`${trial.calls_used} of ${trial.calls_total} calls used`}>{Array.from({ length: trial.calls_total }, (_, i) => <span key={i} data-used={i < trial.calls_used || undefined} />)}</div>
  </section>;
}

function PhoneMark() {
  return <div className="pl-phone"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" /></svg></div>;
}

/** Confirms the billing country before paying; the price shown is the one that will be charged. */
function BillingDialog({ item, data, onClose, onPay }) {
  const [country, setCountry] = useState(data.billing_country || "ZZ");
  // A country outside the short list (from the visitor's IP or a saved choice) is still offered by name.
  const countries = COUNTRIES.some(([code]) => code === country) ? COUNTRIES
    : [[country, new Intl.DisplayNames(["en"], { type: "region" }).of(country) || country], ...COUNTRIES];
  const [quote, setQuote] = useState(data);
  useEffect(() => {
    let live = true;
    api.get("/plans", { params: { country } }).then(({ data: next }) => { if (live) setQuote(next); }).catch(() => {});
    return () => { live = false; };
  }, [country]);
  const row = item.plan ? quote.plans.find((plan) => plan.id === item.plan) : quote.addons.find((addon) => addon.id === item.addon);
  const { region } = quote;
  const coupon = item.plan && quote.coupon?.percent && (!quote.coupon.plans?.length || quote.coupon.plans.includes(item.plan)) ? quote.coupon : null;
  const off = coupon ? Math.round(row.price * coupon.percent) / 100 : 0;
  const net = row.price - off;
  const total = net * (1 + region.tax_rate / 100);
  return <div className="sm pl-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="pl-dialog" role="dialog" aria-modal="true" aria-labelledby="pl-bill" onSubmit={(event) => { event.preventDefault(); onPay(country); }}>
      <div><h2 id="pl-bill">Confirm your billing country</h2><p>Prices and tax depend on where your business is billed.</p></div>
      <label className="sm-field" htmlFor="pl-country">Billing country
        <select id="pl-country" className="sm-input" value={country} onChange={(event) => setCountry(event.target.value)}>{countries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
      <dl className="pl-quote">
        <div><dt>{row.name || row.label.replace("+", "Extra ")}</dt><dd>{money(region, row.price)} / month</dd></div>
        {coupon && <div data-discount><dt>Code {coupon.code} · {coupon.percent}% off</dt><dd>−{money(region, off)}</dd></div>}
        {region.tax_rate > 0 && <div><dt>{region.tax_name} {region.tax_rate}%</dt><dd>{money(region, total - net)}</dd></div>}
        <div data-total><dt>{coupon ? "First payment" : "Every month"}{region.tax_rate > 0 ? "" : ", before tax"}</dt><dd>{money(region, total)}</dd></div>
      </dl>
      <p className="pl-dialog-note">{coupon ? `${coupon.label}. ` : ""}You enter your card on our payment partner’s secure page, which shows the exact total with any tax for your country. The plan then renews by itself every month until you cancel, and you can cancel any time from this page.</p>
      <div className="pl-dialog-actions"><button type="button" className="pl-btn" onClick={onClose}>Cancel</button><button type="submit" className="pl-btn" data-kind="primary">Continue to payment</button></div>
    </form>
  </div>;
}

export default function Plans() {
  const [params, setParams] = useSearchParams();
  const [workspaces, setWorkspaces] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null); // { tone, text, request? }
  const [code, setCode] = useState("");
  const [couponError, setCouponError] = useState("");
  const [paying, setPaying] = useState(null); // the plan or add-on waiting for its billing country
  const wsId = params.get("ws") || workspaces[0]?.id || "";
  const current = workspaces.find((ws) => ws.id === wsId);

  useEffect(() => {
    const previous = document.title;
    document.title = "SalesMars — Plans";
    api.get("/workspaces").then(({ data: rows }) => setWorkspaces((rows || []).filter((ws) => !ws.access_role || ws.access_role === "owner"))).catch(() => {});
    return () => { document.title = previous; };
  }, []);
  const load = useCallback(() => api.get("/plans", { params: wsId ? { workspace_id: wsId } : {} })
    .then(({ data: state }) => setData(state)).catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [wsId]);
  useEffect(() => { load(); }, [load]);
  // Back from the payment page: read the new subscription straight away and tidy the address bar.
  const returned = params.get("subscription_id");
  const returnedStatus = params.get("status");
  useEffect(() => {
    if (!returned) return;
    api.post("/plans/dodo/sync", { subscription_id: returned }).then(({ data: state }) => {
      setData(state);
      const paid = state.last_payment;
      if (paid && paid.status === "paid") {
        setNotice({ tone: "ok", receipt: true, text: `Payment received · ${moneyIn(paid.currency, paid.total)} for ${state.current.plan !== "free" ? state.current.name : paid.description}. Your plan renews automatically every month; connect your own voice agent in Settings to start calling.` });
        return;
      }
      if (paid && paid.status === "failed") {
        setNotice({ tone: "error", text: `The payment did not go through${paid.error ? `: ${paid.error}` : ""}. Nothing was charged; you can try again.` });
        return;
      }
      setNotice(state.current.plan !== "free" ? { tone: "ok", receipt: true, text: `You’re on ${state.current.name}. It renews automatically every month. Connect your own voice agent in Settings to start calling.` }
        : { tone: returnedStatus === "failed" ? "error" : "info", text: returnedStatus === "failed" ? "The payment did not go through. Nothing was charged; you can try again." : "We’re confirming your payment. This page updates in a minute." });
    }).catch(() => {}).finally(() => setParams(wsId ? { ws: wsId } : {}, { replace: true }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returned]);

  const sendRequest = async (kind, plan) => {
    setBusy(`request:${kind}`);
    try {
      await api.post("/plans/requests", { kind, plan: plan || null, workspace_id: wsId || null });
      setNotice({ tone: "ok", text: kind === "upgrade" ? "Request sent. The SalesMars team will contact you to switch on your plan." : "Request sent. The SalesMars team will contact you with a quote." });
    } catch (e) { setNotice({ tone: "error", text: formatError(e.response?.data?.detail || e.message) }); }
    finally { setBusy(""); }
  };
  const buy = (item) => { setNotice(null); setPaying(item); };
  const pay = async (country) => {
    const item = paying;
    setPaying(null); setBusy(item.plan || item.addon);
    try {
      const result = await startCheckout(item, country);
      if (result.status === "active") { setData(result.plan); load(); setNotice({ tone: "ok", text: item.plan ? `You’re on ${result.plan.current.name}. Connect your own voice agent in Settings to start calling.` : "Added to your plan." }); }
      else if (result.status === "unavailable") setNotice({ tone: "info", text: result.message, request: item.plan || data.current.plan });
    } catch (e) { setNotice({ tone: "error", text: e.message }); }
    finally { setBusy(""); }
  };
  const applyCoupon = async (event) => {
    event.preventDefault();
    if (!code.trim()) return;
    setBusy("coupon"); setCouponError("");
    try { await api.post("/plans/coupon", { code: code.trim() }); setCode(""); await load(); }
    catch (e) { setCouponError(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(""); }
  };
  const removeCoupon = async () => {
    setBusy("coupon"); setCouponError("");
    try { const { data: state } = await api.delete("/plans/coupon"); if (state?.plans) setData(state); else await load(); }
    catch (e) { setCouponError(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(""); }
  };

  if (!data) return <div className="sm pl"><div className="pl-wrap">{error ? <p role="alert" className="sm-alert">{error}</p> : <div className="sk-stack" role="status" aria-label="Loading plans"><Bone w={260} h={30} r={6} /><Tiles count={3} height={460} /></div>}</div></div>;
  const { region, addons } = data;
  const row = (id) => data.plans.find((plan) => plan.id === id) || {};
  const price = (id) => row(id).price;
  const credits = (id) => (row(id).ai_credits ?? 0).toLocaleString();
  const automations = (id) => <>{row(id).automations == null ? "Unlimited" : `${row(id).automations} automation${row(id).automations === 1 ? "" : "s"}`}<br /><span className="pl-cell-note">{row(id).automation_note}</span></>;
  const addon = (id) => { const row = addons.find((a) => a.id === id); return `${row.label.replace(/^(\+\d+) team /, "$1 ")} ${money(region, row.price)}/month`; };
  const leads = (id) => (row(id).leads == null ? "Not capped" : `${row(id).leads.toLocaleString()} a month`);
  const onPlan = data.current.plan;
  const inTrial = onPlan === "free" && data.trial && data.trial.status !== "expired";
  const action = (id) => {
    if (id === "free") return <button type="button" className="pl-btn" disabled>{onPlan !== "free" ? "Included" : inTrial ? "Your plan after trial" : "Your current plan"}</button>;
    if (id === "custom") return <button type="button" className="pl-btn" onClick={() => sendRequest("custom")} disabled={busy === "request:custom"}>Talk to us</button>;
    const name = CARDS.find((card) => card.id === id).name;
    return <button type="button" className="pl-btn" data-kind={id === "growth_pro" ? "primary" : "accent"} onClick={() => buy({ plan: id })} disabled={Boolean(busy)}>
      {busy === id ? <><Loader2 size={16} className="sm-spin" />Starting…</> : onPlan === id ? `Renew ${name}` : `Choose ${name}`}</button>;
  };

  return <div className="sm pl"><div className="pl-wrap">
    <header className="pl-top">
      <div className="pl-top-left"><SalesMarsLogo to="/app" /><WorkspaceSwitch workspaces={workspaces} current={current} onPick={(id) => setParams({ ws: id })} /></div>
      <div className="pl-top-right">
        <span className="pl-region"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>{[region.name, region.symbol.trim(), region.zone].filter(Boolean).join(" · ")}</span>
      </div>
    </header>
    <Link className="pl-back" to={wsId ? `/app/w/${wsId}` : "/app"}><ArrowLeft size={16} aria-hidden="true" />Back to SalesMars</Link>

    <TrialBanner data={data} wsId={wsId} />
    {notice && <div className="pl-notice" data-tone={notice.tone} role={notice.tone === "error" ? "alert" : "status"}>
      <p>{notice.text}</p>
      {notice.receipt && wsId && <Link className="pl-btn" to={`/app/w/${wsId}/settings/billing`}>View billing and invoices</Link>}
      {notice.request && <button type="button" className="pl-btn" data-kind="accent" onClick={() => sendRequest("upgrade", notice.request === "free" ? null : notice.request)} disabled={busy === "request:upgrade"}>Send request</button>}
    </div>}

    <div className="pl-head"><h1>Pick the plan that fits your campaigns</h1><p>Each workspace runs one campaign with its own AI agent. The app unlocks more as you grow.</p></div>

    <div className="pl-grid">{CARDS.map((card) => <article key={card.id} className="pl-card" data-recommended={card.recommended || undefined} data-current={onPlan === card.id || undefined}>
      {card.recommended && <span className="pl-badge">Recommended</span>}
      <div><p className="pl-level">{card.level}</p><h2>{card.name}</h2><p className="pl-blurb">{card.blurb}</p></div>
      <p className="pl-price">{card.id === "custom" ? <b>Quote</b> : <><b>{money(region, price(card.id))}</b><span> / month{card.id === "free" ? "" : taxNote(region)}</span></>}</p>
      <p className="pl-credits">{card.id === "custom" ? "AI credits to fit your team" : `${credits(card.id)} AI credits a month`}</p>
      {action(card.id)}
      <Features plan={card.id} />
    </article>)}</div>

    <section className="pl-panel" aria-labelledby="addons">
      <div className="pl-panel-head"><h2 id="addons">Team members and leads included</h2><p>When a month’s leads go past what your plan includes, you are asked to add leads or upgrade within {data.grace_days} days. AI credits cover the AI Manager, business brain, daily plan and qualification; they reset every month and all plans stop automations when a lead answers a call.{region.tax_rate ? ` All prices + ${region.tax_rate}% ${region.tax_name}.` : ""}</p></div>
      <div className="pl-scroll"><table className="pl-table">
        <thead><tr><th scope="col" /><th scope="col">GROWTH</th><th scope="col" data-pro>GROWTH PRO</th></tr></thead>
        <tbody>
          <tr><th scope="row">Team members included</th><td>{row("growth").team}</td><td>{row("growth_pro").team}</td></tr>
          <tr><th scope="row">Extra team members</th><td>{addon("member_1")}<br />{addon("member_3")}</td><td>{addon("member_2")}<br />{addon("member_5")}</td></tr>
          <tr><th scope="row">Leads included</th><td>{leads("growth")}</td><td>{leads("growth_pro")}</td></tr>
          <tr><th scope="row">Extra leads</th><td>{addon("leads_100")}<br />{addon("leads_200")}</td><td>Ask for a Custom quote</td></tr>
          <tr><th scope="row">AI credits a month<span className="pl-cell-note">Free plan: {credits("free")}</span></th><td>{credits("growth")}</td><td>{credits("growth_pro")}</td></tr>
          <tr><th scope="row">Automations<span className="pl-cell-note">Free plan: {row("free").automations} automation. {row("free").automation_note}</span></th><td>{automations("growth")}</td><td>{automations("growth_pro")}</td></tr>
          <tr><th scope="row">Need more?</th><td><button type="button" className="sm-link pl-strong" onClick={() => buy({ plan: "growth_pro" })}>Upgrade to Growth Pro</button></td><td><button type="button" className="sm-link pl-strong" onClick={() => sendRequest("custom")}>Get a Custom quote</button></td></tr>
        </tbody>
      </table></div>
    </section>

    <div className="pl-extra">
      <section className="pl-panel pl-dfy" aria-labelledby="dfy">
        <div><p className="pl-eyebrow">SALESMARS TEAM</p><h2 id="dfy">Done-for-you setup</h2><p>Our team sets up your campaign end to end: lead sources, AI agent, questions, follow-ups and testing. Priced per campaign — and it costs less on higher plans.</p></div>
        <button type="button" className="pl-btn" data-kind="accent" onClick={() => sendRequest("setup_quote")} disabled={busy === "request:setup_quote"}>Get a quote</button>
      </section>
      <section className="pl-panel pl-coupon" aria-labelledby="cp">
        <h2 id="cp">Have a coupon or partner code?</h2>
        <form onSubmit={applyCoupon}><label><span className="pl-hidden">Coupon or partner code</span><input type="text" placeholder="Enter code" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" /></label>
          <button type="submit" className="pl-btn" data-kind="apply" disabled={busy === "coupon" || !code.trim()}>Apply</button></form>
        {couponError ? <p className="pl-coupon-msg" data-tone="error" role="alert">{couponError}</p> : data.coupon && <p className="pl-coupon-msg">✓ {data.coupon.code} applied · {data.coupon.label}{data.coupon.pending && <> <button type="button" className="sm-link pl-coupon-remove" onClick={removeCoupon} disabled={busy === "coupon"}>Remove</button></>}</p>}
      </section>
    </div>

    <p className="pl-foot">Prices shown for your country. On paid plans, AI calls run on your own connected voice agent and are billed by your provider. AI use beyond your plan’s credits is not charged yet. See {wsId ? <Link to={`/app/w/${wsId}/settings/usage`}>Settings › Usage</Link> : "Settings › Usage"}.</p>
  </div>
  <LimitPrompt data={data} onBuy={buy} />
  {paying && <BillingDialog item={paying} data={data} onClose={() => setPaying(null)} onPay={pay} />}</div>;
}
