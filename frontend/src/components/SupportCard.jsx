import { LifeBuoy, Mail } from "lucide-react";
import "./SupportCard.css";

export const SUPPORT_EMAIL = "support@arevei.com";

const onPhone = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/** A mail link to support: the mail app on phones, Gmail's compose window on a computer. */
export function supportLink(subject = "SalesMars support") {
  if (onPhone()) return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(SUPPORT_EMAIL)}&su=${encodeURIComponent(subject)}`;
}

/** "Contact us" card shown wherever an owner may need a person: settings, plan and usage, Home. */
export default function SupportCard({ title = "Contact us", text = "Questions, a set-up you want done for you, or something not working? Write to the SalesMars team and we reply within one working day.", subject }) {
  return <section className="sp-support" aria-label={title}>
    <span className="sp-support-icon" aria-hidden="true"><LifeBuoy size={20} /></span>
    <div className="sp-support-body"><h2>{title}</h2><p>{text}</p>
      <a className="sp-support-mail" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></div>
    <a className="sp-support-btn" href={supportLink(subject)} target={onPhone() ? undefined : "_blank"} rel="noreferrer"><Mail size={15} aria-hidden="true" />Email support</a>
  </section>;
}
