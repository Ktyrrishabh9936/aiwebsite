import { useEffect, useRef, useState, useSyncExternalStore } from "react";
const I = (d) => <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const ITEMS = [
    { a: "Qualifies Leads", b: "Within 5 Minutes", text: "Calls every new lead within minutes, day or night, asks your questions and tells you who's ready to buy.", icon: I(<><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></>) },
    { a: "Prepares", b: "Strategy", text: "Turns your goals and pipeline into a clear plan for the week: who to call, what to offer, what to drop.", icon: I(<><path d="M4 4l4 4M8 4L4 8"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="14" r="2"/><path d="M8 17c4-1 6-3 8.5-5.5M15 5h5v5M20 5l-5 5"/></>) },
    { a: "AI Understands", b: "Your Business", text: "Learns your offer, your customers and how you sell, so every call and message sounds like you.", icon: I(<><path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 0V6a2 2 0 0 0-3-2zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 0"/><path d="M9 10h1.5M13.5 14H15"/></>) },
    { a: "Builds Your", b: "Sales Brain", text: "Every call, reply and won deal adds to a memory of what works, so it gets sharper each week.", icon: I(<><path d="M4 20h16"/><rect x="5" y="13" width="3" height="5" rx="1"/><rect x="10.5" y="9" width="3" height="9" rx="1"/><rect x="16" y="5" width="3" height="13" rx="1"/></>) },
    { a: "Highlights", b: "Bottlenecks", text: "Spots where deals stall, which sources go cold and which habits cost you, before it shows in revenue.", icon: I(<path d="M4 5h16l-6 7.5V18l-4 2v-7.5z"/>) },
    { a: "Reports", b: "Daily", text: "A short morning brief: what moved, what needs you today, and the one decision that matters most.", icon: I(<><path d="M4 20h16"/><path d="M7 16v-3M11 16V9M15 16v-5M19 16V6"/></>) },
    { a: "Pushes Your", b: "Team to Do More", text: "Assigns follow-ups, nudges anyone who's behind, and keeps every lead moving, even when you're not watching.", icon: I(<><circle cx="12" cy="8" r="3"/><circle cx="5" cy="10" r="2"/><circle cx="19" cy="10" r="2"/><path d="M6 19a6 6 0 0 1 12 0M2 18a3.5 3.5 0 0 1 4-3.4M22 18a3.5 3.5 0 0 0-4-3.4"/></>) },
];
const N = ITEMS.length;
// Ring geometry, in % of the stage. The front of the ring is the bottom (closest to the viewer).
const CX = 50, CY = 54, RX = 43, RY = 30;
const noop = () => () => { };
const readReduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Scroll-pinned orbit: as the page scrolls, the six capabilities revolve round the planet and the front one is described. */
export function OrbitSection({ children }) {
    const reduced = useSyncExternalStore(noop, readReduced, () => false);
    const ref = useRef(null);
    const [t, setT] = useState(0); // 0 .. N-1: which item is at the front (fractional while turning)
    useEffect(() => {
        if (reduced)
            return;
        let raf = 0;
        const update = () => {
            raf = 0;
            const el = ref.current;
            if (!el)
                return;
            const r = el.getBoundingClientRect();
            const p = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - window.innerHeight)));
            setT(p * (N - 1));
        };
        const onScroll = () => { if (!raf)
            raf = requestAnimationFrame(update); };
        update();
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
        return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); cancelAnimationFrame(raf); };
    }, [reduced]);
    const active = Math.round(t);
    // Scroll the page so item i sits at the front.
    const jump = (i) => {
        const el = ref.current;
        if (!el)
            return;
        const top = window.scrollY + el.getBoundingClientRect().top;
        window.scrollTo({ top: top + ((el.offsetHeight - window.innerHeight) * i) / (N - 1) + 2, behavior: "smooth" });
    };
    const item = ITEMS[active];
    return (<section aria-labelledby="super" className="relative overflow-x-clip bg-[radial-gradient(ellipse_60%_45%_at_15%_0%,rgba(255,90,31,0.22),rgba(16,8,6,0)_70%),radial-gradient(ellipse_70%_40%_at_85%_100%,rgba(255,90,31,0.16),rgba(16,8,6,0)_70%)]">
      <div ref={ref} className={reduced ? "" : "h-[400vh]"}>
        <div className={`${reduced ? "" : "sticky top-0 flex min-h-dvh flex-col justify-center"} wrap py-10 md:py-12`}>
          <div className="text-center">
            <h2 id="super" className="mx-auto mb-3 max-w-[900px] text-[26px] font-extrabold leading-[31px] sm:text-[32px] sm:leading-[38px] tracking-[-0.035em] md:text-[56px] md:leading-[60px]">
              Run Your Sales Pipeline the <span className="bg-gradient-to-r from-site-mars to-site-amber bg-clip-text text-transparent">Superintelligence</span> Way
            </h2>
            <p className="mx-auto mb-5 hidden max-w-[560px] sm:flex items-center justify-center gap-3 text-[15px] text-site-sub md:text-lg">
              <span aria-hidden="true" className="hidden h-px w-16 bg-gradient-to-r from-transparent to-site-mars/60 sm:block"/>
              More than a CRM: your always-on Sales Brain
              <span aria-hidden="true" className="hidden h-px w-16 bg-gradient-to-l from-transparent to-site-mars/60 sm:block"/>
            </p>
            <div className="mx-auto hidden items-center gap-4 rounded-full sm:inline-flex border border-site-mars/70 bg-site-space/60 px-5 py-2.5 text-[13px] font-semibold shadow-[0_0_24px_rgba(255,90,31,0.35)] md:text-sm">
              <span className="flex items-center gap-2"><svg width="22" height="14" viewBox="0 0 30 16" fill="none" stroke="#FF9A30" strokeWidth="2.2" aria-hidden="true"><path d="M15 8c-3-4-5.5-6-8.5-6a6 6 0 0 0 0 12c3 0 5.5-2 8.5-6zm0 0c3 4 5.5 6 8.5 6a6 6 0 0 0 0-12c-3 0-5.5 2-8.5 6z"/></svg>Runs 24×7</span>
              <span aria-hidden="true" className="h-5 w-px bg-site-line"/>
              <span className="flex items-center gap-2"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2" aria-hidden="true"><path d="M12 2c.6 5 2.5 8.5 10 10-7.5 1.5-9.4 5-10 10-.6-5-2.5-8.5-10-10 7.5-1.5 9.4-5 10-10z"/></svg>Works even when you’re not watching</span>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-4 lg:mt-8 lg:grid lg:grid-cols-[1.5fr_1fr] lg:items-center lg:gap-10">
            {/* Stage */}
            <div className="relative mx-auto aspect-[1/0.85] w-full max-w-[820px] sm:aspect-[16/10] sm:w-[min(100%,calc((100dvh-380px)*1.6))] lg:w-[min(100%,calc((100dvh-300px)*1.6))]" aria-hidden="true">
              <Ring part="back"/>
              <Planet />
              <Ring part="front"/>
              {ITEMS.map((it, i) => {
            const th = Math.PI / 2 + ((i - t) * 2 * Math.PI) / N;
            const depth = Math.sin(th); // 1 = front (bottom), -1 = back (top)
            const x = CX + RX * Math.cos(th), y = CY + RY * Math.sin(th);
            const on = i === active;
            return (<div key={it.b} className="absolute" style={{ left: `${x}%`, top: `${y}%`, zIndex: depth < -0.15 ? 1 : 4, opacity: 0.45 + 0.55 * ((depth + 1) / 2), transform: `translate(-50%,-50%) scale(${0.72 + 0.28 * ((depth + 1) / 2)})` }}>
                    <div className={`flex h-14 w-14 items-center justify-center rounded-full border-2 bg-site-space text-site-amber transition-shadow md:h-[68px] md:w-[68px] ${on ? "border-site-amber shadow-[0_0_28px_rgba(255,154,48,0.8)]" : "border-site-mars/80 shadow-[0_0_14px_rgba(255,90,31,0.45)]"}`}>
                      {it.icon}
                    </div>
                    <p className="absolute left-1/2 top-[calc(100%+6px)] hidden w-[130px] -translate-x-1/2 text-center text-[13px] font-semibold italic leading-[17px] sm:block">
                      {it.a}<br /><span className="text-site-amber">{it.b}</span>
                    </p>
                  </div>);
        })}
            </div>

            {/* The item at the front, plus every item so none are missed */}
            {!reduced && (<div className="order-first rounded-[18px] border border-site-line bg-site-surface/80 p-4 text-center backdrop-blur md:p-6 lg:order-none lg:text-left">
                <p className="text-[12px] font-semibold tracking-[0.12em] text-site-amber">{String(active + 1).padStart(2, "0")} / {String(N).padStart(2, "0")} · KEEP SCROLLING</p>
                <p key={active} className="rise mt-1 text-lg font-bold md:text-xl">{item.a} <span className="text-site-amber">{item.b}</span></p>
                <p key={`d${active}`} className="rise mt-1.5 min-h-[66px] sm:min-h-[44px] text-[14px] leading-[22px] text-site-sub md:text-[15px]">{item.text}</p>
                <ol aria-label="All capabilities" className="mt-4 flex justify-center gap-2 lg:flex-col lg:gap-1">
                  {ITEMS.map((it, i) => (<li key={it.b}>
                      <button type="button" onClick={() => jump(i)} aria-current={i === active ? "step" : undefined} aria-label={`${it.a} ${it.b}`} className={`flex items-center gap-2.5 rounded-full text-left transition-colors lg:w-full lg:rounded-[10px] lg:px-3 lg:py-2 ${i === active ? "lg:bg-site-hover" : "lg:hover:bg-site-hover/60"}`}>
                        <span className={`h-2.5 w-2.5 flex-none rounded-full ${i === active ? "bg-site-amber" : i < active ? "bg-site-mars/70" : "bg-site-line"}`}/>
                        <span className={`hidden text-sm lg:inline ${i === active ? "font-semibold text-site-ivory" : "text-site-sub"}`}>{it.a} {it.b}</span>
                      </button>
                    </li>))}
                </ol>
              </div>)}
          </div>
          <ul className={reduced ? "mx-auto mt-6 grid max-w-[900px] gap-4 sm:grid-cols-2 lg:grid-cols-3" : "sr-only"}>
            {ITEMS.map((it) => (<li key={it.b} className="card p-5"><p className="font-semibold">{it.a} <span className="text-site-amber">{it.b}</span></p><p className="mt-1 text-sm text-site-sub">{it.text}</p></li>))}
          </ul>
        </div>
      </div>
      {children}
    </section>);
}
function Planet() {
    return (<div className="absolute z-[2] aspect-square w-[50%] -translate-x-1/2 -translate-y-1/2 sm:w-[40%]" style={{ left: `${CX}%`, top: `${CY - 4}%` }}>
      <div className="absolute inset-[-18%] rounded-full bg-[radial-gradient(circle,rgba(255,90,31,0.35),rgba(255,90,31,0)_65%)]"/>
      <svg viewBox="0 0 200 200" className="relative h-full w-full">
        <defs>
          <radialGradient id="mBody" cx="35%" cy="30%" r="75%"><stop offset="0%" stopColor="#E8743A"/><stop offset="45%" stopColor="#B4441C"/><stop offset="80%" stopColor="#5A1D0B"/><stop offset="100%" stopColor="#1E0A05"/></radialGradient>
          <radialGradient id="mRim" cx="30%" cy="22%" r="80%"><stop offset="70%" stopColor="#FF9A30" stopOpacity="0"/><stop offset="100%" stopColor="#FF9A30" stopOpacity="0.55"/></radialGradient>
          <filter id="mTex"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="4" seed="7"/><feColorMatrix values="0 0 0 0 0.1  0 0 0 0 0.03  0 0 0 0 0.01  0 0 0 1.6 -0.75"/><feComposite in2="SourceGraphic" operator="in"/></filter>
          <clipPath id="mClip"><circle cx="100" cy="100" r="96"/></clipPath>
        </defs>
        <circle cx="100" cy="100" r="96" fill="url(#mBody)"/>
        <g clipPath="url(#mClip)" opacity="0.75"><rect width="200" height="200" fill="#000" filter="url(#mTex)"/></g>
        <circle cx="100" cy="100" r="96" fill="url(#mRim)"/>
        <circle cx="100" cy="100" r="96" fill="none" stroke="#FFB36B" strokeOpacity="0.5" strokeWidth="1"/>
      </svg>
    </div>);
}
/** Orbit ring; the back half sits behind the planet, the front half in front of it. */
function Ring({ part }) {
    return (<svg viewBox="0 0 100 100" preserveAspectRatio="none" className={`absolute inset-0 h-full w-full ${part === "back" ? "z-[1]" : "z-[3]"}`}>
      <defs><clipPath id={`ring-${part}`}><rect x="0" y={part === "back" ? 0 : CY} width="100" height={part === "back" ? CY : 100 - CY}/></clipPath></defs>
      <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="none" stroke="#FF9A30" strokeOpacity={part === "back" ? 0.35 : 0.85} strokeWidth="1.5" vectorEffect="non-scaling-stroke" clipPath={`url(#ring-${part})`} style={{ filter: "drop-shadow(0 0 4px rgba(255,90,31,0.9))" }}/>
    </svg>);
}
