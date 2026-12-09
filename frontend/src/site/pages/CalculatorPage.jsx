import { useMemo } from "react";
import { detectCountry } from "../lib/country";
import { useMeta } from "../lib/meta";
import { Nav } from "../components/Nav";
import { Calculator } from "../components/Calculator";
import { Footer } from "../components/Sections";

export default function CalculatorPage() {
  useMeta({ title: "Lead loss calculator · SalesMars", description: "See how much revenue you lose each month when leads wait more than 5 minutes for a reply.", path: "/calculator" });
  const country = useMemo(detectCountry, []);
  return (<>
      <Nav />
      <main>
        <Calculator country={country} headingLevel={1}/>
      </main>
      <Footer />
    </>);
}
