import { useMemo } from "react";
import { detectCountry } from "../lib/country";
import { useMeta } from "../lib/meta";
import { AUDIENCE_PAGES, PRICING_PAGE } from "../lib/pages";
import { Nav } from "../components/Nav";
import { SetupModal } from "../components/SetupModal";
import { Footer } from "../components/Sections";
import { SignupLink } from "../components/Links";
import { FillImage as Image } from "../components/FillImage";
import { Calculator } from "./Calculator";
import { LiveDemo } from "./LiveDemo";
import { Pricing } from "./Pricing";
import { FaqSection, FinalCta, HowItWorks } from "./Sections";
import "../refined/refined.css";
import "./v3.css";

const Guides = () => <div className="v3-guides" aria-hidden="true"><i /><i /><i /><i /></div>;

function PageHero({ h1, lead, children }) {
  return (<section aria-labelledby="hero" className="v3-hero">
    <div className="wrap">
      <h1 id="hero" className="v3-h1">
        <span className="ln"><span>{h1[0]}</span></span>{" "}
        <span className="ln dim"><span>{h1[1]}</span></span>
      </h1>
      <div className="v3-hero-row v3-fade">
        <p className="v3-lead">{lead}</p>
        <div className="acts">
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
            <a href="#live-demo" className="v3-btn v3-sec-btn"><span className="v3-live-dot" aria-hidden="true" />Get a demo call now</a>
            <SignupLink plan="free" className="v3-btn v3-pri">Start free: 5 AI calls included</SignupLink>
          </div>
          <p className="text-[14px] text-[var(--v-muted)]">No card needed. Set up in about 5 minutes.</p>
        </div>
      </div>
      {children}
    </div>
  </section>);
}

/** Links to the other audience pages, so each page is reachable from the rest (internal links for search). */
function OtherPages({ current }) {
  return (<nav aria-label="SalesMars for other teams" className="wrap pb-16">
    <p className="v3-label mb-4">SalesMars for other teams</p>
    <ul className="flex flex-wrap gap-2">
      {AUDIENCE_PAGES.filter((p) => p.slug !== current).map((p) => (<li key={p.slug}><a href={`/${p.slug}`} className="v3-btn v3-sec-btn h-11 text-[14px]">{p.nav}</a></li>))}
      <li><a href="/pricing" className="v3-btn v3-sec-btn h-11 text-[14px]">Pricing</a></li>
    </ul>
  </nav>);
}

/** One landing page per audience or campaign (/agencies, /real-estate, /consultants, /startups, /india). */
export default function AudiencePage({ slug }) {
  const page = AUDIENCE_PAGES.find((p) => p.slug === slug);
  useMeta({ title: page.title, description: page.description, path: `/${slug}` });
  const detected = useMemo(detectCountry, []);
  const country = page.country || detected;
  return (<div className="rf v3">
    <Nav />
    <main>
      <PageHero h1={page.h1} lead={page.lead}>
        <div className="mt-16 grid gap-2 lg:grid-cols-[1fr_1.4fr]">
          <ul className="grid gap-2">
            {page.points.map(([t, d]) => (<li key={t} className="v3-panel px-7 py-6">
              <h2 className="text-[20px] font-[450] leading-[28px] tracking-[-0.02em]">{t}</h2>
              <p className="v3-body mt-1.5">{d}</p>
            </li>))}
          </ul>
          <div className="v3-frame flex min-h-[360px]">
            <div className="v3-inner v3-field flex-1">
              <Guides />
              <div className="v3-photo"><Image src={`/site/industry-${page.image}.webp`} alt={page.imageAlt} fill sizes="(min-width:1024px) 640px, 100vw" className="object-cover" /></div>
            </div>
          </div>
        </div>
      </PageHero>
      <HowItWorks />
      <LiveDemo country={country} />
      <Calculator country={country} />
      <Pricing country={country} />
      <FaqSection />
      <OtherPages current={slug} />
      <FinalCta />
    </main>
    <Footer />
    <SetupModal />
  </div>);
}

/** /pricing: plans in the visitor's currency, the FAQ and the calculator. */
export function PricingPage() {
  useMeta({ title: PRICING_PAGE.title, description: PRICING_PAGE.description, path: "/pricing" });
  const country = useMemo(detectCountry, []);
  return (<div className="rf v3">
    <Nav />
    <main>
      <PageHero h1={PRICING_PAGE.h1} lead={PRICING_PAGE.lead} />
      <Pricing country={country} />
      <Calculator country={country} />
      <LiveDemo country={country} />
      <FaqSection />
      <OtherPages current="pricing" />
      <FinalCta />
    </main>
    <Footer />
    <SetupModal />
  </div>);
}
