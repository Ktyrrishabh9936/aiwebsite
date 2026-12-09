import { useEffect, useRef } from "react";
/** Fades children in on scroll. CSS disables the effect under prefers-reduced-motion. */
export function Reveal({ children, className = "" }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el)
            return;
        const io = new IntersectionObserver(([e]) => {
            if (e.isIntersecting) {
                el.classList.add("in");
                io.disconnect();
            }
        }, { rootMargin: "0px 0px -10% 0px" });
        io.observe(el);
        return () => io.disconnect();
    }, []);
    return <div ref={ref} className={`reveal ${className}`}>{children}</div>;
}
