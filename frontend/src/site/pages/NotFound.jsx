import { useMeta } from "../lib/meta";
import { Nav } from "../components/Nav";
import { Footer } from "../components/Sections";
import { MarsRunner } from "../components/MarsRunner";
import { SignupLink } from "../components/Links";
import "../refined/refined.css";
import "../v3/v3.css";

/** 404: any address the app does not know. The footer's Mars runner, larger, so a wrong link still has something to do. */
export default function NotFound() {
  useMeta({ title: "Page not found · SalesMars", description: "This page does not exist on SalesMars.", path: "/404", index: false });
  return (<div className="rf v3">
    <Nav />
    <main>
      <section aria-labelledby="nf" className="v3-hero !pb-0">
        <div className="wrap">
          <p className="mono mb-6 text-[14px] text-[var(--v-muted)]">Error 404</p>
          <h1 id="nf" className="v3-h1">This page is off the map. <span className="dim">Roll over the cacti while you’re here.</span></h1>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <a href="/" className="v3-btn v3-pri">Back to the home page</a>
            <a href="/#live-demo" className="v3-btn v3-sec-btn"><span className="v3-live-dot" aria-hidden="true" />Live demo</a>
            <SignupLink plan="free" className="v3-btn v3-sec-btn">Start free</SignupLink>
          </div>
        </div>
        <div className="mt-12"><MarsRunner className="h-[260px] sm:h-[340px]" /></div>
      </section>
    </main>
    <Footer game={false} />
  </div>);
}
