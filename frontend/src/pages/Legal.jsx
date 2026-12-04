import { useEffect } from "react";
import { Link } from "react-router-dom";
import { SalesMarsLogo } from "../components/AuthLayout";
import "../styles/salesmars.css";
import "./Legal.css";

const CONTACT = "admin@arevei.com";
const UPDATED = "4 December 2026";

const TERMS = [
  ["Who we are", ["SalesMars is a sales platform provided by Arevei. These terms apply when you create an account or use SalesMars on the web or as a phone app."]],
  ["Your account", ["You are responsible for the details you give us, for keeping your password safe and for what happens in your account.", "Team members you invite can see and update the leads you share with them. You decide who has access and can remove it at any time."]],
  ["What SalesMars does", ["SalesMars stores your leads, plans follow-ups and can call, text or email leads for you through connected providers. The AI Manager acts on the settings and approvals you give it.", "AI output can be wrong. Review plans, messages and qualification results before you rely on them for important decisions."]],
  ["Contacting your leads", ["You must have the right to contact every lead you add or connect, and you must follow the calling, messaging, consent and do-not-disturb rules that apply where you and your leads are.", "You are responsible for the content of the calls and messages sent in your name."]],
  ["Connected services", ["Calls, SMS, WhatsApp, email, ads and form integrations run on third-party providers. Their own terms and charges apply to your use of them, and SalesMars is not responsible for their availability."]],
  ["Plans and payment", ["The free trial gives a new workspace 5 AI calls on Arevei’s voice agent, to be used within 14 days. When it ends the account moves to the Free plan, which keeps your CRM and AI Manager but does not place AI calls.", "Paid plans are subscriptions. You are charged one month in advance, at the price and tax shown for your billing country on the payment page, and the plan renews automatically every month on the same card until you cancel. You can cancel at any time from the Plans page; the plan then stays until the end of the month you have paid for and does not renew.", "If a renewal payment fails, we ask you to update your card. If it is not paid, the account moves to the Free plan when the paid month ends, and your leads and settings stay.", "Each plan includes a number of leads a month. If you go over it you get a 15-day grace period to add leads or upgrade; after that, leads keep arriving but new ones are not called until you do.", "On paid plans AI calls run on your own connected voice agent and are billed by that provider. We will tell you before a price you are paying changes.", "Customers outside India are charged in the currency shown for their billing country. Any tax that applies there is shown before you pay and on your invoice. Payments are handled by Dodo Payments, who sell the subscription to you as our reseller (merchant of record) and whose name may appear on your card statement; your bank may add its own conversion or international fees.", "A paid month is not refunded once it has started, unless the law where you live gives you that right or the service was not available to you; write to us and we will put it right."]],
  ["Acceptable use", ["Do not use SalesMars for unlawful, misleading or harassing contact, to send spam, or to try to break or get around the service or other customers’ data."]],
  ["Your data", ["Your leads and business information remain yours. You give us permission to process them to run the service for you. See the Privacy Policy for how we handle personal data."]],
  ["Ending your use", ["You can stop using SalesMars at any time. We may suspend an account that breaks these terms or puts the service or other people at risk."]],
  ["Liability", ["SalesMars is provided as it is. To the extent the law allows, Arevei is not liable for lost revenue, lost deals or indirect losses that result from using the service."]],
  ["Changes", ["We may update these terms as the product changes. If a change is important we will tell you in the app or by email before it applies."]],
];

const PRIVACY = [
  ["What this covers", ["This policy explains what personal data SalesMars, provided by Arevei, collects and how it is used. It covers account holders, their team members and the leads they manage."]],
  ["Data we collect", ["Account details: your name, email, password (stored only as a secure hash) or your Google account email if you sign in with Google.", "Business details: your website, company information and the sales settings you enter.", "Lead data you add or connect: names, phone numbers, emails, notes, call recordings, transcripts and messages.", "Usage data: timezone, device and activity information needed to run and secure the service."]],
  ["How we use it", ["To run SalesMars for you: storing your CRM, planning follow-ups, and placing the calls and sending the messages you set up.", "To let the AI Manager and agents draft plans, summaries and qualification results for your workspace.", "To keep the service secure, fix problems, and send you service emails such as password resets and daily plans."]],
  ["Lead data", ["You are the controller of your leads’ data and we process it on your instructions. You are responsible for having a lawful basis to contact them."]],
  ["Who we share it with", ["Providers that deliver the service on your behalf, such as voice, telephony, SMS, WhatsApp, email, AI model, cloud hosting and the integrations you connect (for example Google and Meta). They receive only what is needed for their part.", "Our payment provider, Dodo Payments, receives your name, email, billing country and card details to take payments and renew your plan. We do not see or store your card number.", "Some of these providers process data outside your country, including in India and the United States. We use them under contracts that require the same level of protection.", "We do not sell personal data."]],
  ["Keeping and deleting data", ["We keep your data while your account is active. You can delete leads in the app, and you can ask us to delete your account and its data."]],
  ["Your choices", ["You can ask for a copy of your personal data, ask us to correct it, or ask us to delete it. Leads can make the same requests to the business that contacted them, or to us.", "If you are in the European Union, the United Kingdom or another place with similar law, you also have the right to object to or restrict processing, to move your data to another service, and to complain to your data protection authority."]],
  ["Security", ["Data is sent over encrypted connections and access is limited to the workspace owner and the team members they invite."]],
  ["Changes", ["We may update this policy as the product changes. The date at the top shows the latest version."]],
];

function LegalPage({ title, sections, other }) {
  useEffect(() => {
    const previous = document.title;
    document.title = `SalesMars — ${title}`;
    window.scrollTo(0, 0);
    return () => { document.title = previous; };
  }, [title]);
  return <div className="sm lg">
    <header className="lg-top"><SalesMarsLogo to="/" /><Link to="/register">Back to sign up</Link></header>
    <main className="lg-main">
      <p className="lg-eyebrow">LAST UPDATED · {UPDATED.toUpperCase()}</p>
      <h1>{title}</h1>
      {sections.map(([heading, paragraphs], index) => <section key={heading}><h2>{index + 1}. {heading}</h2>{paragraphs.map((text) => <p key={text}>{text}</p>)}</section>)}
      <section><h2>{sections.length + 1}. Contact</h2><p>Questions about this page: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p></section>
      <p className="lg-other">See also the <Link to={other.to}>{other.label}</Link>.</p>
    </main>
  </div>;
}

export function Terms() { return <LegalPage title="Terms of Service" sections={TERMS} other={{ to: "/privacy", label: "Privacy Policy" }} />; }
export function Privacy() { return <LegalPage title="Privacy Policy" sections={PRIVACY} other={{ to: "/terms", label: "Terms of Service" }} />; }
