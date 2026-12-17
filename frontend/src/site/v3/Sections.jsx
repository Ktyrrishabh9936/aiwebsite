import { useEffect, useRef, useState } from "react";
import { SetupButton, SignupLink } from "../components/Links";
import { Faq } from "../components/Faq";
import { FillImage as Image } from "../components/FillImage";
import { OrbitSection } from "../refined/OrbitSection";
import { AppMock } from "../refined/Sections";
import { DAYS, FEATURES, SOURCES } from "../refined/FeatureAccordion";

const Arrow = () => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>);
const Guides = () => <div className="v3-guides" aria-hidden="true"><i /><i /><i /><i /></div>;

/** The one heading pattern on this page: first sentence in ivory, the rest muted. Optional text or actions on the right. */
export function Head({ id, a, b, side, small = false }) {
  return (<div className="v3-head">
    <h2 id={id} className={`v3-h2${small ? " sm" : ""}`}>{a} {b && <span className="dim">{b}</span>}</h2>
    {side && <div className="side">{side}</div>}
  </div>);
}

/* 01 HERO */
export function Hero() {
  return (<section aria-labelledby="hero" className="v3-hero">
    <div className="wrap">
      <h1 id="hero" className="v3-h1">
        <span className="ln"><span>Qualify every lead in 5 minutes,</span></span>{" "}
        <span className="ln dim"><span>while you focus on strategy.</span></span>
      </h1>
      <div className="v3-hero-row v3-fade">
        <p className="v3-lead">SalesMars is an AI sales team for busy founders. It calls every new lead, asks your questions, follows up and moves deals through your pipeline, day and night.</p>
        <div className="acts">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-end lg:flex-nowrap">
            <a href="#live-demo" className="v3-btn v3-sec-btn"><span className="v3-live-dot" aria-hidden="true" />Get a demo call now</a>
            <SignupLink plan="free" className="v3-btn v3-pri">Start free: 5 AI calls included<Arrow /></SignupLink>
          </div>
          <p className="text-[14px] text-[var(--v-muted)]">Works on web and on your phone. Set up in about 5 minutes.</p>
        </div>
      </div>

      <div role="img" aria-label="Lead response with and without SalesMars" className="v3-stage v3-field v3-fade">
        <Guides />
        <div className="v3-content v3-cmp">
          <div className="v3-cmp-card">
            <div className="mb-4 flex items-center justify-between"><span className="v3-label">Without SalesMars</span><span className="text-[14px] text-site-err">Lead lost</span></div>
            <div className="h-1.5 rounded-full bg-[linear-gradient(90deg,#6e6058,#ff5b52)]" />
            <div className="mt-2.5 flex justify-between gap-4 text-[13px] text-site-sub"><span>Lead comes in</span><span>You reply hours later</span></div>
          </div>
          <div className="v3-cmp-card on">
            <div className="mb-4 flex items-center justify-between"><span className="v3-label text-site-ivory">With SalesMars</span><span className="text-[14px] text-site-ok">Qualified</span></div>
            <div className="relative h-1.5 rounded-full bg-[rgba(245,240,232,.08)]">
              <div className="h-1.5 w-[14%] rounded-full bg-site-mars" />
              <span className="absolute left-[14%] top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[#1d120d] bg-site-mars" />
            </div>
            <div className="mt-2.5 flex justify-between gap-4 text-[13px] text-site-sub"><span>Lead comes in</span><span className="text-right font-medium text-site-ivory">AI calls and qualifies in under 5 min</span></div>
            <ol className="mt-5 grid grid-cols-3 border-t border-[var(--v-line)] text-[14px] leading-[20px]">
              {["Calls the lead", "Asks your questions", "Hands you hot ones"].map((t, i) => <li key={t} className={`pt-3.5 ${i ? "border-l border-[var(--v-line)] pl-3.5" : "pr-3.5"}`}>{t}</li>)}
            </ol>
          </div>
        </div>
      </div>
      <p className="v3-source"><span className="font-medium text-site-sub">Source:</span> Lead Response Management Study (MIT / InsideSales.com): leads contacted within 5 minutes were 21× more likely to be qualified than those contacted after 30 minutes.</p>
    </div>
  </section>);
}

