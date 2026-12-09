import { useMeta } from "../lib/meta";
import { SiteLink as Link } from "../components/SiteLink";
import { LegalPage } from "../components/LegalPage";
import { COMPANY } from "../lib/company";
const metadata = {
    title: "Terms of service · SalesMars",
    description: "The terms for using the SalesMars website, free trial and paid plans.",
    alternates: { canonical: "/terms" },
};
export default function Page() {
    useMeta({ title: metadata.title, description: metadata.description, path: "/terms" });
    return (<LegalPage title="Terms of service" intro={`These terms are an agreement between you and ${COMPANY.legalName} (“${COMPANY.tradeName}”) for using SalesMars. By signing up or using the service, you agree to them. If you use SalesMars for a company, you confirm you can agree for that company.`}>
      <h2>The service</h2>
      <p>SalesMars is an AI sales assistant. It calls and qualifies your leads, follows up, drafts messages and proposals, and helps you manage your pipeline. Features vary by plan and may change as we improve the product.</p>

      <h2>Free trial, plans and refunds</h2>
      <ul>
        <li>The free trial includes 5 AI calls on our voice agent. After that you move to the Free plan unless you choose a paid plan.</li>
        <li>Paid plans are billed in advance, monthly or as shown at checkout. Prices exclude taxes, such as GST, unless stated.</li>
        <li>You can cancel at any time. Your plan stays active until the end of the period you paid for.</li>
        <li>Refunds apply only to periods or setup work that have not started. Approved refunds are processed within 16 to 30 days.</li>
        <li>We will give at least 30 days’ notice before we change the price of your plan.</li>
      </ul>

      <h2>Your account</h2>
      <p>Keep your login details safe and tell us at once if you think someone else has used your account. You are responsible for what happens under your account, including what your team members do.</p>

      <h2>Calling and messaging your leads</h2>
      <p>You are responsible for having the right to contact the leads you add to SalesMars. That includes:</p>
      <ul>
        <li>getting any consent the law requires before we call, message or record a lead for you;</li>
        <li>following telemarketing, do-not-call and recording rules where your leads live, such as TRAI rules in India, the TCPA in the US and PECR in the UK;</li>
        <li>not uploading lists you bought or scraped without consent.</li>
      </ul>
      <p>Our AI agents say they are AI assistants and that calls may be recorded. You must not tell them to pretend otherwise.</p>

      <h2>Acceptable use</h2>
      <p>Do not use SalesMars to break the law, send spam, harass people, make false or misleading claims, or sell restricted goods or services. Do not try to break, overload, copy or reverse-engineer the service. We may suspend accounts that do.</p>

      <h2>AI output</h2>
      <p>AI can make mistakes. Check proposals, prices and important messages before you approve them. SalesMars asks for your approval on these steps, and you are responsible for what you approve and send.</p>

      <h2>Your data and ours</h2>
      <p>You own the data you put into SalesMars. You let us process it to provide the service, as described in our <Link href="/privacy">privacy policy</Link> and <Link href="/data-policy">data policy</Link>. We own SalesMars, its software and brand. If you send us feedback, we may use it.</p>

      <h2>No warranty</h2>
      <p>We work to keep SalesMars running, but it is provided “as is”. Neither we nor our providers promise that the service or the information on this website will always be accurate, complete, available or error-free. Calls also depend on phone networks and voice providers outside our control.</p>

      <h2>Liability</h2>
      <p>To the extent the law allows, we are not liable for lost profits, lost deals or indirect losses. Our total liability is limited to what you paid us in the 12 months before the claim.</p>

      <h2>Ending the agreement</h2>
      <p>You can close your account at any time. We may suspend or end it if you break these terms, with notice where we reasonably can. After it ends, you can export your data for 30 days, and then we delete it as our data policy describes.</p>

      <h2>Law and disputes</h2>
      <p>These terms, and any dispute or claim about them, are governed by the laws of {COMPANY.jurisdiction}.</p>

      <h2>Changes</h2>
      <p>We may update these terms. For important changes we will tell you by email at least 30 days before they apply.</p>
    </LegalPage>);
}
