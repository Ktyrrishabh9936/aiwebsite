import { useEffect, useRef, useState } from "react";
import { EMAIL } from "../lib/phone";
import { track } from "../lib/track";
import { activity } from "../lib/activity";
import { setupRequest } from "../lib/backend";
const INDUSTRIES = ["Consultant", "Agency", "AI-native startup", "Real estate", "Other"];
const VOLUMES = ["Under 50", "50–200", "200–500", "500–1,000", "1,000+"];
/** Done-for-you setup / custom plan form. Open it with SetupButton (window event "open-setup"). */
export function SetupModal() {
    const ref = useRef(null);
    const [subject, setSubject] = useState("Done-for-you setup");
    const [state, setState] = useState("idle");
    const [error, setError] = useState("");
    useEffect(() => {
        const open = (e) => {
            setSubject(e.detail || "Done-for-you setup");
            setState("idle");
            setError("");
            ref.current?.showModal();
        };
        window.addEventListener("open-setup", open);
        return () => window.removeEventListener("open-setup", open);
    }, []);
    async function submit(ev) {
        ev.preventDefault();
        const data = Object.fromEntries(new FormData(ev.currentTarget));
        if (!data.name?.trim())
            return setError("Enter your name.");
        if (!EMAIL.test(data.email?.trim() ?? ""))
            return setError("Enter a valid email, like you@company.com.");
        setError("");
        setState("sending");
        try {
            const res = await setupRequest({ ...data, subject, activity: activity() });
            if (!res.ok)
                throw new Error();
            track("setup_request_submitted", { subject, industry: data.industry });
            setState("done");
        }
        catch {
            setState("idle");
            setError("Something went wrong. Please try again.");
        }
    }
    const field = "h-11 rounded-[6px] border border-site-muted bg-site-space px-3 text-[15px] text-site-ivory placeholder:text-site-muted";
    const label = "flex flex-col gap-1.5 text-[13px] font-medium text-site-sub";
    return (<dialog ref={ref} aria-labelledby="setup-title" onClick={(e) => { if (e.target === ref.current)
        ref.current?.close(); }} className="m-auto w-[min(560px,calc(100vw-32px))] rounded-[18px] border border-site-line bg-site-elevated p-0 text-site-ivory shadow-[0_40px_120px_rgba(0,0,0,0.7)] backdrop:bg-site-space/80 backdrop:backdrop-blur">
      <div className="max-h-[85vh] overflow-y-auto p-6 sm:p-8">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow mb-1">{subject === "Custom plan" ? "CUSTOM PLAN" : "OFFICIAL PARTNER · AREVEI"}</p>
            <h2 id="setup-title" className="text-2xl font-bold leading-8">{subject === "Custom plan" ? "Talk to us" : subject === "Contact" ? "Contact us" : "Get it done for you"}</h2>
          </div>
          <button type="button" aria-label="Close" onClick={() => ref.current?.close()} className="btn-sec h-10 w-10 flex-none">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </div>

        {state === "done" ? (<div role="status" className="flex flex-col gap-4">
            <p className="flex items-center gap-2 font-semibold text-site-ok">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>
              Thanks, we’ve got it.
            </p>
            <p className="text-site-sub">The Arevei team will get back to you soon.</p>
            <button type="button" onClick={() => ref.current?.close()} className="btn-pri h-12 text-base">Close</button>
          </div>) : (<form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
            <label className={label}>Name<input name="name" autoComplete="name" required className={field}/></label>
            <label className={label}>Email<input name="email" type="email" autoComplete="email" required className={field}/></label>
            <label className={label}>Phone<input name="phone" type="tel" autoComplete="tel" className={field}/></label>
            <label className={label}>Company<input name="company" autoComplete="organization" className={field}/></label>
            <label className={label}>Industry
              <select name="industry" className={field} defaultValue="">
                <option value="" disabled>Choose one</option>
                {INDUSTRIES.map((i) => <option key={i}>{i}</option>)}
              </select>
            </label>
            <label className={label}>Leads per month
              <select name="leadVolume" className={field} defaultValue="">
                <option value="" disabled>Choose one</option>
                {VOLUMES.map((v) => <option key={v}>{v}</option>)}
              </select>
            </label>
            <label className={`${label} sm:col-span-2`}>Message
              <textarea name="message" rows={3} className={`${field} h-auto py-2.5`}/>
            </label>
            <div aria-hidden="true" className="absolute -left-[9999px]"><input name="website" tabIndex={-1} autoComplete="off"/></div>
            {error && <p role="alert" className="text-[13px] font-medium text-site-err sm:col-span-2"><span className="sr-only">Error: </span>{error}</p>}
            <button type="submit" disabled={state === "sending"} className="btn-pri h-12 text-base disabled:opacity-60 sm:col-span-2">
              {state === "sending" ? "Sending…" : "Send request"}
            </button>
          </form>)}
      </div>
    </dialog>);
}
