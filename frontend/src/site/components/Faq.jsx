import { useState } from "react";
import { FAQS } from "../lib/content";
export function Faq() {
    const [open, setOpen] = useState(null);
    return (<div className="border-b border-site-line">
      {FAQS.map(([q, a], i) => {
            const isOpen = open === i;
            return (<div key={q} className="border-t border-site-line">
            <h3>
              <button type="button" id={`faq-q${i}`} aria-expanded={isOpen} aria-controls={`faq-a${i}`} onClick={() => setOpen(isOpen ? null : i)} className="flex w-full items-center justify-between gap-4 py-5 text-left text-[17px] font-semibold leading-[26px]">
                {q}
                <span aria-hidden="true" className={`text-xl text-site-amber transition-transform ${isOpen ? "rotate-45" : ""}`}>+</span>
              </button>
            </h3>
            <div id={`faq-a${i}`} role="region" aria-labelledby={`faq-q${i}`} hidden={!isOpen}>
              <p className="pb-5 text-[15px] leading-[23px] text-site-sub">{a}</p>
            </div>
          </div>);
        })}
    </div>);
}
