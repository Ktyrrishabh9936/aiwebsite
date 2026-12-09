import { useMeta } from "../lib/meta";
import { SiteLink as Link } from "../components/SiteLink";
import { LegalPage } from "../components/LegalPage";
import { COMPANY } from "../lib/company";
const metadata = {
    title: "Privacy policy · SalesMars",
    description: "How SalesMars collects, uses and protects personal data on this website and in the live demo.",
    alternates: { canonical: "/privacy" },
};
export default function Page() {
    useMeta({ title: metadata.title, description: metadata.description, path: "/privacy" });
    return (<LegalPage title="Privacy policy" intro={`This policy explains what personal data ${COMPANY.legalName} (“${COMPANY.tradeName}”, “we”, “us”) collects when you use the SalesMars website and live demo, why we collect it, and the choices you have.`}>
      <h2>Who we are</h2>
      <p>SalesMars is a product of {COMPANY.tradeName}, a brand of {COMPANY.legalName}, India. For data on this website we decide how it is used. For leads our customers manage in SalesMars, see our <Link href="/data-policy">data policy</Link>.</p>

      <h2>What we collect</h2>
      <ul>
        <li><b>Live demo form:</b> your phone number, email, what you are looking for, and the time you gave consent to be called.</li>
        <li><b>Live demo call:</b> the audio recording, the transcript, and the answers our AI picks out (your business, monthly leads, conversion rate, interest, and any meeting you book).</li>
        <li><b>Contact and setup forms:</b> name, email, phone, company, industry, lead volume and your message.</li>
        <li><b>Technical data:</b> IP address (to stop abuse and limit demo requests), the country it comes from (to show local prices), browser type and pages visited.</li>
        <li><b>Product accounts:</b> if you sign up, your account details and the data you add to SalesMars.</li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To place the demo call you asked for and show you its results, with your consent.</li>
        <li>To reply to your request, arrange a strategy call and follow up about SalesMars.</li>
        <li>To keep the site secure and prevent spam, fraud and abuse.</li>
        <li>To improve the website and understand which pages help.</li>
        <li>To meet legal, tax and accounting duties.</li>
      </ul>
      <p>We do not sell your personal data, and we do not use it for third-party advertising.</p>

      <h2>Who we share it with</h2>
      <p>We share data only with service providers who process it for us, so we can provide the service, carry out your requests and respond to your questions:</p>
      <ul>
        <li>Retell AI, which places and records the demo call and produces the transcript.</li>
        <li>Cloudflare, for security checks on our forms.</li>
        <li>ipapi.co, which tells us your country from your IP address.</li>
        <li>Our hosting, email and analytics providers.</li>
      </ul>
      <p>Some of these providers store data on their own servers, which may be outside India. We may also share data when the law requires it.</p>

      <h2>How long we keep it</h2>
      <p>We keep your data for as long as we are providing the service to you, and after that only as long as the law allows or requires. In practice:</p>
      <ul>
        <li>Demo calls, recordings and transcripts: up to 90 days, unless you become a customer.</li>
        <li>Contact and setup requests: up to 2 years after our last conversation.</li>
        <li>Account data: while your account is active, then as our <Link href="/data-policy">data policy</Link> describes.</li>
      </ul>

      <h2>Your rights</h2>
      <p>Under India’s Digital Personal Data Protection Act 2023, and other laws where you live (such as the EU and UK GDPR or US state laws), you can ask to access, correct or delete your data, and withdraw consent at any time. Email {COMPANY.email} and we will reply within 30 days.</p>

      <h2>Cookies and storage</h2>
      <p>We do not use advertising cookies. The live demo keeps your demo details in your browser’s session storage, which is cleared when you close the tab. Our security check may set a cookie to tell people from bots. You can control cookies in your browser settings. Third-party providers have their own privacy policies about how they use such information.</p>

      <h2>Children</h2>
      <p>SalesMars is a business service and is not meant for anyone under 18. We do not knowingly collect children’s data.</p>

      <h2>Changes</h2>
      <p>We may update this policy. We will change the date at the top, and tell customers about important changes by email.</p>
    </LegalPage>);
}
