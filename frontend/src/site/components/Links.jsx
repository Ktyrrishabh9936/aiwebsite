import { track } from "../lib/track";
const CARRY = /^(ref|code|utm_[a-z]+)$/;
// The app calls the plans free, growth and growth_pro.
const PLAN = { free: "free", growth: "growth", "growth-pro": "growth_pro" };
/** Signup link that carries ?ref= / ?code= / utm_* from the current URL into the app's sign-up (/register). */
export function SignupLink({ plan, className, children, event = "cta_start_free", country }) {
    return (<a href={`/register?plan=${PLAN[plan] || plan}`} className={className} onClick={(e) => {
            // Carry partner codes and UTMs at click time; the browser follows the updated href.
            const out = new URLSearchParams({ plan: PLAN[plan] || plan });
            new URLSearchParams(window.location.search).forEach((v, k) => { if (CARRY.test(k))
                out.set(k, v); });
            e.currentTarget.href = `/register?${out}`;
            track(event, { plan, country });
        }}>
      {children}
    </a>);
}
/** Opens the done-for-you setup modal (SetupModal listens for this event). */
export function SetupButton({ subject = "Done-for-you setup", className, children }) {
    return (<button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent("open-setup", { detail: subject }))}>
      {children}
    </button>);
}
