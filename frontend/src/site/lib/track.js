export function track(event, props = {}) {
    if (typeof window === "undefined" || !process.env.REACT_APP_ANALYTICS_KEY)
        return;
    const w = window;
    (w.dataLayer ??= []).push({ event, ...props });
}
