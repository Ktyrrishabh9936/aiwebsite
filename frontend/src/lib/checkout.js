import api, { formatError } from "./api";

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = resolve;
    script.onerror = () => reject(new Error("The payment window could not load. Check your connection and try again."));
    document.body.appendChild(script);
  });
}

/** Price text for a region, e.g. ₹5,000 or $169. */
export function money(region, value) {
  const amount = Number(value || 0);
  return `${region?.symbol || ""}${amount.toLocaleString(region?.code === "IN" ? "en-IN" : "en-US", { maximumFractionDigits: 2 })}`;
}

/** "+ 18% GST" for regions that add tax, otherwise nothing. */
export const taxNote = (region) => (region?.tax_rate ? ` + ${region.tax_rate}% ${region.tax_name}` : "");

/**
 * Buy a plan or an add-on for a billing country (two-letter code). Resolves with:
 *  { status: "active", plan }        paid (or fully discounted) and applied
 *  { status: "unavailable", message } online payment is off; the caller offers a request to Arevei
 *  { status: "cancelled" }           the customer closed the payment window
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
  if (order.status === "active") return order;
  await loadRazorpay();
  return new Promise((resolve, reject) => {
    const checkout = new window.Razorpay({
      key: order.key_id, order_id: order.order_id, amount: order.amount, currency: order.currency,
      name: "SalesMars", description: order.description, prefill: order.prefill, theme: { color: "#FF5A1F" },
      handler: (paid) => api.post("/plans/checkout/verify", { order_id: paid.razorpay_order_id, payment_id: paid.razorpay_payment_id, signature: paid.razorpay_signature })
        .then(({ data }) => resolve(data))
        .catch((error) => reject(new Error(formatError(error.response?.data?.detail || error.message)))),
      modal: { ondismiss: () => resolve({ status: "cancelled" }) },
    });
    checkout.on("payment.failed", (failure) => reject(new Error(failure.error?.description || "The payment did not go through.")));
    checkout.open();
  });
}
