import { useState } from "react";
import { leadLoss, RESPONSE_TIMES } from "../lib/calculator";
import { REGIONS, regionFor } from "../lib/pricing";
import { SignupLink } from "./Links";
// Typical deal value per currency, so the first number shown is believable.
const DEFAULT_DEAL = { USD: 1500, INR: 50000, GBP: 1200, AED: 5000 };
const field = "h-12 w-full rounded-[6px] border border-site-muted bg-site-space px-3 text-[16px] text-site-ivory";
const label = "flex flex-col gap-1.5 text-[13px] font-medium text-site-sub";
const fmtPct = (n) => `${Math.round(n * 10) / 10}%`;
/** Lead-loss calculator: revenue lost when leads wait more than 5 minutes. */
export function Calculator({ country, headingLevel = 2 }) {
    const currency = REGIONS[regionFor(country)].currency;
    const [leads, setLeads] = useState(100);
    const [deal, setDeal] = useState(DEFAULT_DEAL[currency] ?? 1500);
    const [rate, setRate] = useState(5);
    const [response, setResponse] = useState("2h");
    const r = leadLoss({ leads, dealValue: deal, closeRatePct: rate, response });
    const money = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
    const num = (set) => (e) => set(e.target.value === "" ? 0 : Number(e.target.value));
    const H = headingLevel === 1 ? "h1" : "h2";
    return (<section id="calculator" aria-labelledby="calc-h" className="border-y border-site-hover bg-site-bg2">
      <div className="wrap py-16 md:py-28">
        <p className="eyebrow">LEAD LOSS CALCULATOR</p>
        <H id="calc-h" className="h2 mb-4 max-w-[760px]">How much do slow replies cost you?</H>
        <p className="mb-10 max-w-[640px] text-site-sub">Leads called within 5 minutes are far more likely to qualify. Put in your numbers to see what waiting costs each month.</p>

        <div className="grid gap-6 lg:grid-cols-2">
          <form className="card grid gap-5 p-6 sm:grid-cols-2 sm:p-8" onSubmit={(e) => e.preventDefault()}>
            <label className={label}>New leads per month
              <input type="number" inputMode="numeric" min={0} value={leads || ""} onChange={num(setLeads)} className={field}/>
            </label>
            <label className={label}>Average deal value ({currency})
              <input type="number" inputMode="numeric" min={0} value={deal || ""} onChange={num(setDeal)} className={field}/>
            </label>
            <label className={label}>Leads that become customers today (%)
              <input type="number" inputMode="decimal" min={0} max={100} step="0.5" value={rate || ""} onChange={num(setRate)} className={field}/>
            </label>
            <label className={label}>How fast you usually reply
              <select value={response} onChange={(e) => setResponse(e.target.value)} className={field}>
                {RESPONSE_TIMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
          </form>

          <div className="card flex flex-col justify-between gap-6 p-6 sm:p-8" aria-live="polite">
            {r.monthly > 0 ? (<div>
                <p className="text-[13px] font-medium text-site-sub">Revenue you’re likely losing</p>
                <p className="mt-1 text-[40px] font-bold leading-[48px] text-site-mars">{money(r.monthly)}<span className="text-xl font-semibold text-site-sub"> / month</span></p>
                <p className="mt-2 text-lg font-semibold">{money(r.yearly)} a year</p>
                <p className="mt-4 text-[15px] leading-[22px] text-site-sub">
                  That’s about {Math.round(r.lostDeals * 10) / 10} more customers a month. Replying within 5 minutes could lift your close rate from {fmtPct(r.currentRatePct)} to {fmtPct(r.fastRatePct)}.
                </p>
              </div>) : (<div>
                <p className="text-xl font-semibold">{response === "5m" ? "You already reply fast. Nice." : "Add your numbers to see the result."}</p>
                <p className="mt-2 text-[15px] text-site-sub">{response === "5m" ? "SalesMars keeps it that way at night, on weekends and when you’re busy." : "Leads, deal value and close rate all need a value."}</p>
              </div>)}
            <SignupLink plan="free" country={country} className="btn-pri h-12 text-base">Call every lead in 5 minutes</SignupLink>
          </div>
        </div>

        <p className="mt-6 max-w-[760px] text-[13px] leading-5 text-site-muted">
          How we estimate: the Lead Response Management Study (MIT and InsideSales.com) found leads contacted within 5 minutes were 21 times more likely to qualify than those contacted after 30 minutes. We use a much smaller lift (1.5x to 3x, by reply time) and cap the improved close rate at 50%. It’s an estimate, not a promise.
        </p>
      </div>
    </section>);
}
