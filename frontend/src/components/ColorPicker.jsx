import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { isHex, PALETTE } from "../lib/embedTheme";
import "./ThemePicker.css";

/**
 * A colour as a swatch button. Clicking opens a small panel with ready colours and a free colour wheel;
 * the colour code is shown (and can be typed) only inside that panel.
 */
export default function ColorPicker({ label, value, onChange, colors = PALETTE }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(value || "");
  const box = useRef(null);
  useEffect(() => { setCode(value || ""); }, [value]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => { if (box.current && !box.current.contains(event.target)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const pick = (color) => { onChange(color.toUpperCase()); };
  const onKey = (event) => {
    // Escape closes this panel only, not the dialog around it.
    if (event.key === "Escape" && open) { event.stopPropagation(); event.nativeEvent.stopImmediatePropagation?.(); setOpen(false); }
  };
  const typed = (text) => {
    const next = text.startsWith("#") ? text : `#${text}`;
    setCode(next);
    if (isHex(next)) pick(next);
  };

  return <div className="cp" ref={box} onKeyDown={onKey}>
    <button type="button" className="cp-btn" aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}: ${value}`} onClick={() => setOpen(!open)}>
      <span className="cp-dot" style={{ background: value }} aria-hidden="true" />
      <span>{label}</span>
    </button>
    {open && <div className="cp-pop" role="dialog" aria-label={`Choose ${label.toLowerCase()}`}>
      <div className="cp-grid">{colors.map((color) => {
        const on = String(value).toUpperCase() === color.toUpperCase();
        return <button key={color} type="button" className="cp-swatch" style={{ background: color }} aria-label={color} aria-pressed={on} onClick={() => { pick(color); setOpen(false); }}>
          {on && <Check size={14} aria-hidden="true" />}</button>;
      })}</div>
      <div className="cp-own">
        <label className="cp-wheel" title="Any colour">
          <input type="color" value={isHex(value) ? value : "#FF5A1F"} onChange={(event) => pick(event.target.value)} aria-label="Any colour" />
          <span aria-hidden="true" />
        </label>
        <input className="cp-code" value={code} maxLength={7} spellCheck={false} aria-label="Colour code" onChange={(event) => typed(event.target.value.trim())}
          aria-invalid={code && !isHex(code) ? true : undefined} />
      </div>
    </div>}
  </div>;
}
