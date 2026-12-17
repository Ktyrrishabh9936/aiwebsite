import { useRef, useState } from "react";
import { track } from "../lib/track";
import { leadLoss, RESPONSE_TIMES } from "../lib/calculator";
import { REGIONS, regionFor } from "../lib/pricing";
import { SignupLink } from "../components/Links";
import { Head } from "./Sections";

const DEFAULT_DEAL = { USD: 1500, INR: 50000, GBP: 1200, AED: 5000 };
const pct = (n) => `${Math.round(n * 10) / 10}%`;

/** Lead-loss calculator (same maths as the live page): fields in a 2×2 grid, the result and the two close rates on the right. */
export function Calculator({ country }) {
  const currency = REGIONS[regionFor(country)].currency;
  const [leads, setLeads] = useState(100);
  const [deal, setDeal] = useState(DEFAULT_DEAL[currency] ?? 1500);
  const [rate, setRate] = useState(5);
  const [response, setResponse] = useState("2h");
  const r = leadLoss({ leads, dealValue: deal, closeRatePct: rate, response });
  const money = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  const used = useRef(false);
  const touch = () => { if (!used.current) { used.current = true; track("calculator_used", { currency }); } };
  const num = (set) => (e) => { touch(); set(e.target.value === "" ? 0 : Number(e.target.value)); };
  // Bars share one scale: the improved rate (max 50%) fills the track.
  const scale = Math.max(r.fastRatePct, r.currentRatePct, 1);
  return (<section id="calculator" aria-labelledby="calc-h" className="v3-sec border-y border-site-hover bg-site-bg2">
    <div className="wrap">
      <Head id="calc-h" a="How much do slow replies" b="cost you?" side={<p className="v3-body">Leads called within 5 minutes are far more likely to qualify. Put in your numbers to see what waiting costs each month.</p>} />
      <div className="v3-calc">
        <form className="v3-panel v3-calc-in" onSubmit={(e) => e.preventDefault()}>
          <div className="v3-fld"><label htmlFor="c-leads">New leads per month</label>
            <input id="c-leads" className="v3-ctl tabular-nums" type="number" inputMode="numeric" min={0} value={leads || ""} onChange={num(setLeads)} /></div>
          <div className="v3-fld"><label htmlFor="c-deal">Average deal value ({currency})</label>
            <input id="c-deal" className="v3-ctl tabular-nums" type="number" inputMode="numeric" min={0} value={deal || ""} onChange={num(setDeal)} /></div>
          <div className="v3-fld"><label htmlFor="c-rate">Leads that become customers today (%)</label>
            <input id="c-rate" className="v3-ctl tabular-nums" type="number" inputMode="decimal" min={0} max={100} step="0.5" value={rate || ""} onChange={num(setRate)} /></div>
          <div className="v3-fld"><label htmlFor="c-resp">How fast you usually reply</label>
            <select id="c-resp" className="v3-ctl" value={response} onChange={(e) => { touch(); setResponse(e.target.value); }}>
              {RESPONSE_TIMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select></div>
          <p className="col-span-full border-t border-[var(--v-line)] pt-5 text-[13px] leading-5 text-[var(--v-muted)]">
            How we estimate: the Lead Response Management Study (MIT and InsideSales.com) found leads contacted within 5 minutes were 21 times more likely to qualify than those contacted after 30 minutes. We use a much smaller lift (1.5x to 3x, by reply time) and cap the improved close rate at 50%. It’s an estimate, not a promise.
          </p>
        </form>

        <div className="v3-panel v3-calc-out" aria-live="polite">
          {r.monthly > 0 ? (<>
            <span className="v3-label">Revenue you’re likely losing</span>
            <p className="v3-big">{money(r.monthly)}<small> / month</small></p>
            <p className="mt-3 text-[17px] font-medium">{money(r.yearly)} a year</p>
            <div className="v3-rates">
              <div className="v3-rate"><span>Today</span><div className="v3-bar"><i style={{ width: `${(r.currentRatePct / scale) * 100}%`, background: "var(--v-muted)" }} /></div><b>{pct(r.currentRatePct)}</b></div>
              <div className="v3-rate"><span>In 5 minutes</span><div className="v3-bar"><i style={{ width: `${(r.fastRatePct / scale) * 100}%`, background: "var(--v-mars)" }} /></div><b>{pct(r.fastRatePct)}</b></div>
            </div>
          </>) : (<div className="mb-8">
            <p className="text-xl font-medium">{response === "5m" ? "You already reply fast. Nice." : "Add your numbers to see the result."}</p>
            <p className="v3-body mt-2">{response === "5m" ? "SalesMars keeps it that way at night, on weekends and when you’re busy." : "Leads, deal value and close rate all need a value."}</p>
          </div>)}
          <SignupLink plan="free" country={country} className="v3-btn v3-pri mt-auto w-full">Call every lead in 5 minutes</SignupLink>
        </div>
      </div>
    </div>
  </section>);
}
