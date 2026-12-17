import { useState } from "react";
import { SetupButton, SignupLink } from "../components/Links";
import { Faq } from "../components/Faq";
import { FillImage as Image } from "../components/FillImage";
import { Orbit, Ping, Pulse, Rova } from "../components/Robots";
import { OrbitSection } from "../refined/OrbitSection";
import { AppMock } from "../refined/Sections";
import { FEATURES } from "../refined/FeatureAccordion";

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
          <div className="flex flex-col gap-3 sm:flex-row">
            <a href="/calculator" className="v3-btn v3-sec-btn">Calculate your lead loss</a>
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
  return (<OrbitSection title={<h2 id="super" className="v3-h2 mx-auto mb-4 max-w-[900px]">Run your sales pipeline <span className="dim">the Superintelligence way.</span></h2>}>
    <div className="wrap relative pb-4">
      <div className="flex flex-col gap-6 pb-14 lg:flex-row lg:items-end lg:justify-between">
        <p className="v3-lead max-w-[620px]">SalesMars doesn’t just track your leads. It understands your business, builds your sales strategy, drives execution, and keeps your pipeline moving, even when you’re not watching.</p>
        <div className="flex flex-none flex-col gap-3 sm:flex-row">
          <SignupLink plan="free" className="v3-btn v3-pri">Get Early Access</SignupLink>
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

/* 08 CREW */
export function Crew() {
  const crew = [["Rova", "Calls and qualifies every new lead", <Rova key="r" />], ["Ping", "Follows up at every stage", <Ping key="p" />], ["Pulse", "Spots bottlenecks and reports", <Pulse key="u" />]];
  return (<section aria-labelledby="crew" className="v3-sec border-t border-site-line">
    <div className="wrap">
      <Head id="crew" a="An AI Manager that runs the pipeline," b="and a crew that does the work." />
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="v3-panel flex flex-col items-start justify-between gap-8 p-7 md:p-10">
          <Orbit />
          <div>
            <p className="v3-label mb-2">Orbit · AI Manager</p>
            <h3 className="v3-h3 mb-3">The brain behind your sales</h3>
            <p className="v3-body max-w-[46ch]">Learns your business, builds the strategy, plans every day and asks for your approval before anything important goes out. Just chat with it.</p>
          </div>
        </div>
        <div className="flex flex-col border-t border-site-line">
          {crew.map(([n, d, svg]) => (<div key={n} className="flex flex-1 items-center gap-5 border-b border-site-line py-4">
            <div className="flex w-[88px] flex-none justify-center">{svg}</div>
            <div>
              <h3 className="mb-1 text-[20px] font-[450] tracking-[-0.02em]">{n}</h3>
              <p className="v3-body">{d}</p>
            </div>
          </div>))}
        </div>
      </div>
    </div>
  </section>);
}

/* 09 INDUSTRIES: every industry stacked, image side alternating */
const INDUSTRIES = [
  ["consultants", "Consultants", "Spend your time with students, not chasing enquiries.", ["Discovery calls booked only with prospects who have the budget and the need.", "Every enquiry called back within minutes, even while you’re with a student.", "A short brief before each call: their goals, budget and timeline."], "A consultant in a red jacket and helmet at a table, checking a qualified lead on a phone"],
  ["agencies", "Agencies", "Keep the team on client work while leads still get a fast reply.", ["Every enquiry from your site and ads qualified before it reaches your calendar.", "Leads, discovery calls, proposals and projects in one pipeline.", "Follow-ups shared across the team, so nothing slips between people."], "An agency founder in a helmet at a conference table with the team working around them"],
  ["ai-native", "AI-native startups", "Sell like a full sales team before you hire one.", ["Demo requests called back in minutes, not tomorrow.", "Leads scored on fit and intent, so founders only take the right calls.", "Daily numbers on calls, meetings and conversion, in one view."], "A founder in a helmet at a desk with several monitors and laptops"],
  ["real-estate", "Real estate", "Reach buyers while they’re still deciding.", ["Portal and ad enquiries qualified on budget, location and timeline.", "Site visits booked straight into your team’s calendar.", "Listings, showings, offers and closing tracked in one pipeline."], "A real estate agent in a helmet standing with arms crossed in front of a tower project model"],
];
export function Industries() {
  return (<section id="industries" aria-labelledby="ind" className="v3-sec border-y border-site-line bg-site-bg2">
    <div className="wrap">
      <Head id="ind" a="Founders whose time is worth more" b="than chasing leads." />
      {INDUSTRIES.map(([key, t, intro, points, alt], n) => (<div key={key} className={`v3-ind ${n % 2 ? "flip" : ""}`}>
        <div className="v3-panel v3-ind-txt">
          <h3 className="v3-h3 mb-3">For {t}</h3>
          <p className="v3-lead !text-site-ivory">{intro}</p>
          <ul>{points.map((pt) => <li key={pt}>{pt}</li>)}</ul>
        </div>
        <div className="v3-frame v3-ind-img flex">
          <div className="v3-inner flex-1 bg-site-surface">
            <Image src={`/site/industry-${key}.webp`} alt={alt} fill sizes="(min-width:1024px) 58vw, 100vw" className="object-cover" />
          </div>
        </div>
      </div>))}
    </div>
  </section>);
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
              <div className="v3-mock mt-10">
                <header>{f.card}</header>
                {f.rows.slice(0, 3).map(([t, s]) => <div key={t} className="r"><span>{t}</span><span>{s}</span></div>)}
              </div>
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
