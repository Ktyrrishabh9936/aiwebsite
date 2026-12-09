import { useEffect, useLayoutEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ActivityTracker } from "./components/ActivityTracker";
import { DESCRIPTION, FAQS } from "./lib/content";
import { SITE_URL } from "./lib/meta";

const jsonLd = [
  { "@context": "https://schema.org", "@type": "Organization", name: "SalesMars", url: SITE_URL, logo: `${SITE_URL}/site/logo.png`, description: DESCRIPTION, parentOrganization: { "@type": "Organization", name: "Arevei" } },
  { "@context": "https://schema.org", "@type": "WebSite", name: "SalesMars", url: SITE_URL },
  { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "SalesMars", url: SITE_URL, applicationCategory: "BusinessApplication", operatingSystem: "Web, iOS, Android",
    description: DESCRIPTION, offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free trial with 5 AI calls" }, publisher: { "@type": "Organization", name: "SalesMars" } },
  { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQS.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
];

/** Shell for the public SalesMars site (what app/layout.tsx did): theme, scroll handling, activity and structured data. */
export default function SiteLayout() {
  const { pathname, hash, key } = useLocation();

  useEffect(() => {
    document.documentElement.classList.add("site-html");
    return () => document.documentElement.classList.remove("site-html");
  }, []);

  // A new page starts at the top; "/#pricing" opened from another page scrolls once the section has rendered.
  useLayoutEffect(() => {
    if (!hash) { window.scrollTo(0, 0); return undefined; }
    let tries = 0;
    let timer;
    const go = () => {
      const target = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (target) target.scrollIntoView();
      else if (tries++ < 20) timer = setTimeout(go, 50);
    };
    go();
    return () => clearTimeout(timer);
  }, [pathname, hash, key]);

  return <div className="site">
    <Outlet />
    <ActivityTracker />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
  </div>;
}
