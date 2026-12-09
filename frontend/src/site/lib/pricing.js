// Single source of truth for displayed prices. Arevei can later move this to an admin panel.
// NOTE: the landing page only DISPLAYS prices. Checkout must confirm the country from the
// billing address and charge from its own server-side price table, never from this client value.
export const REGIONS = {
    IN: { code: "IN", name: "India", currency: "INR", free: "₹0", growth: "₹5,000", growthPro: "₹15,000", taxNote: "+ 18% GST" },
    US: { code: "US", name: "United States", currency: "USD", free: "$0", growth: "$169", growthPro: "$499", taxNote: null },
    GB: { code: "GB", name: "United Kingdom", currency: "GBP", free: "£0", growth: "£135", growthPro: "£399", taxNote: "+ VAT where applicable" },
    AE: { code: "AE", name: "UAE", currency: "AED", free: "AED 0", growth: "AED 620", growthPro: "AED 1,850", taxNote: "+ VAT where applicable" },
    ROW: { code: "ROW", name: "Rest of world", currency: "USD", free: "$0", growth: "$169", growthPro: "$499", taxNote: null },
};
export function regionFor(country) {
    return ["IN", "US", "GB", "AE"].find((c) => c === country) ?? "ROW";
}
