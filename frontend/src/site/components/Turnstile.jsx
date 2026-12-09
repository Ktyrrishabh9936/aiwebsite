import { useEffect, useRef } from "react";

const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** Cloudflare Turnstile check (next/script on the original site). It adds the hidden cf-turnstile-response field to the form. */
export function Turnstile({ siteKey }) {
  const box = useRef(null);
  useEffect(() => {
    let widget;
    let gone = false;
    const render = () => { if (!gone && box.current && window.turnstile && widget === undefined) widget = window.turnstile.render(box.current, { sitekey: siteKey, theme: "dark" }); };
    if (window.turnstile) render();
    else {
      let script = document.querySelector(`script[src="${SRC}"]`);
      if (!script) { script = document.createElement("script"); script.src = SRC; script.async = true; script.defer = true; document.head.appendChild(script); }
      script.addEventListener("load", render);
    }
    return () => { gone = true; if (widget !== undefined) window.turnstile?.remove(widget); };
  }, [siteKey]);
  return <div ref={box} className="cf-turnstile" />;
}
