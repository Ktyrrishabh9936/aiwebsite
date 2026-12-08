import { useEffect } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, [tabindex]:not([tabindex="-1"])';

// The phone sidebar drawer: while open, the page behind it does not scroll, Escape closes it, Tab stays inside it,
// and on close focus returns to the button that opened it.
export default function useDrawer(open, close, boxRef, openerRef) {
  useEffect(() => {
    if (!open) return undefined;
    const box = boxRef.current;
    const opener = openerRef.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = () => [...(box?.querySelectorAll(FOCUSABLE) || [])];
    focusable()[0]?.focus({ preventScroll: true });
    const onKey = (event) => {
      // A menu opened from inside the drawer (the AI model list) handles its own keys.
      if (event.target.closest?.("[data-radix-popper-content-wrapper]")) return;
      if (event.key === "Escape") { close(); return; }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (!box.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", onKey); opener?.focus?.({ preventScroll: true }); };
  }, [open, close, boxRef, openerRef]);
}