/* 02 VIDEO: thumbnail until play; the play control is a quiet pill in the corner. */
const VIDEO_ID = "H9GL1IqewFU";
export function ProductVideo() {
  const [playing, setPlaying] = useState(false);
  return (<section id="watch" aria-labelledby="watchh" className="v3-sec border-t border-site-line">
    <div className="wrap">
      <Head id="watchh" a="Watch SalesMars work a lead" b="from start to finish." />
      <div className="v3-frame">
        <div className="v3-inner relative aspect-video w-full bg-site-surface">
          {playing
            ? <iframe className="absolute inset-0 h-full w-full" src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0&modestbranding=1`} title="SalesMars product video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
            : <button type="button" onClick={() => setPlaying(true)} aria-label="Play the SalesMars product video" className="group absolute inset-0 h-full w-full cursor-pointer">
                <img src="/site/product-video.jpg" width="1280" height="720" alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
                <span aria-hidden="true" className="v3-play"><span><svg width="13" height="13" viewBox="0 0 24 24" fill="#f5f0e8"><path d="M7 4v16l13-8z" /></svg></span>Play video</span>
              </button>}
        </div>
      </div>
    </div>
  </section>);
}

/* 03 SUPERINTELLIGENCE: the orbit moment, then the app preview. */
export function Superintelligence() {
  return (<OrbitSection tagline="It runs your pipeline day and night, even when you’re not watching" title={<h2 id="super" className="v3-h2 mx-auto mb-4 max-w-[900px]">More deals from the leads you already have, <span className="dim">and hours back every week.</span></h2>}>
    <div className="wrap relative pb-4">
      <div className="flex flex-col gap-6 pb-14 lg:flex-row lg:items-end lg:justify-between">
        <p className="v3-lead max-w-[620px]">SalesMars doesn’t just track your leads. It understands your business, builds your sales strategy, drives execution, and keeps your pipeline moving, even when you’re not watching.</p>
        <div className="flex flex-none flex-col gap-3 sm:flex-row">
          <SignupLink plan="free" className="v3-btn v3-pri">Start free</SignupLink>
          <a href="#how-it-works" className="v3-btn v3-sec-btn">Explore SalesMars</a>
        </div>
      </div>
      <AppMock />
    </div>
  </OrbitSection>);
}

/* 04 PROBLEM */
export function Problem() {
  const items = [
    ["Leads arrive when you’re busy", "In a client meeting, on a call, or asleep. Nobody responds in time, and the prospect moves on to someone faster.", <path key="i" d="M13 2L5 14h6l-1 8 8-12h-6z" />],
    ["Follow-ups slip through", "WhatsApp messages, spreadsheets and scattered notes. Nobody remembers who needs a second call, when to follow up, or what was promised.", <><rect key="a" x="4" y="4" width="16" height="16" rx="3" /><path key="b" d="M8.5 12l2.5 2.5 4.5-5" /></>],
    ["You can’t see where deals stall", "Sales slow down, but you can’t tell which stage, lead source or team habit is making opportunities disappear.", <path key="i" d="M6 20v-5M11 20v-9M16 20V8M21 20V4" />],
  ];
  return (<section aria-labelledby="problem" className="relative overflow-hidden bg-[linear-gradient(105deg,#1a0806_0%,#3a0f07_38%,#8a2a0c_70%,#e2560f_100%)]">
    <div aria-hidden="true" className="absolute inset-y-0 right-0 hidden w-[48%] [mask-image:linear-gradient(to_right,transparent,black_30%)] lg:block">
      <Image src="/site/rider.webp" alt="" fill sizes="48vw" className="object-cover object-[center_20%]" />
    </div>
    <div aria-hidden="true" className="relative h-[340px] [mask-image:linear-gradient(to_bottom,black_60%,transparent)] sm:h-[420px] lg:hidden">
      <Image src="/site/rider.webp" alt="" fill sizes="100vw" className="object-cover object-[center_12%]" />
    </div>
    <div className="wrap relative -mt-16 pb-16 md:pb-28 lg:mt-0 lg:pt-28">
      <div className="max-w-[660px]">
        <h2 id="problem" className="v3-h2 sm mb-10">You don’t have a lead problem. <span className="dim !text-[rgba(245,240,232,.6)]">You have a response‑time problem.</span></h2>
        <div className="flex flex-col">
          {items.map(([t, d, ic], n) => (<div key={t} className={`flex gap-5 py-5 ${n ? "border-t border-[rgba(255,154,48,0.18)]" : ""}`}>
            <span className="mt-1 flex-none text-site-amber"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ic}</svg></span>
            <span>
              <h3 className="mb-1.5 text-xl font-medium leading-7 tracking-[-0.02em]">{t}</h3>
              <p className="text-[16px] leading-[24px] text-site-ivory/80">{d}</p>
            </span>
          </div>))}
        </div>
        <a href="/calculator" className="rf-link group mt-6 inline-flex min-h-[44px] items-center gap-3 text-base font-medium leading-6">
          <span className="rf-underline">Your next lost deal might already be sitting in your pipeline.</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none transition-transform duration-200 group-hover:translate-x-1"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </a>
      </div>
    </div>
  </section>);
}

/* 06 HOW IT WORKS */
export function HowItWorks() {
  const steps = [
    ["A lead comes in", "From your ads, website form or sheet. SalesMars sees it instantly."],
    ["The AI calls within minutes", "A natural voice agent calls in your business’s name, day or night."],
    ["It asks your questions", "Budget, timeline, need, decision-maker. Whatever matters to you."],
    ["You get the hot ones", "Qualified leads land in your pipeline with a call summary. The rest get followed up."],
  ];
  return (<section id="how-it-works" aria-labelledby="howh" className="v3-sec border-y border-site-line bg-site-bg2">
    <div className="wrap">
      <Head id="howh" a="From new lead" b="to qualified in minutes." />
      <ol className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map(([t, d], i) => (<li key={t} className="relative pt-6">
          <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-site-line" />
          <span aria-hidden="true" className="absolute left-0 top-0 h-[2px] bg-site-mars" style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
          <h3 className="mb-2 text-[20px] font-[450] leading-[28px] tracking-[-0.02em]">{t}</h3>
          <p className="max-w-[34ch] text-[16px] leading-[24px] text-site-sub">{d}</p>
        </li>))}
      </ol>
    </div>
  </section>);
}

/* 08 CREW: the SalesMars icon in motion; each turn adds an agent and what it executes. */
const AGENTS = [
  ["Qualification agent", "Calls and qualifies every new lead", "Calls every new lead within minutes, day or night, asks your questions and tells you who's ready to buy."],
  ["Follow-up agent", "Follows up at every stage", "Assigns follow-ups, nudges anyone who's behind, and keeps every lead moving, even when you're not watching."],
  ["Insights agent", "Spots bottlenecks and reports", "Spots where deals stall, which sources go cold and which habits cost you, before it shows in revenue."],
];
function MarsCore({ added }) {
  return (<div className="v3-core" aria-hidden="true">
    <svg viewBox="0 0 200 200" className="v3-core-svg">
      <ellipse cx="100" cy="100" rx="92" ry="30" className="v3-core-ring" transform="rotate(-14 100 100)" />
      <defs><clipPath id="v3-core-clip"><circle cx="100" cy="100" r="46" /></clipPath></defs>
      <circle cx="100" cy="100" r="46" fill="#FF5A1F" />
      <g clipPath="url(#v3-core-clip)"><g className="v3-core-band"><path d="M40 118 Q100 150 160 96" fill="none" stroke="#100806" strokeWidth="9" /></g></g>
    </svg>
    {AGENTS.map((_, i) => <span key={i} className={`v3-sat v3-sat-${i}${i < added ? " on" : ""}`}><i /></span>)}
    <span key={added} className="v3-core-pulse" />
  </div>);
}
export function Crew() {
  const ref = useRef(null);
  const [added, setAdded] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || typeof IntersectionObserver === "undefined") { setAdded(AGENTS.length); return undefined; }
    let timer = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || timer) return;
      let n = 0;
      timer = window.setInterval(() => { n += 1; setAdded(n); if (n >= AGENTS.length) window.clearInterval(timer); }, 1300);
      io.disconnect();
    }, { threshold: 0.35 });
    io.observe(el);
    return () => { io.disconnect(); window.clearInterval(timer); };
  }, []);
  return (<section aria-labelledby="crew" className="v3-sec border-t border-site-line">
    <div className="wrap">
      <Head id="crew" a="Build a sales team" b="that runs the pipeline." />
      <div ref={ref} className="grid gap-2 lg:grid-cols-[1fr_1fr]">
        <div className="v3-panel flex flex-col justify-between gap-8 p-7 md:p-10">
          <MarsCore added={added} />
          <div>
            <p className="v3-label mb-2" aria-live="polite">{added < AGENTS.length ? `AI Manager · adding agent ${added + 1} of ${AGENTS.length}` : `AI Manager · ${AGENTS.length} agents running`}</p>
            <h3 className="v3-h3 mb-3">The brain behind your sales</h3>
            <p className="v3-body max-w-[46ch]">Learns your business, builds the strategy, plans every day and asks for your approval before anything important goes out. Just chat with it.</p>
          </div>
        </div>
        <ol className="grid gap-2 [grid-template-rows:repeat(3,1fr)]">
          {AGENTS.map(([role, line, exec], i) => (<li key={role} className={`v3-panel v3-agent${i < added ? " on" : ""}${i === added - 1 ? " new" : ""}`}>
            <div className="flex items-center justify-between gap-4">
              <span className="v3-label">{role}</span>
              <span className="v3-agent-state">{i < added ? (i === added - 1 && added < AGENTS.length ? "Just added" : "Running") : "Waiting"}</span>
            </div>
            <h3 className="mt-3 text-[20px] font-[450] leading-[28px] tracking-[-0.02em]">{line}</h3>
            <p className="v3-body mt-1.5">{exec}</p>
          </li>))}
        </ol>
      </div>
    </div>
  </section>);
}

/* 09 INDUSTRIES: every industry stacked, image side alternating */
const INDUSTRIES = [
  ["consultants", "Consultants", "Spend your time with clients, not chasing enquiries.", ["Discovery calls booked only with prospects who have the budget and the need.", "Every enquiry called back within minutes, even while you’re with a client.", "A short brief before each call: their goals, budget and timeline."], "A consultant in a red jacket and helmet at a table, checking a qualified lead on a phone"],
  ["agencies", "Agencies", "Keep the team on client work while leads still get a fast reply.", ["Every enquiry from your site and ads qualified before it reaches your calendar.", "Leads, discovery calls, proposals and projects in one pipeline.", "Follow-ups shared across the team, so nothing slips between people."], "An agency founder in a helmet at a conference table with the team working around them"],
  ["ai-native", "AI-native startups", "Sell like a full sales team before you hire one.", ["Demo requests called back in minutes, not tomorrow.", "Leads scored on fit and intent, so founders only take the right calls.", "Daily numbers on calls, meetings and conversion, in one view."], "A founder in a helmet at a desk with several monitors and laptops"],
  ["real-estate", "Real estate", "Reach buyers while they’re still deciding.", ["Portal and ad enquiries qualified on budget, location and timeline.", "Site visits booked straight into your team’s calendar.", "Listings, showings, offers and closing tracked in one pipeline."], "A real estate agent in a helmet standing with arms crossed in front of a tower project model"],
];
export function Industries() {
  const [open, setOpen] = useState(0);
  return (<section id="industries" aria-labelledby="ind" className="v3-sec border-y border-site-line bg-site-bg2">
    <div className="wrap">
      <Head id="ind" a="Founders whose time is worth more" b="than chasing leads." />
      <div className="v3-board">
        <div className="v3-tabs" role="tablist" aria-label="Industries">
          {INDUSTRIES.map(([key, t], i) => (<button key={key} type="button" role="tab" id={`it-${key}`} aria-selected={i === open} aria-controls={`ip-${key}`} onClick={() => setOpen(i)}>
            <span className="mono">{String(i + 1).padStart(2, "0")}</span><b>{t}</b>
          </button>))}
        </div>
        {INDUSTRIES.map(([key, t, intro, points, alt], i) => (<div key={key} id={`ip-${key}`} role="tabpanel" aria-labelledby={`it-${key}`} hidden={i !== open} className="v3-swap">
          <div className="v3-board-body">
            <div className="lead-col">
              <h3 className="v3-label mb-4">For {t}</h3>
              <p className="v3-board-say">{intro}</p>
            </div>
            <ul className="pts">{points.map((pt) => <li key={pt}>{pt}</li>)}</ul>
          </div>
          <div className="v3-board-media v3-field">
            <Guides />
            <div className="v3-photo"><Image src={`/site/industry-${key}.webp`} alt={alt} fill sizes="(min-width:1024px) 1000px, 100vw" className="object-cover" /></div>
          </div>
        </div>))}
      </div>
    </div>
  </section>);
}

/* Analytics preview: example numbers, drawn as real charts. */
function AnalyticsMock() {
  const max = Math.max(...DAYS.map((d) => d[1]));
  return (<div className="v3-mock mt-8" role="img" aria-label="Example analytics: leads and meetings over the last 7 days, and leads by source">
    <header className="flex items-center justify-between"><span>This Week</span><span className="flex gap-3 text-[12px] font-normal text-site-sub"><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-site-mars" />Leads</span><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-site-ok" />Meetings</span></span></header>
    <div className="grid grid-cols-3 border-b border-[var(--v-line)]">
      {[["141", "Leads called", "+18%"], ["38%", "Qualified", "+6%"], ["14", "Meetings", "+3"]].map(([n, l, d], i) => (<div key={l} className={`px-[18px] py-3.5 ${i ? "border-l border-[var(--v-line)]" : ""}`}>
        <p className="text-[24px] font-[450] leading-7 tracking-[-0.03em] tabular-nums">{n}</p>
        <p className="text-[12px] text-site-sub">{l} <span className="font-medium text-site-ok">{d}</span></p>
      </div>))}
    </div>
    <div className="grid gap-5 p-[18px] sm:grid-cols-[1.3fr_1fr]">
      <div>
        <p className="mb-2 text-[12px] text-site-sub">Leads and meetings, last 7 days</p>
        <div className="flex h-[104px] items-end gap-2">
          {DAYS.map(([d, l, m]) => (<div key={d} className="flex flex-1 flex-col items-center gap-1">
            <div className="flex h-[86px] w-full items-end justify-center gap-[3px]">
              <span className="v3-barv w-[46%] bg-site-mars" style={{ height: `${(l / max) * 100}%` }} />
              <span className="v3-barv w-[30%] bg-site-ok" style={{ height: `${(m / max) * 100 * 3}%` }} />
            </div>
            <span className="text-[11px] text-site-sub">{d}</span>
          </div>))}
        </div>
      </div>
      <div>
        <p className="mb-2 text-[12px] text-site-sub">Leads by source</p>
        <div className="flex flex-col gap-2.5">
          {SOURCES.map(([src, v]) => (<div key={src} className="grid grid-cols-[96px_1fr_32px] items-center gap-2 text-[12px]">
            <span className="truncate text-site-sub">{src}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-[rgba(245,240,232,.08)]"><span className="block h-full rounded-full bg-site-mars" style={{ width: `${v}%` }} /></span>
            <span className="text-right font-medium tabular-nums">{v}%</span>
          </div>))}
        </div>
      </div>
    </div>
  </div>);
}

/* 10 FEATURES: a list on the left, the chosen feature on the right */
export function Features() {
  const [open, setOpen] = useState(0);
  const f = FEATURES[open];
  return (<section aria-labelledby="feat" className="v3-sec border-t border-site-line">
    <div className="wrap">
      <Head id="feat" a="Everything you need" b="to close more deals." side={<p className="v3-body">A connected workspace for every lead, conversation, and next action.</p>} />
      <div className="v3-feat">
        <div className="v3-panel v3-feat-nav" role="tablist" aria-label="Features">
          {FEATURES.map((x, i) => (<button key={x.name} type="button" role="tab" id={`ft-${i}`} aria-selected={i === open} aria-controls="fv" onClick={() => setOpen(i)}>
            <span>{x.name}</span><span className="mono">{String(i + 1).padStart(2, "0")}</span>
          </button>))}
        </div>
        <div className="v3-frame v3-feat-view">
          <div className="v3-inner v3-field">
            <Guides />
            <div key={open} id="fv" role="tabpanel" aria-labelledby={`ft-${open}`} className="v3-content v3-swap">
              <h3 className="v3-h3 mb-3">{f.name}</h3>
              <p className="max-w-[520px] text-[16px] leading-[1.6] text-[#d9cabd]">{f.text}</p>
              <ul className="v3-tags">{f.tags.map((t) => <li key={t}>{t}</li>)}</ul>
              {f.view === "dashboard" ? <AnalyticsMock /> : <div className="v3-mock mt-10">
                <header>{f.card}</header>
                {f.rows.slice(0, 3).map(([t, s]) => <div key={t} className="r"><span>{t}</span><span>{s}</span></div>)}
              </div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>);
}

/* 12 FAQ */
export function FaqSection() {
  return (<section id="faq" aria-labelledby="faqh" className="v3-sec">
    <div className="wrap grid gap-8 lg:grid-cols-[1fr_2fr] lg:gap-16">
      <h2 id="faqh" className="v3-h2">Questions, <span className="dim">answered.</span></h2>
      <div className="max-w-[820px]"><Faq /></div>
    </div>
  </section>);
}

/* 13 FINAL CTA: the one ivory panel */
export function FinalCta() {
  return (<section aria-labelledby="final" className="wrap">
    <div className="rf-invert mb-24 grid gap-8 rounded-[28px] px-6 py-12 md:px-14 md:py-20 lg:grid-cols-[1fr_auto] lg:items-end lg:gap-16">
      <div>
        <h2 id="final" className="v3-h2 mb-5 max-w-[760px]">Your next lead is coming in. <span className="block text-[rgba(16,8,6,.5)]">Will anyone answer it?</span></h2>
        <p className="v3-lead max-w-[560px] !text-[rgba(16,8,6,.72)]">Let SalesMars reply in minutes and keep your pipeline moving, so you can get back to strategy.</p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
        <SignupLink plan="free" className="v3-btn v3-pri w-full lg:w-[280px]">Start free: 5 AI calls included</SignupLink>
        <SetupButton className="btn-sec v3-btn w-full lg:w-[280px]">Book a done-for-you setup</SetupButton>
      </div>
    </div>
  </section>);
}
