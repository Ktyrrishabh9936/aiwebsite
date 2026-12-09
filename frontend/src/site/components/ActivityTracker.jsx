import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { markSeen } from "../lib/activity";
/** Records pages visited and homepage sections scrolled into view (see lib/activity). */
export function ActivityTracker() {
    const path = useLocation().pathname;
    useEffect(() => {
        if (!path.startsWith("/demo/"))
            markSeen(path === "/" ? "Page: Home" : `Page: ${path}`);
        const io = new IntersectionObserver((entries) => {
            for (const e of entries) {
                if (!e.isIntersecting)
                    continue;
                const h = document.getElementById(e.target.getAttribute("aria-labelledby") ?? "");
                const t = h?.innerText?.replace(/\s+/g, " ").trim();
                if (t)
                    markSeen(`Section: ${t}`);
                io.unobserve(e.target);
            }
        }, { rootMargin: "-45% 0px -45% 0px" }); // counts a section once it crosses the middle of the screen, however tall it is
        document.querySelectorAll("section[aria-labelledby]").forEach((s) => io.observe(s));
        return () => io.disconnect();
    }, [path]);
    return null;
}
