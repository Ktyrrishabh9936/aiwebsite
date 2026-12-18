import { useParams } from "react-router-dom";
import { useMeta } from "../lib/meta";
import { GUIDES, GUIDES_CHECKED, GUIDES_PAGE } from "../lib/guides";
import { Nav } from "../components/Nav";
import { SetupModal } from "../components/SetupModal";
import { Footer } from "../components/Sections";
import { SignupLink } from "../components/Links";
import NotFound from "../pages/NotFound";
import { FinalCta } from "./Sections";
import "../refined/refined.css";
import "./v3.css";

function Hero({ h1, lead, meta, crumb = false }) {
  return (<section aria-labelledby="hero" className="v3-hero">
    <div className="wrap">
      {crumb && <nav aria-label="Breadcrumb" className="mb-6 text-[14px] text-[var(--v-muted)]">
        <a href="/" className="hover:text-site-amber">SalesMars</a> / <a href="/guides" className="hover:text-site-amber">Guides</a>
      </nav>}
      <h1 id="hero" className="v3-h1">
        <span className="ln"><span>{h1[0]}</span></span>{" "}
        <span className="ln dim"><span>{h1[1]}</span></span>
      </h1>
      <div className="v3-fade mt-8 max-w-[760px]">
        <p className="v3-lead">{lead}</p>
        {meta && <p className="mt-4 text-[14px] text-[var(--v-muted)]">{meta}</p>}
      </div>
    </div>
  </section>);
}

function GuideCard({ guide }) {
  return (<li>
    <a href={`/guides/${guide.slug}`} className="v3-panel flex h-full flex-col gap-2 px-7 py-6 transition-colors hover:border-site-amber">
      <span className="text-[20px] font-[450] leading-[28px] tracking-[-0.02em]">{guide.h1.join(" ")}</span>
      <span className="v3-body text-[15px]">{guide.description}</span>
      <span className="mt-auto pt-2 text-[14px] text-site-amber">Read the guide · {guide.minutes} min</span>
    </a>
  </li>);
}

/** /guides: every guide, linked. */
export function GuidesIndex() {
  useMeta({ title: GUIDES_PAGE.title, description: GUIDES_PAGE.description, path: "/guides" });
  return (<div className="rf v3">
    <Nav />
    <main>
      <Hero h1={GUIDES_PAGE.h1} lead={GUIDES_PAGE.lead} />
      <section aria-label="All guides" className="wrap pb-20">
        <ul className="grid gap-2 md:grid-cols-2">{GUIDES.map((g) => <GuideCard key={g.slug} guide={g} />)}</ul>
      </section>
      <FinalCta />
    </main>
    <Footer />
    <SetupModal />
  </div>);
}

/** /guides/:slug: one article with its FAQ, sources and related guides. Text lives in lib/guides.js. */
export default function GuidePage({ slug: slugProp }) {
  const params = useParams();
  const slug = slugProp || params.slug;
  const guide = GUIDES.find((g) => g.slug === slug);
  useMeta(guide ? { title: guide.title, description: guide.description, path: `/guides/${slug}` } : { index: false });
  if (!guide) return <NotFound />;
  const related = guide.related.map((s) => GUIDES.find((g) => g.slug === s)).filter(Boolean);
  return (<div className="rf v3">
    <Nav />
    <main>
      <Hero crumb h1={guide.h1} lead={guide.lead} meta={`By the SalesMars team · Updated ${GUIDES_CHECKED} · ${guide.minutes} min read`} />
      <article className="wrap pb-16">
        <div className="max-w-[720px]">
          {guide.sections.map(([h, paras, list], i) => (<section key={`${h}-${i}`} className={h ? "mt-12 first:mt-0" : "mt-6"}>
            {h && <h2 className="text-[26px] font-[450] leading-[34px] tracking-[-0.02em]">{h}</h2>}
            {paras.map((p) => <p key={p} className="v3-body mt-4 text-[17px] leading-[28px]">{p}</p>)}
            {list && <ul className="mt-4 grid list-disc gap-2 pl-6">{list.map((li) => <li key={li} className="v3-body text-[17px] leading-[28px]">{li}</li>)}</ul>}
          </section>))}

          <div className="v3-panel mt-12 flex flex-col gap-4 px-7 py-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[17px] leading-[26px]">See it on a real lead: SalesMars calls, qualifies and summarises.</p>
            <div className="flex flex-none gap-2">
              <a href="/#live-demo" className="v3-btn v3-sec-btn">Live demo</a>
              <SignupLink plan="free" className="v3-btn v3-pri">Start free</SignupLink>
            </div>
          </div>

          <section aria-labelledby="faqh" className="mt-14">
            <h2 id="faqh" className="text-[26px] font-[450] leading-[34px] tracking-[-0.02em]">Questions, answered.</h2>
            <dl className="mt-4 grid gap-4">
              {guide.faqs.map(([q, a]) => (<div key={q} className="border-t border-[var(--v-line)] pt-4">
                <dt className="text-[17px] font-[500] leading-[26px]">{q}</dt>
                <dd className="v3-body mt-1.5 text-[16px] leading-[26px]">{a}</dd>
              </div>))}
            </dl>
          </section>

          {guide.sources.length > 0 && <section aria-labelledby="srch" className="mt-14">
            <h2 id="srch" className="v3-label">Sources</h2>
            <ol className="mt-3 grid list-decimal gap-2 pl-6 text-[14px] leading-[22px] text-[var(--v-sub)]">
              {guide.sources.map(([label, href]) => (<li key={href}>
                <a href={href} {...(href.startsWith("https://salesmars.si") ? {} : { target: "_blank", rel: "noopener noreferrer" })} className="hover:text-site-amber hover:underline">{label}</a>
              </li>))}
            </ol>
            <p className="mt-3 text-[13px] text-[var(--v-muted)]">Checked on {GUIDES_CHECKED}.</p>
          </section>}
        </div>
      </article>

      {related.length > 0 && <section aria-labelledby="relh" className="wrap pb-20">
        <h2 id="relh" className="v3-label mb-4">More guides</h2>
        <ul className="grid gap-2 md:grid-cols-2">{related.map((g) => <GuideCard key={g.slug} guide={g} />)}</ul>
      </section>}
      <FinalCta />
    </main>
    <Footer />
    <SetupModal />
  </div>);
}
