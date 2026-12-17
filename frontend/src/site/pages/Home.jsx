import { useMemo } from "react";
import { detectCountry } from "../lib/country";
import { useMeta } from "../lib/meta";
import { Calculator } from "../components/Calculator";
import { Nav } from "../components/Nav";
import { LiveDemo } from "../components/LiveDemo";
import { Pricing } from "../components/Pricing";
import { SetupModal } from "../components/SetupModal";
import { Crew, Features, FaqSection, FinalCta, Footer, Hero, HowItWorks, Industries, Problem, ProductVideo, Superintelligence } from "../components/Sections";

/** The SalesMars home page (app/page.tsx of the original site). */
export default function Home({ preview = false }) {
  // The original home page; kept at /preview/old (not indexed) since / moved to the v3 design.
  useMeta(preview ? { path: "/preview/old", index: false } : { path: "/" });
  const country = useMemo(detectCountry, []);
  return (<>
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
    </>);
}
