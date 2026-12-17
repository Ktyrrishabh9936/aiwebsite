import { useMemo } from "react";
import { detectCountry } from "../lib/country";
import { useMeta } from "../lib/meta";
import { Calculator } from "../components/Calculator";
import { Nav } from "../components/Nav";
import { SetupModal } from "../components/SetupModal";
import { LiveDemo } from "./LiveDemo";
import { Pricing } from "./Pricing";
import { Crew, Features, FaqSection, FinalCta, Footer, Hero, HowItWorks, Industries, Problem, ProductVideo, Superintelligence } from "./Sections";
import "./refined.css";

/** Preview of the visually refined home page (/preview/landing). Same copy, sections, order and behaviour as "/"; not indexed. */
export default function RefinedHome() {
  useMeta({ path: "/preview/landing", index: false });
  const country = useMemo(detectCountry, []);
  return (<div className="rf">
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
