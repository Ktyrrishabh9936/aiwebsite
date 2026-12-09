import { COMPANY } from "../lib/company";
import { Nav } from "./Nav";
import { Footer } from "./Sections";
/** Shared layout for privacy, terms and data policy. Children are plain <h2>/<p>/<ul> blocks. */
export function LegalPage({ title, intro, children }) {
    return (<>
      <Nav />
      <main className="wrap py-16 md:py-24">
        <article className="legal mx-auto max-w-[760px]">
          <p className="eyebrow">LEGAL</p>
          <h1 className="h2 mb-3">{title}</h1>
          <p className="mb-10 text-sm text-site-sub">Last updated {COMPANY.updated}</p>
          <p className="text-lg leading-7">{intro}</p>
          {children}
          <h2>Contact us</h2>
          <p>
            {COMPANY.brand} is a product of {COMPANY.tradeName}, a brand of {COMPANY.legalName}.<br />
            Registered address: {COMPANY.registeredAddress}<br />
            Office: {COMPANY.operationalAddress}<br />
            Email (questions, data requests and grievances): <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a><br />
            Phone: {COMPANY.phone}
          </p>
        </article>
      </main>
      <Footer />
    </>);
}
