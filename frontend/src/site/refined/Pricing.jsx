import { useState } from "react";
import { REGIONS, regionFor } from "../lib/pricing";
import { SetupButton, SignupLink } from "../components/Links";
// Display only. Checkout must confirm the country from the billing address (see lib/pricing.ts).
export function Pricing({ country }) {
    const [code, setCode] = useState(regionFor(country));
    const [picking, setPicking] = useState(false);
    const r = REGIONS[code];
    const c = r.code === "ROW" ? country : r.code;
    return (<section id="pricing" aria-labelledby="price" className="border-y border-site-hover bg-site-bg2">
      <div className="wrap py-16 md:py-28">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">PRICING</p>
            <h2 id="price" className="h2">Start free. Grow when it works.</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-site-sub">
            <span className="inline-flex h-9 items-center gap-2 rounded-full border border-site-line bg-site-surface px-3">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
              Showing prices for {r.name}{r.taxNote ? ` · ${r.currency === "INR" ? "₹" : r.currency} ${r.taxNote}` : ""}
            </span>
            {picking ? (<label className="inline-flex items-center gap-2">
                <span className="sr-only">Country for prices</span>
                <select autoFocus value={code} onChange={(e) => { setCode(e.target.value); setPicking(false); }} onBlur={() => setPicking(false)} className="h-9 rounded-[6px] border border-site-muted bg-site-surface px-2 text-site-ivory">
                  {Object.values(REGIONS).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
                </select>
              </label>) : (<button type="button" onClick={() => setPicking(true)} className="underline underline-offset-2 hover:text-site-ivory">Change</button>)}
          </div>
        </div>

        <div className="rf-grid grid sm:grid-cols-2 lg:grid-cols-4">
          <Plan name="Free" price={r.free} text="Start with a free trial: 5 AI calls on us. Then keep your CRM and AI Manager free.">
            <SignupLink plan="free" country={c} className="btn-sec mt-auto h-11 text-sm">Start free</SignupLink>
          </Plan>
          <Plan name="Growth" price={r.growth} per text="Qualification within 5 minutes, AI chat, your own voice agent, 3 team members, 500 leads a month.">
            <SignupLink plan="growth" event="pricing_plan_clicked" country={c} className="btn-sec mt-auto h-11 !border-site-mars text-sm font-semibold">Choose Growth</SignupLink>
          </Plan>
          <Plan name="Growth Pro" price={r.growthPro} per featured text="Sales Superintelligence Pipelines, an AI Manager that runs your pipeline, custom automations, conversion assistance, 7 members, 900 leads.">
            <SignupLink plan="growth-pro" event="pricing_plan_clicked" country={c} className="btn-pri mt-auto h-11 text-sm">Choose Growth Pro</SignupLink>
          </Plan>
          <Plan name="Custom" price="Quote" text="As many workspaces and leads as you need, custom integrations and dedicated support.">
            <SetupButton subject="Custom plan" className="btn-sec mt-auto h-11 text-sm">Talk to us</SetupButton>
          </Plan>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-y border-site-line py-6">
          <div>
            <p className="mb-1 text-xs font-semibold tracking-[0.08em] text-site-amber">DONE-FOR-YOU SETUP</p>
            <p className="text-base leading-6"><b>Want it done for you?</b> <span className="text-site-sub">Our team sets up your whole campaign, end to end. Costs less on higher plans.</span></p>
          </div>
          <SetupButton className="btn-sec h-11 !border-site-mars px-[18px] text-sm font-semibold">Get a quote</SetupButton>
        </div>
        <p className="mt-4 text-[13px] leading-5 text-site-sub">
          Prices are shown for your country. Paid plans connect your own voice agent; calls are billed by your provider. Have a partner code? Add it at checkout.
        </p>
      </div>
    </section>);
}
function Plan({ name, price, per, text, featured, children }) {
    return (<div className={`relative flex flex-col gap-4 p-6 ${featured ? "bg-site-elevated shadow-[inset_0_2px_0_#FF5A1F]" : "bg-site-surface"}`}>
      <div className="flex items-center justify-between gap-3"><h3 className="text-xl font-medium tracking-[-0.02em]">{name}</h3>{featured && <span className="rounded-full bg-site-mars px-2.5 py-0.5 text-[11px] font-semibold text-site-space">Recommended</span>}</div>
      <p><span className="text-[34px] font-medium tracking-[-0.035em]">{price}</span>{per && <span className="text-sm text-site-sub"> /month</span>}</p>
      <p className="text-sm leading-[21px] text-site-sub">{text}</p>
      {children}
    </div>);
}
