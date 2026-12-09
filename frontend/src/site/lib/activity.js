// Visitor activity for the current tab: when they arrived and what they looked at.
// Kept in sessionStorage only and sent with a lead (form submit, demo exit). No cookies.
const KEY = "salesmars-activity";
function read() {
    try {
        const a = JSON.parse(sessionStorage.getItem(KEY) ?? "");
        if (a && typeof a.start === "number" && Array.isArray(a.seen))
            return a;
    }
    catch { }
    const a = { start: Date.now(), seen: [] };
    sessionStorage.setItem(KEY, JSON.stringify(a));
    return a;
}
export function markSeen(label) {
    const a = read();
    if (!label || a.seen.includes(label) || a.seen.length >= 60)
        return;
    a.seen.push(label.slice(0, 80));
    sessionStorage.setItem(KEY, JSON.stringify(a));
}
export function activity() {
    const a = read();
    return { seconds: Math.round((Date.now() - a.start) / 1000), explored: a.seen };
}
