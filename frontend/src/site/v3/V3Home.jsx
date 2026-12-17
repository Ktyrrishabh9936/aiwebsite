import { useMemo } from "react";
import { detectCountry } from "../lib/country";
import { useMeta } from "../lib/meta";
import { Nav } from "../components/Nav";
import { SetupModal } from "../components/SetupModal";
import { Footer } from "../components/Sections";
import { Calculator } from "./Calculator";
import { LiveDemo } from "./LiveDemo";
import { Pricing } from "./Pricing";
import { Crew, Features, FaqSection, FinalCta, Hero, HowItWorks, Industries, Problem, ProductVideo, Superintelligence } from "./Sections";
import "../refined/refined.css";
import "./v3.css";

/** Landing v3: the home page at / (live) and the same page at /preview/v3 (not indexed): the artifact hero, calculator, live demo, industries and features,
 *  with the orbit, problem, steps, crew, pricing and closing sections from /preview/landing. One heading style throughout. */
export default function V3Home({ live = false }) {
  useMeta(live ? { path: "/" } : { path: "/preview/v3", index: false });
  const country = useMemo(detectCountry, []);
  return (<div className="rf v3">
      <Nav />
      <main>
        <Hero />
        <ProductVideo />
        <Superintelligence />
        <Problem />
        <Calculator country={country}/>
        <HowItWorks />
        <LiveDemo country={country}/>
        <Crew />
        <Industries />
        <Features />
        <Pricing country={country}/>
        <FaqSection />
        <FinalCta />
      </main>
      <Footer />
      <SetupModal />
    </div>);
}
