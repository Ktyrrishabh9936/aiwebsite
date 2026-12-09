import { useMeta } from "../lib/meta";
import { SiteLink as Link } from "../components/SiteLink";
import { LegalPage } from "../components/LegalPage";
import { COMPANY } from "../lib/company";
const metadata = {
    title: "Data policy · SalesMars",
    description: "How SalesMars handles lead data, call recordings and AI processing for customers.",
    alternates: { canonical: "/data-policy" },
};
export default function Page() {
    useMeta({ title: metadata.title, description: metadata.description, path: "/data-policy" });
    return (<LegalPage title="Data policy" intro="This policy explains how SalesMars handles the lead and call data our customers add to the service: who controls it, how our AI processes it, how we protect it, and how long we keep it.">
      <h2>Roles</h2>
      <p>For your leads and their calls, you decide how the data is used, and {COMPANY.legalName} processes it for you. We use it only to run SalesMars for you and on your instructions. For data about you as our customer, see our <Link href="/privacy">privacy policy</Link>. We can sign a data processing agreement on request.</p>

      <h2>What SalesMars processes</h2>
      <ul>
        <li>Lead details you add or connect: name, phone, email, company, source and notes.</li>
        <li>Call recordings, transcripts and call summaries.</li>
        <li>Answers the AI picks out on calls, such as budget, needs, timing and meetings booked.</li>
        <li>Messages, proposals, follow-ups and pipeline activity.</li>
      </ul>

      <h2>How the AI uses it</h2>
      <ul>
        <li>The voice agent uses the lead’s details and your questions to hold the call, then writes a transcript and summary.</li>
        <li>The AI Manager uses your pipeline to suggest next steps and draft messages and proposals. Important steps wait for your approval.</li>
        <li>We do not sell lead data, and we do not use one customer’s leads to contact or market to anyone else.</li>
        <li>We do not use your lead data to train general AI models that other customers use.</li>
      </ul>

      <h2>Call recording and disclosure</h2>
      <p>Our AI agents tell the person at the start of the call that they are speaking with an AI assistant and that the call may be recorded. You must make sure your leads have agreed to be contacted, as our <Link href="/terms">terms</Link> describe.</p>

      <h2>Service providers</h2>
      <p>We use trusted providers to run SalesMars, including voice and telephony providers (such as Retell AI, or the voice agent you connect on paid plans), AI model providers, cloud hosting, email delivery and security services. Some store data on their own servers. We tell customers before adding a new provider that handles lead data.</p>

      <h2>Security</h2>
      <ul>
        <li>Data is encrypted in transit with HTTPS.</li>
        <li>Access is limited to the team members you share leads with, and to our staff who need it to support you.</li>
        <li>Secret keys stay on our servers, never in the browser.</li>
        <li>If a breach affects your data, we will tell you without undue delay, and within 72 hours of finding it where the law requires.</li>
      </ul>

      <h2>Retention and deletion</h2>
      <ul>
        <li>Lead data and call records stay while your account is active, or until you delete them.</li>
        <li>You can delete a lead, call or recording at any time; it is removed from backups within 30 days.</li>
        <li>When your account closes, you have 30 days to export your data. We then delete it within 30 more days, unless the law says we must keep it.</li>
        <li>Live demo calls on our website are kept for up to 90 days.</li>
      </ul>

      <h2>Requests from your leads</h2>
      <p>If one of your leads asks to see, correct or delete their data, you can do it in SalesMars, or ask us to help at {COMPANY.email}. If a lead contacts us directly, we will pass the request to you.</p>
    </LegalPage>);
}
