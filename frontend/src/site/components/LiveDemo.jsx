import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Turnstile } from "./Turnstile";
import { startDemo } from "../lib/backend";
import { DIAL_CODES, E164, EMAIL, toE164 } from "../lib/phone";
import { DEMO_KEY } from "../lib/demoScript";
import { activity } from "../lib/activity";
import { track } from "../lib/track";
const TURNSTILE_KEY = process.env.REACT_APP_TURNSTILE_SITE_KEY;
/** Live demo sign-up form. On success it opens the full demo at /demo/[id]. */
export function LiveDemo({ country }) {
    const navigate = useNavigate();
    const [iso, setIso] = useState(() => (DIAL_CODES.find((d) => d.iso === country) ?? DIAL_CODES[1]).iso);
    const dial = DIAL_CODES.find((d) => d.iso === iso).dial;
    const [local, setLocal] = useState("");
    const [email, setEmail] = useState("");
    const [req, setReq] = useState("");
    const [consent, setConsent] = useState(false);
    const [errors, setErrors] = useState({});
    const [sending, setSending] = useState(false);
    const phone = toE164(dial, local);
    function validate() {
        const e = {};
        if (!local.trim())
            e.phone = "Enter your phone number.";
        else if (!E164.test(phone))
            e.phone = "Enter a valid phone number for the country code you picked.";
        if (!email.trim())
            e.email = "Enter your email.";
        else if (!EMAIL.test(email.trim()))
            e.email = "Enter a valid email, like you@company.com.";
        if (!consent)
            e.consent = "Tick the box to agree to the demo call.";
        return e;
    }
    async function submit(ev) {
        ev.preventDefault();
        const e = validate();
        setErrors(e);
        if (Object.keys(e).length)
            return;
        const fd = new FormData(ev.currentTarget);
        setSending(true);
        try {
            const res = await startDemo({
                phone, email: email.trim(), requirement: req.trim(), consent: true,
                website: fd.get("website") ?? "", // honeypot
                turnstileToken: fd.get("cf-turnstile-response") ?? "",
                activity: activity(),
            });
            const data = res.data || {};
            if (!res.ok || !data.ok) {
                setErrors({ form: data.error || "Something went wrong. Please try again." });
                setSending(false);
                return;
            }
            track("demo_started", { simulated: !!data.simulated });
            const demo = { id: data.id ?? crypto.randomUUID(), phone, email: email.trim(), req: req.trim(), simulated: data.simulated !== false, leadId: data.leadId };
            // Details stay in this tab only; the URL carries just the demo id.
            sessionStorage.setItem(DEMO_KEY, JSON.stringify(demo));
            navigate(`/demo/${demo.id}`);
        }
        catch {
            setErrors({ form: "Couldn’t reach the server. Check your connection and try again." });
            setSending(false);
        }
    }
    return (<section id="live-demo" aria-labelledby="demo" className="bg-[radial-gradient(ellipse_50%_50%_at_50%_0%,rgba(255,90,31,0.14),rgba(16,8,6,0)_70%)]">
      <div className="mx-auto max-w-[1240px] px-4 py-16 sm:px-10 md:py-28">
        <div className="mb-8 text-center">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-site-amber/45 bg-site-surface px-3.5 py-1.5 text-xs font-semibold tracking-[0.1em] text-site-amber">
            <span className="pulse h-2 w-2 rounded-full bg-site-mars"/>LIVE DEMO
          </p>
          <h2 id="demo" className="h2 mb-3">Be the lead. Watch SalesMars close you.</h2>
          <p className="mx-auto max-w-[640px] text-[17px] leading-[26px] text-site-sub">
            Enter your details and follow one lead from enquiry to closed deal, live in the SalesMars app. The AI does the work; it hands over to a human only where it matters.
          </p>
        </div>

          <form onSubmit={submit} noValidate className="mx-auto flex max-w-[560px] flex-col gap-4 rounded-[24px] border border-site-mars/45 bg-[linear-gradient(135deg,#24120D,#1D1411)] p-6 sm:p-8">
            <div className="flex flex-col gap-1.5 text-[13px] font-medium text-site-sub">
              <label htmlFor="d-phone">Phone number</label>
              <div className="flex gap-2">
                <select aria-label="Country code" value={iso} onChange={(e) => setIso(e.target.value)} className="h-12 rounded-[10px] border border-site-muted bg-site-space px-2 text-base text-site-ivory">
                  {DIAL_CODES.map((d) => <option key={d.iso} value={d.iso}>{d.iso} {d.dial}</option>)}
                </select>
                <input id="d-phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" value={local} onChange={(e) => setLocal(e.target.value)} aria-invalid={!!errors.phone} aria-describedby={errors.phone ? "e-phone" : undefined} className="h-12 min-w-0 flex-1 rounded-[10px] border border-site-muted bg-site-space px-3.5 text-base text-site-ivory placeholder:text-site-muted"/>
              </div>
              {errors.phone && <Err id="e-phone">{errors.phone}</Err>}
            </div>
            <div className="flex flex-col gap-1.5 text-[13px] font-medium text-site-sub">
              <label htmlFor="d-email">Email</label>
              <input id="d-email" type="email" autoComplete="email" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!errors.email} aria-describedby={errors.email ? "e-email" : undefined} className="h-12 rounded-[10px] border border-site-muted bg-site-space px-3.5 text-base text-site-ivory placeholder:text-site-muted"/>
              {errors.email && <Err id="e-email">{errors.email}</Err>}
            </div>
            <div className="flex flex-col gap-1.5 text-[13px] font-medium text-site-sub">
              <label htmlFor="d-req">What are you looking for? <span className="font-normal">(optional)</span></label>
              <textarea id="d-req" rows={3} placeholder="e.g. A website redesign and help following up on leads" value={req} onChange={(e) => setReq(e.target.value)} maxLength={500} className="resize-y rounded-[10px] border border-site-muted bg-site-space px-3.5 py-3 text-[15px] leading-[22px] text-site-ivory placeholder:text-site-muted"/>
            </div>
            {/* Honeypot: hidden from people and assistive tech; bots fill it. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label>Website<input name="website" tabIndex={-1} autoComplete="off"/></label>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="flex items-start gap-3 text-sm leading-5 text-site-sub">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-invalid={!!errors.consent} aria-describedby={errors.consent ? "e-consent" : undefined} className="mt-0.5 h-5 w-5 flex-none accent-site-mars"/>
                I agree to receive one demo call from SalesMars’ AI agent and a follow-up from the SalesMars team.
              </label>
              {errors.consent && <Err id="e-consent">{errors.consent}</Err>}
            </div>
            {TURNSTILE_KEY && (<>
                <Turnstile siteKey={TURNSTILE_KEY}/>
              </>)}
            {errors.form && <Err id="e-form">{errors.form}</Err>}
            <button type="submit" disabled={sending} className="btn-pri h-14 text-base shadow-[0_12px_32px_rgba(255,90,31,0.3)] disabled:opacity-60">
              {sending ? "Starting…" : "Start the live demo"}
            </button>
            <p className="text-center text-xs leading-[18px] text-site-sub">
              Our AI agent will call your phone as part of the demo. We’ll only use your details for this demo and a follow-up from the SalesMars team.
            </p>
          </form>
      </div>
    </section>);
}
function Err({ id, children }) {
    return (<p id={id} role="alert" className="flex items-center gap-1.5 text-[13px] font-medium text-site-err">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/></svg>
      <span><span className="sr-only">Error: </span>{children}</span>
    </p>);
}
