export function track(event, props = {}) {
    if (typeof window === "undefined")
        return;
    const w = window;
    (w.dataLayer ??= []).push({ event, ...props });
}
