import { MarsRunner } from "./MarsRunner";
import { useState } from "react";
import { SignupLink, SetupButton } from "./Links";
import { Reveal } from "./Reveal";
import { Faq } from "./Faq";
import { Logo, Orbit, Ping, Pulse, Rova } from "./Robots";
import { COMPANY } from "../lib/company";
import { SiteLink as Link } from "./SiteLink";
import { OrbitSection } from "./OrbitSection";
import { FillImage as Image } from "./FillImage";
import { FeatureAccordion } from "./FeatureAccordion";
const Arrow = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6"/>
  </svg>);
function Band({ id, children, alt = false, label }) {
    return (<section id={id} aria-labelledby={label} className={alt ? "border-y border-site-hover bg-site-bg2" : ""}>
      <div className="wrap py-16 md:py-28">{children}</div>
    </section>);
}
function Head({ eyebrow, title, id, wide = false }) {
    return (<Reveal>
      <p className="eyebrow">{eyebrow}</p>
      <h2 id={id} className={`h2 mb-12 ${wide ? "" : "max-w-[760px]"}`}>{title}</h2>
    </Reveal>);
}
/* PRODUCT VIDEO: a light thumbnail until the visitor presses play, so the page stays fast and nothing shifts. */
const VIDEO_ID = "H9GL1IqewFU";
export function ProductVideo() {
    const [playing, setPlaying] = useState(false);
    return (<Band id="watch" label="watchh">
      <Head id="watchh" eyebrow="SEE IT IN ACTION" title="Watch SalesMars work a lead from start to finish."/>
      <Reveal>
        <div className="relative mx-auto aspect-video w-full max-w-[960px] overflow-hidden rounded-[22px] border border-site-line bg-site-surface shadow-[0_30px_80px_rgba(255,90,31,0.12)]">
          {playing
            ? <iframe className="absolute inset-0 h-full w-full" src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0&modestbranding=1`} title="SalesMars product video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/>
            : <button type="button" onClick={() => setPlaying(true)} aria-label="Play the SalesMars product video" className="group absolute inset-0 h-full w-full cursor-pointer">
                <img src="/site/product-video.jpg" width="1280" height="720" alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100"/>
                <span aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(16,8,6,0)_30%,rgba(16,8,6,0.55)_100%)]"/>
                <span aria-hidden="true" className="absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-site-mars shadow-[0_0_0_10px_rgba(255,90,31,0.18)] transition-transform group-hover:scale-105">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="#100806" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
                </span>
              </button>}
        </div>
      </Reveal>
    </Band>);
}
/* 01 HERO */
export function Hero() {
    return (<section aria-labelledby="hero" className="relative overflow-hidden bg-[radial-gradient(ellipse_55%_70%_at_85%_45%,rgba(255,90,31,0.15),rgba(16,8,6,0)_70%)]">
      <svg aria-hidden="true" width="100%" height="100%" className="absolute inset-0">
        <defs><pattern id="hmGrid" width="64" height="64" patternUnits="userSpaceOnUse"><path d="M64 0H0V64" fill="none" stroke="#F5F0E8" strokeOpacity="0.035"/></pattern></defs>
        <rect width="100%" height="100%" fill="url(#hmGrid)"/>
      </svg>
      <div className="wrap relative">
        <div className="grid items-center gap-10 py-16 md:py-24 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <div>
            <p className="mb-6 inline-flex rounded-full border border-site-amber/45 bg-site-surface px-3.5 py-1.5 text-xs font-semibold tracking-[0.1em] text-site-amber">
              FOR FOUNDERS WHO SHOULD BE THINKING, NOT CHASING
            </p>
            <h1 id="hero" className="mb-6 text-[36px] font-extrabold leading-[42px] tracking-[-0.03em] md:text-[48px] md:leading-[54px] xl:text-[60px] xl:leading-[64px]">
              Qualify every lead in <span className="text-site-mars">5 minutes</span>, while you focus on strategy.
            </h1>
            <p className="mb-9 max-w-[540px] text-lg leading-7 text-site-sub">
              SalesMars is an AI sales team for busy founders. It calls every new lead, asks your questions, follows up and moves deals through your pipeline, day and night.
            </p>
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <SignupLink plan="free" className="btn-pri h-14 px-7 text-base shadow-[0_12px_32px_rgba(255,90,31,0.3)]">
                Start free: 5 AI calls included<Arrow />
              </SignupLink>
              <a href="/calculator" className="btn-sec h-14 px-7 text-base">Calculate your lead loss</a>
            </div>
            <p className="text-[13px] leading-[18px] text-site-sub">Works on web and on your phone. Set up in about 5 minutes.</p>
          </div>
          <div role="img" aria-label="Lead response with and without SalesMars" className="grid gap-4">
            <div className="card p-6">
              <div className="mb-4 flex items-center justify-between">
                <p className="text-xs font-semibold tracking-[0.08em] text-site-sub">WITHOUT SALESMARS</p>
                <p className="rounded-full border border-site-err px-2.5 py-1 text-xs font-medium text-site-err">✕ Lead lost</p>
              </div>
              <div className="h-2 rounded-full bg-[linear-gradient(90deg,#817268,#FF5B52)]"/>
              <div className="mt-2.5 flex justify-between text-[13px] text-site-sub"><span>Lead comes in</span><span>You reply hours later</span></div>
            </div>
            <div className="rounded-[18px] border border-site-mars/50 bg-[linear-gradient(135deg,#24120D,#1D1411)] p-6 shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
              <div className="mb-4 flex items-center justify-between">
                <p className="text-xs font-semibold tracking-[0.08em] text-site-amber">WITH SALESMARS</p>
                <p className="rounded-full border border-site-ok px-2.5 py-1 text-xs font-medium text-site-ok">✓ Qualified</p>
              </div>
              <div className="relative h-2 rounded-full bg-site-hover">
                <div className="h-2 w-[14%] rounded-full bg-site-mars"/>
                <span className="pulse absolute left-[14%] -top-1 -ml-2 h-4 w-4 rounded-full bg-site-mars shadow-[0_0_0_4px_rgba(255,90,31,0.25)]"/>
              </div>
              <div className="mt-2.5 flex justify-between gap-3 text-[13px] text-site-sub"><span>Lead comes in</span><span className="text-right font-semibold text-site-ivory">AI calls and qualifies in under 5 min</span></div>
              <div className="mt-5 grid grid-cols-3 gap-2 text-[13px]">
                {["Calls the lead", "Asks your questions", "Hands you hot ones"].map((t) => <div key={t} className="rounded-[10px] bg-site-hover px-3 py-2.5">{t}</div>)}
              </div>
            </div>
          </div>
        </div>
        <p className="border-t border-site-line pb-7 pt-5 text-[13px] leading-5 text-site-sub">
          <span className="font-medium text-site-ivory">Source:</span> Lead Response Management Study (MIT / InsideSales.com): leads contacted within 5 minutes were 21× more likely to be qualified than those contacted after 30 minutes.
        </p>
      </div>
    </section>);
}
/* 02 SUPERINTELLIGENCE */
export function Superintelligence() {
    return (<OrbitSection>
      <div className="wrap relative pb-4">
        <Reveal className="pb-14 text-center">
          <p className="mx-auto mb-8 max-w-[660px] text-lg leading-7 text-site-sub">
            SalesMars doesn’t just track your leads. It understands your business, builds your sales strategy, drives execution, and keeps your pipeline moving, even when you’re not watching.
          </p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <SignupLink plan="free" className="btn-pri h-14 px-7 text-base">Get Early Access</SignupLink>
            <a href="#how-it-works" className="btn-sec h-14 px-7 text-base">Explore SalesMars</a>
          </div>
        </Reveal>
        <AppMock />
      </div>
    </OrbitSection>);
}
function AppMock() {
    return (<div role="img" aria-label="SalesMars app: AI Manager chat with today’s plan and live agent activity" className="mx-auto mb-16 max-w-[1080px] rounded-[18px] bg-[linear-gradient(180deg,rgba(255,154,48,0.6),rgba(58,42,35,0.5)_40%,rgba(58,42,35,0.2))] p-px md:mb-28">
      <div className="overflow-hidden rounded-[17px] bg-site-bg2 shadow-[0_40px_120px_rgba(0,0,0,0.6)]">
        <div className="flex h-10 items-center gap-2 border-b border-site-line bg-site-surface px-4">
          {[0, 1, 2].map((i) => <span key={i} className="h-2.5 w-2.5 rounded-full bg-site-line"/>)}
          <span className="ml-3 text-xs text-site-sub">SalesMars · AI Manager</span>
        </div>
        <div className="grid min-h-[360px] md:grid-cols-[1fr_240px] lg:grid-cols-[180px_1fr_260px]">
          <div className="hidden flex-col gap-1 border-r border-site-line px-3 py-4 text-[13px] text-site-sub lg:flex">
            <span className="rounded-lg bg-site-hover px-2.5 py-2 text-site-ivory">AI Manager</span>
            {["Leads", "Follow-ups", "AI crew", "Reports"].map((t) => <span key={t} className="px-2.5 py-2">{t}</span>)}
          </div>
          <div className="flex flex-col gap-3 p-5 text-sm leading-5">
            <div className="max-w-[75%] self-end rounded-[14px_14px_4px_14px] bg-site-hover px-3.5 py-2.5">How did yesterday go?</div>
            <div className="max-w-[85%] rounded-[14px_14px_14px_4px] border border-site-mars/40 bg-[linear-gradient(135deg,#24120D,#1D1411)] p-3.5">
              <span className="mb-1.5 block text-[11px] font-semibold tracking-[0.08em] text-site-amber">AI MANAGER</span>
              14 new leads, all called within 5 minutes. 6 qualified, 3 meetings booked. 2 follow-up emails need your approval.
            </div>
            <div className="flex gap-2 text-[13px]">
              <span className="rounded-full border border-site-mars px-3 py-2">Approve both</span>
              <span className="rounded-full border border-site-line px-3 py-2 text-site-sub">Show me first</span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {[["NEW", 14], ["QUALIFIED", 6], ["MEETINGS", 3]].map(([l, n]) => (<div key={l} className="rounded-xl border border-site-line bg-site-surface p-3"><p className="text-[11px] text-site-sub">{l}</p><p className="mt-1 text-xl font-bold">{n}</p></div>))}
            </div>
          </div>
          <div className="hidden flex-col gap-3.5 border-l border-site-line px-4 py-5 text-[13px] leading-[18px] md:flex">
            <p className="text-[11px] font-semibold tracking-[0.08em] text-site-sub">LIVE ACTIVITY</p>
            {[["Rova is calling a new lead", "Executing", "bg-site-mars pulse"], ["Ping sent 4 follow-ups", "Completed", "bg-site-ok"], ["A lead asked about pricing", "Needs your answer", "bg-site-warn"]].map(([t, s, c]) => (<div key={t} className="flex gap-2.5"><span className={`mt-[5px] h-2 w-2 flex-none rounded-full ${c}`}/><div>{t}<div className="text-site-sub">{s}</div></div></div>))}
          </div>
        </div>
      </div>
    </div>);
}
/* 03 PROBLEM */
export function Problem() {
    const items = [
        ["Leads arrive when you’re busy", "In a client meeting, on a call, or asleep. Nobody responds in time, and the prospect moves on to someone faster.", <path key="i" d="M13 2L5 14h6l-1 8 8-12h-6z"/>],
        ["Follow-ups slip through", "WhatsApp messages, spreadsheets and scattered notes. Nobody remembers who needs a second call, when to follow up, or what was promised.", <><rect key="a" x="4" y="4" width="16" height="16" rx="3"/><path key="b" d="M8.5 12l2.5 2.5 4.5-5"/></>],
        ["You can’t see where deals stall", "Sales slow down, but you can’t tell which stage, lead source or team habit is making opportunities disappear.", <path key="i" d="M6 20v-5M11 20v-9M16 20V8M21 20V4"/>],
    ];
    return (<section aria-labelledby="problem" className="relative overflow-hidden bg-[linear-gradient(105deg,#1a0806_0%,#3a0f07_38%,#8a2a0c_70%,#e2560f_100%)]">
      {/* Artwork: fades into the background on its left edge */}
      <div aria-hidden="true" className="absolute inset-y-0 right-0 hidden w-[48%] [mask-image:linear-gradient(to_right,transparent,black_30%)] lg:block">
        <Image src="/site/rider.webp" alt="" fill sizes="48vw" className="object-cover object-[center_20%]"/>
      </div>
      {/* Phones and tablets: the rider as a cover image above the text */}
      <div aria-hidden="true" className="relative h-[340px] [mask-image:linear-gradient(to_bottom,black_60%,transparent)] sm:h-[420px] lg:hidden">
        <Image src="/site/rider.webp" alt="" fill sizes="100vw" className="object-cover object-[center_12%]"/>
      </div>
      <div className="wrap relative -mt-16 pb-16 md:pb-28 lg:mt-0 lg:pt-28">
        <div className="max-w-[560px]">
          <Reveal>
            <span aria-hidden="true" className="mb-6 block h-[3px] w-14 rounded-full bg-site-mars shadow-[0_0_12px_rgba(255,90,31,0.9)]"/>
            <h2 id="problem" className="h2 mb-10">
              You don’t have a lead problem.<br />You have a <span className="text-site-mars"><span className="whitespace-nowrap">response-time</span> problem.</span>
            </h2>
          </Reveal>
          <div className="flex flex-col">
            {items.map(([t, d, ic], n) => (<Reveal key={t} className={`flex gap-5 py-5 ${n ? "border-t border-[rgba(255,154,48,0.18)]" : ""}`}>
                <span className="flex h-16 w-16 flex-none items-center justify-center rounded-[14px] border-2 border-site-amber/80 bg-site-space/40 text-site-amber shadow-[0_0_18px_rgba(255,154,48,0.45)]">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ic}</svg>
                </span>
                <span>
                  <h3 className="mb-1.5 text-xl font-semibold leading-7">{t}</h3>
                  <p className="text-[15px] leading-[22px] text-site-ivory/80">{d}</p>
                </span>
              </Reveal>))}
          </div>
          <Reveal>
            <a href="/calculator" className="mt-8 flex items-center justify-between gap-4 rounded-full border-2 border-site-amber/80 bg-site-space/50 px-7 py-4 text-base font-semibold leading-6 shadow-[0_0_26px_rgba(255,120,40,0.55)] transition-colors hover:bg-site-space/70">
              Your next lost deal might already be sitting in your pipeline.
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 6l6 6-6 6M12 6l6 6-6 6"/></svg>
            </a>
          </Reveal>
        </div>
      </div>
    </section>);
}
/* 04 HOW IT WORKS */
export function HowItWorks() {
    const steps = [
        ["A lead comes in", "From your ads, website form or sheet. SalesMars sees it instantly."],
        ["The AI calls within minutes", "A natural voice agent calls in your business’s name, day or night."],
        ["It asks your questions", "Budget, timeline, need, decision-maker. Whatever matters to you."],
        ["You get the hot ones", "Qualified leads land in your pipeline with a call summary. The rest get followed up."],
    ];
    return (<Band id="how-it-works" alt label="howh">
      <Head id="howh" eyebrow="HOW IT WORKS" title="From new lead to qualified in minutes." wide/>
      <ol className="relative grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <span aria-hidden="true" className="absolute left-6 right-6 top-[42px] hidden h-px bg-[linear-gradient(90deg,#3A2A23,#FF5A1F)] lg:block"/>
        {steps.map(([t, d], i) => {
            const last = i === steps.length - 1;
            return (<li key={t} className={`relative rounded-[18px] border p-6 ${last ? "border-site-mars/50 bg-[linear-gradient(135deg,#24120D,#1D1411)]" : "border-site-line bg-site-surface"}`}>
              <span className={`inline-flex h-9 w-9 items-center justify-center rounded-[10px] font-bold ${last ? "bg-site-mars text-site-space" : "bg-site-hover text-site-amber"}`}>{i + 1}</span>
              <h3 className="mb-2 mt-4 text-lg font-semibold leading-[26px]">{t}</h3>
              <p className="text-sm leading-[21px] text-site-sub">{d}</p>
            </li>);
        })}
      </ol>
    </Band>);
}
/* 06 CREW */
export function Crew() {
    const crew = [["Rova", "Calls and qualifies every new lead", <Rova key="r"/>], ["Ping", "Follows up at every stage", <Ping key="p"/>], ["Pulse", "Spots bottlenecks and reports", <Pulse key="u"/>]];
    return (<Band label="crew">
      <Head id="crew" eyebrow="YOUR AI SALES TEAM" title="An AI Manager that runs the pipeline, and a crew that does the work."/>
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Reveal className="flex flex-col items-start gap-6 rounded-[24px] border border-site-amber/45 bg-[linear-gradient(135deg,#24120D,#1D1411)] p-7 sm:flex-row sm:items-center">
          <Orbit />
          <div>
            <p className="mb-1 text-xs font-semibold tracking-[0.08em] text-site-amber">ORBIT · AI MANAGER</p>
            <h3 className="mb-2 text-2xl font-bold leading-8">The brain behind your sales</h3>
            <p className="text-[15px] leading-[22px] text-site-sub">Learns your business, builds the strategy, plans every day and asks for your approval before anything important goes out. Just chat with it.</p>
          </div>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-3">
          {crew.map(([n, d, svg]) => (<Reveal key={n} className="card p-5 text-center">
              <div className="flex justify-center">{svg}</div>
              <h3 className="mb-1 mt-2 text-lg font-bold">{n}</h3>
              <p className="text-[13px] leading-[18px] text-site-sub">{d}</p>
            </Reveal>))}
        </div>
      </div>
    </Band>);
}
/* 07 INDUSTRIES */
export function Industries() {
    const items = [
        ["consultants", "Consultants", "Spend your time with students, not chasing enquiries.", [
                "Discovery calls booked only with prospects who have the budget and the need.",
                "Every enquiry called back within minutes, even while you’re with a student.",
                "A short brief before each call: their goals, budget and timeline.",
            ], "A consultant in a red jacket and helmet at a table, checking a qualified lead on a phone", "M4 7h16v12H4zM9 7V5h6v2"],
        ["agencies", "Agencies", "Keep the team on client work while leads still get a fast reply.", [
                "Every enquiry from your site and ads qualified before it reaches your calendar.",
                "Leads, discovery calls, proposals and projects in one pipeline.",
                "Follow-ups shared across the team, so nothing slips between people.",
            ], "An agency founder in a helmet at a conference table with the team working around them", "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6M2 20c0-3 3-5 6-5s6 2 6 5M16 15c3 0 6 2 6 5"],
        ["ai-native", "AI-native startups", "Sell like a full sales team before you hire one.", [
                "Demo requests called back in minutes, not tomorrow.",
                "Leads scored on fit and intent, so founders only take the right calls.",
                "Daily numbers on calls, meetings and conversion, in one view.",
            ], "A founder in a helmet at a desk with several monitors and laptops", "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM19 16l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"],
        ["real-estate", "Real estate", "Reach buyers while they’re still deciding.", [
                "Portal and ad enquiries qualified on budget, location and timeline.",
                "Site visits booked straight into your team’s calendar.",
                "Listings, showings, offers and closing tracked in one pipeline.",
            ], "A real estate agent in a helmet standing with arms crossed in front of a tower project model", "M3 21h18M5 21V9l7-5 7 5v12M10 21v-6h4v6"],
    ];
    return (<Band id="industries" alt label="ind">
      <Head id="ind" eyebrow="BUILT FOR" title="Founders whose time is worth more than chasing leads."/>
      <div className="overflow-hidden rounded-[20px] border border-site-line">
        {items.map(([key, t, intro, points, alt, icon], n) => (<Reveal key={key} className={`grid lg:grid-cols-2 ${n ? "border-t border-site-line" : ""}`}>
            <div className={`flex flex-col justify-center p-6 md:p-12 ${n % 2 ? "lg:order-2 lg:border-l lg:border-site-line" : "lg:border-r lg:border-site-line"}`}>
              <span aria-hidden="true" className="mb-5 flex h-14 w-14 items-center justify-center rounded-[14px] border-2 border-site-amber/80 bg-site-space/40 text-site-amber shadow-[0_0_18px_rgba(255,154,48,0.45)]">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icon}/></svg>
              </span>
              <h3 className="mb-2 text-[26px] font-bold leading-8 md:text-[30px] md:leading-9">For {t}</h3>
              <p className="text-lg leading-7 text-site-ivory/90">{intro}</p>
              <ul className="mt-2 flex flex-col gap-3">
                {points.map((pt) => (<li key={pt} className="flex gap-2.5 text-[15px] leading-[22px] text-site-sub">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="#FF9A30" className="mt-1 flex-none" aria-hidden="true"><path d="M8 5l10 7-10 7z"/></svg>{pt}
                  </li>))}
              </ul>
            </div>
            <div className="relative aspect-[3/2] bg-site-surface lg:aspect-auto lg:min-h-[400px]">
              <Image src={`/site/industry-${key}.webp`} alt={alt} fill sizes="(min-width:1024px) 50vw, 100vw" className="object-cover"/>
            </div>
          </Reveal>))}
      </div>
    </Band>);
}
/* 08 FEATURES */
export function Features() {
    return (<Band label="feat">
      <Reveal>
        <p className="eyebrow">FEATURES</p>
        <h2 id="feat" className="h2 mb-3 max-w-[760px]">Everything You Need to Close More Deals</h2>
        <p className="mb-12 max-w-[620px] text-lg leading-7 text-site-sub">A connected workspace for every lead, conversation, and next action.</p>
      </Reveal>
      <FeatureAccordion />
    </Band>);
}
/* 10 FAQ */
export function FaqSection() {
    return (<section id="faq" aria-labelledby="faqh">
      <div className="wrap py-16 md:py-28">
        <div className="mx-auto max-w-[820px]">
          <h2 id="faqh" className="h2 mb-8 text-center">Questions, answered.</h2>
          <Faq />
        </div>
      </div>
    </section>);
}
/* 11 FINAL CTA */
export function FinalCta() {
    return (<section aria-labelledby="final" className="wrap">
      <Reveal className="mb-24 rounded-[24px] border border-site-mars/40 bg-[radial-gradient(ellipse_70%_90%_at_50%_120%,rgba(255,90,31,0.35),rgba(29,20,17,1)_70%)] px-6 py-16 text-center md:px-10 md:py-20">
        <h2 id="final" className="mx-auto mb-4 max-w-[720px] text-[30px] font-extrabold leading-9 tracking-[-0.02em] md:text-5xl md:leading-[56px]">
          Your next lead is coming in. Will anyone answer it?
        </h2>
        <p className="mx-auto mb-8 max-w-[560px] text-lg leading-7 text-site-sub">Let SalesMars reply in minutes and keep your pipeline moving, so you can get back to strategy.</p>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <SignupLink plan="free" className="btn-pri h-14 px-7 text-base">Start free: 5 AI calls included</SignupLink>
          <SetupButton className="btn-sec h-14 px-7 text-base">Book a done-for-you setup</SetupButton>
        </div>
      </Reveal>
    </section>);
}
export function Footer({ game = true }) {
    const cols = [
        ["Product", [["Live demo", "/#live-demo"], ["Pricing", "/pricing"], ["Lead loss calculator", "/calculator"], ["Guides", "/guides"], ["FAQ", "/#faq"], ["Start free", "/register?plan=free"]]],
        ["Solutions", [["Agencies", "/agencies"], ["Real estate", "/real-estate"], ["Consultants", "/consultants"], ["AI-native startups", "/startups"], ["India", "/india"]]],
        ["Legal", [["Privacy policy", "/privacy"], ["Terms of service", "/terms"], ["Data policy", "/data-policy"]]],
    ];
    return (<footer className="border-t border-site-hover">
      <div className="wrap grid gap-10 py-12 text-[13px] text-site-sub md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1.3fr]">
        <div className="flex flex-col gap-3">
          <span className="flex items-center gap-2 text-[15px] font-bold text-site-ivory"><Logo size={20}/>SalesMars</span>
          <p className="max-w-[300px] leading-5">AI sales team that calls and qualifies every lead in 5 minutes.</p>
        </div>
        {cols.map(([h, links]) => (<nav key={h} aria-label={h} className="flex flex-col gap-2.5">
            <p className="text-[12px] font-semibold tracking-[0.08em] text-site-ivory">{h.toUpperCase()}</p>
            {links.map(([t, href]) => <Link key={href} href={href} className="hover:text-site-amber">{t}</Link>)}
          </nav>))}
        <div className="flex flex-col gap-2.5">
          <p className="text-[12px] font-semibold tracking-[0.08em] text-site-ivory">COMPANY</p>
          <Link href="/about" className="hover:text-site-amber">About SalesMars</Link>
          <SetupButton subject="Contact" className="text-left hover:text-site-amber">Contact us</SetupButton>
          <a href={`mailto:${COMPANY.email}`} className="hover:text-site-amber">SalesMars support: {COMPANY.email}</a>
          <a href={`tel:${COMPANY.phone.replace(/\s/g, "")}`} className="hover:text-site-amber">{COMPANY.phone}</a>
          <p className="leading-5">{COMPANY.operationalAddress}</p>
        </div>
      </div>
      {game && <MarsRunner />}
      <div>
        <p className="wrap py-5 text-center text-[12px] text-site-muted">© 2026 {COMPANY.legalName}. {COMPANY.brand} by {COMPANY.tradeName}.</p>
      </div>
    </footer>);
}
