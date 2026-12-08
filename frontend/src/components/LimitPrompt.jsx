import { useEffect, useState } from "react";
import { money, taxNote } from "../lib/checkout";
import "../styles/salesmars.css";
import "./LimitPrompt.css";

const KEY = "sm_limit_reminder";
const today = () => new Date().toISOString().slice(0, 10);
function remindedToday() { try { return localStorage.getItem(KEY) === today(); } catch { return false; } }

/**
 * "Lead limit reached" dialog. Shown once a day while the account is in its grace period.
 * `data` is the GET /plans response; `onBuy` receives { addon } or { plan }.
 */
export default function LimitPrompt({ data, onBuy }) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState("");
  const active = Boolean(data?.grace?.active);
  useEffect(() => { if (active && !remindedToday()) setOpen(true); }, [active]);
  if (!open || !active) return null;

  const { region, current, limits, grace } = data;
  // What Growth Pro includes is read from the plans catalogue, so it always matches the Plans page.
  const pro = data.plans.find((plan) => plan.id === "growth_pro");
  const proIncludes = pro ? [pro.leads != null && `${pro.leads.toLocaleString()} leads a month`, pro.team != null && `${pro.team} team members`].filter(Boolean).join(", ") : "";
  const options = [
    ...data.addons.filter((addon) => addon.plan === current.plan && addon.id.startsWith("leads_")).reverse()
      .map((addon) => ({ id: addon.id, item: { addon: addon.id }, title: `Add ${addon.label.replace("+", "")}`, text: `${money(region, addon.price)}/month${region.tax_rate ? ` + ${region.tax_name}` : ""}` })),
    ...(current.plan === "growth" && pro ? [{ id: "growth_pro", item: { plan: "growth_pro" }, title: "Upgrade to Growth Pro",
      text: `${proIncludes ? `${proIncludes} · ` : ""}${money(region, pro.price)}/month${region.tax_rate ? ` + ${region.tax_name}` : taxNote(region)}` }] : []),
  ];
  const picked = options.find((option) => option.id === choice) || options[0];
  const later = () => { try { localStorage.setItem(KEY, today()); } catch { /* the prompt simply shows again */ } setOpen(false); };
  const until = new Date(grace.until).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

  return <div className="sm lp-veil"><div className="lp" role="dialog" aria-modal="true" aria-labelledby="lp-title">
    <span className="lp-mark"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#F4B44D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg></span>
    <div><h2 id="lp-title">You’ve reached {limits.leads.toLocaleString()} leads this month</h2>
      <p>New leads keep coming in. You have a <b>{grace.days}-day grace period</b> (until {until}) to add more leads or upgrade, so nothing gets missed.</p></div>
    {options.length > 0 && <div className="lp-opts" role="radiogroup" aria-label="Ways to add leads">{options.map((option) => <label key={option.id} className="lp-opt" data-on={picked.id === option.id || undefined}>
      <input type="radio" name="lp" checked={picked.id === option.id} onChange={() => setChoice(option.id)} /><span><b>{option.title}</b><span>{option.text}</span></span></label>)}</div>}
    <div className="lp-actions"><button type="button" className="lp-btn" onClick={later}>Remind me later</button>
      {picked && <button type="button" className="lp-btn" data-kind="primary" onClick={() => { setOpen(false); onBuy(picked.item); }}>Continue</button>}</div>
  </div></div>;
}
