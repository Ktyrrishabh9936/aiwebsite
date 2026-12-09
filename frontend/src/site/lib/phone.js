export const DIAL_CODES = [
    { iso: "IN", dial: "+91", label: "India" },
    { iso: "US", dial: "+1", label: "United States" },
    { iso: "GB", dial: "+44", label: "United Kingdom" },
    { iso: "AE", dial: "+971", label: "UAE" },
    { iso: "CA", dial: "+1", label: "Canada" },
    { iso: "AU", dial: "+61", label: "Australia" },
    { iso: "SG", dial: "+65", label: "Singapore" },
    { iso: "DE", dial: "+49", label: "Germany" },
];
export const E164 = /^\+[1-9]\d{7,14}$/;
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function toE164(dial, local) {
    const digits = local.replace(/\D/g, "").replace(/^0+/, "");
    return dial + digits;
}
export function maskPhone(p) {
    const s = p.replace(/\s+/g, "");
    if (s.length < 7)
        return s || "your phone";
    const m = s.match(/^\+\d{1,3}/);
    return `${m ? m[0] : s.slice(0, 3)} •••• ${s.slice(-3)}`;
}
