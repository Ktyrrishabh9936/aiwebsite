import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import "./Modal.css";

const stack = [];

// The one dialog for set-up and edit forms. size: "md" (560), "lg" (760), "full" (whole screen, for long set-ups).
// Closes on Escape and on a click outside, unless `locked` (e.g. while saving).
export default function Modal({ title, subtitle, size = "md", onClose, locked = false, footer, children, as: Box = "div", bodyClassName = "", ...rest }) {
  const boxRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const first = boxRef.current?.querySelector("input:not([type=hidden]), select, textarea, button:not(.md-close)");
    (first || boxRef.current)?.focus?.({ preventScroll: true });
    return () => { document.body.style.overflow = overflow; previous?.focus?.({ preventScroll: true }); };
  }, []);
  // Dialogs can stack (an edit form over a set-up screen): Escape closes only the top one.
  const token = useRef({});
  useEffect(() => { const id = token.current; stack.push(id); return () => { stack.splice(stack.indexOf(id), 1); }; }, []);
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape" && !locked && stack[stack.length - 1] === token.current) onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked, onClose]);
  return createPortal(
    <div className="sm md-veil" data-size={size} onMouseDown={(event) => { if (event.target === event.currentTarget && !locked) onClose?.(); }}>
      <Box ref={boxRef} className="md-box" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} {...rest}>
        <header className="md-head">
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button type="button" className="md-close" aria-label="Close" onClick={onClose} disabled={locked}><X size={18} /></button>
        </header>
        <div className={`md-body ${bodyClassName}`.trim()}>{children}</div>
        {footer && <footer className="md-foot">{footer}</footer>}
      </Box>
    </div>,
    document.body,
  );
}
