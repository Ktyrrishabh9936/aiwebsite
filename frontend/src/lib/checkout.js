import api, { formatError } from "./api";

/** Price text for a region, e.g. ₹5,000 or $169. */
export function money(region, value) {
  const amount = Number(value || 0);
  return `${region?.symbol || ""}${amount.toLocaleString(region?.code === "IN" ? "en-IN" : "en-US", { maximumFractionDigits: 2 })}`;
}

/** An amount in a currency code, e.g. ₹17,700 for INR or $169.00 for USD (payments and invoices). */
export function moneyIn(currency, value) {
  const amount = Number(value || 0);
  const code = String(currency || "").toUpperCase();
  if (code === "INR" || !code) return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount);
  } catch { return `${code} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`; }
}

/** "+ 18% GST" for regions that add tax, otherwise nothing. */
export const taxNote = (region) => (region?.tax_rate ? ` + ${region.tax_rate}% ${region.tax_name}` : "");

/**
 * Buy a plan or an add-on for a billing country (two-letter code). Resolves with:
 *  { status: "active", plan }        applied straight away (a change on a running subscription)
 *  { status: "redirect" }            the browser is leaving for the secure payment page
 *  { status: "unavailable", message } online payment is off; the caller offers a request to Arevei
 */
export async function startCheckout(item, country) {
  let order;
  try {
    order = (await api.post("/plans/checkout", { ...item, country })).data;
  } catch (error) {
    const detail = error.response?.data?.detail;
    if (detail?.code === "payments_unavailable") return { status: "unavailable", message: detail.message };
    throw new Error(formatError(detail || error.message));
  }
  if (order.status === "redirect") { goTo(order.url); return { status: "redirect" }; }
  return order;
}

/** Leaves the app for an outside page (the payment page or the billing portal). */
export function goTo(url) { window.location.assign(url); }

/** Opens the billing portal: change the card, cancel the subscription, download invoices. */
export async function openBillingPortal() {
  try { goTo((await api.post("/plans/portal")).data.url); }
  catch (error) { throw new Error(formatError(error.response?.data?.detail || error.message)); }
}
