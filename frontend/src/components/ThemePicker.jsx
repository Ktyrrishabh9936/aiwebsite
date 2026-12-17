import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import ColorPicker from "./ColorPicker";
import { BACKGROUNDS, contrastIssues, DEFAULT_THEME, fixContrast, PALETTE, resolveTheme, themeVars } from "../lib/embedTheme";
import "./ThemePicker.css";

const MODE_CARDS = [
  { key: "auto", name: "Auto", hint: "Matches your website" },
  { key: "light", name: "Light", hint: "Always light" },
  { key: "dark", name: "Dark", hint: "Always dark" },
  { key: "custom", name: "Custom", hint: "Your own colours" },
];
const CORNERS = [{ key: "square", name: "Square" }, { key: "rounded", name: "Rounded" }, { key: "pill", name: "Round" }];
const FONTS = [{ key: "inherit", name: "Website's" }, { key: "system", name: "System" }, { key: "inter", name: "Inter" }];
// How Auto looks on sample websites, for the preview.
const SITES = { light: { bg: "#FFFFFF", fg: "#1F2937", font: "Georgia, serif" }, dark: { bg: "#0F172A", fg: "#E2E8F0", font: "Georgia, serif" } };

function ModeSwatch({ mode }) {
  const pair = { auto: ["#FFFFFF", "#0F172A"], light: ["#FFFFFF", "#FFFFFF"], dark: ["#141821", "#141821"], custom: ["#FFF7ED", "#FF5A1F"] }[mode];
  return <span className="tp-mini" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${pair[0]} 50%, ${pair[1]} 50%)` }}><i /><b /></span>;
}

/** A small live copy of the embed, drawn with the same colours the visitor will see. */
function Preview({ kind, appearance, site }) {
  const look = resolveTheme(appearance, { host: appearance.mode === "auto" ? SITES[site] : null, prefersDark: site === "dark" });
  const vars = themeVars(look, "tp");
  const title = appearance.title || (kind === "chat" ? "Chat with us" : kind === "form" ? "Get in touch" : "Book a meeting");
  return <div className="tp-stage" style={{ background: appearance.mode === "auto" ? SITES[site].bg : site === "dark" ? "#0B0D12" : "#EEF0F3" }}>
    <div className="tp-card" style={vars}>
      <p className="tp-card-title">{title}</p>
      {kind === "booking" && <>
        <div className="tp-days">{["Mon", "Tue", "Wed", "Thu"].map((day, index) => <span key={day} data-on={index === 1 || undefined}>{day}</span>)}</div>
        <div className="tp-slots"><span>10:00</span><span data-on>10:30</span><span>11:00</span></div>
      </>}
      {kind === "chat" && <>
        <p className="tp-bubble">{appearance.greeting || "Hi! How can we help?"}</p>
        <p className="tp-bubble" data-me>I'd like a demo</p>
        <span className="tp-field">Type a message…</span>
      </>}
      {kind === "form" && <><span className="tp-field">Your name</span><span className="tp-field">Phone number</span></>}
      {kind !== "chat" && <span className="tp-cta">{kind === "booking" ? "Confirm booking" : "Send"}</span>}
    </div>
  </div>;
}

/**
 * The look of an embed (booking page, website chat, lead form). `value` holds mode, accent, background, text, radius and font
 * (plus title/greeting for the preview); `onChange(patch)` receives only what changed.
 */
export default function ThemePicker({ kind = "booking", value, onChange }) {
  const appearance = { ...DEFAULT_THEME, ...(value || {}) };
  const [site, setSite] = useState("light");
  const issues = contrastIssues(appearance);
  const custom = appearance.mode === "custom";

  return <div className="tp">
    <div className="tp-modes" role="radiogroup" aria-label="Theme">
      {MODE_CARDS.map((mode) => <button key={mode.key} type="button" role="radio" aria-checked={appearance.mode === mode.key} className="tp-mode"
        onClick={() => onChange({ mode: mode.key })}>
        <ModeSwatch mode={mode.key} /><span className="tp-mode-name">{mode.name}</span><span className="tp-mode-hint">{mode.hint}</span>
      </button>)}
    </div>

    <div className="tp-body">
      <div className="tp-controls">
        <div className="tp-colors">
          <ColorPicker label="Button colour" value={appearance.accent} onChange={(accent) => onChange({ accent })} />
          {custom && <>
            <ColorPicker label="Background" value={appearance.background} colors={BACKGROUNDS} onChange={(background) => onChange({ background })} />
            <ColorPicker label="Text" value={appearance.text} colors={["#111827", "#1F2937", "#374151", "#F3F4F6", "#FFFFFF", ...PALETTE.slice(0, 7)]} onChange={(text) => onChange({ text })} />
          </>}
        </div>
        {appearance.mode === "auto" && <p className="tp-note">Takes the background, text colour and font of the page it sits on. As a plain link it follows the visitor's light or dark setting.</p>}
        {issues.length > 0 && <p className="tp-warn" role="alert"><AlertTriangle size={14} aria-hidden="true" />
          {issues.includes("text") ? "The text is hard to read on this background." : "The button colour is hard to see on this background."}
          <button type="button" onClick={() => onChange(fixContrast(appearance))}>Fix it</button></p>}
        <div className="tp-row">
          <span className="tp-label">Corners</span>
          <div className="tp-seg" role="radiogroup" aria-label="Corners">{CORNERS.map((corner) => <button key={corner.key} type="button" role="radio" aria-checked={appearance.radius === corner.key}
            aria-label={corner.name} title={corner.name} onClick={() => onChange({ radius: corner.key })}><span className="tp-corner" data-r={corner.key} aria-hidden="true" /></button>)}</div>
        </div>
        <div className="tp-row">
          <span className="tp-label">Font</span>
          <div className="tp-seg" role="radiogroup" aria-label="Font">{FONTS.map((font) => <button key={font.key} type="button" role="radio" aria-checked={appearance.font === font.key}
            onClick={() => onChange({ font: font.key })}>{font.name}</button>)}</div>
        </div>
      </div>
      <div className="tp-preview">
        <Preview kind={kind} appearance={appearance} site={site} />
        <div className="tp-seg tp-sites" role="radiogroup" aria-label="Preview on">
          <button type="button" role="radio" aria-checked={site === "light"} onClick={() => setSite("light")}>Light site</button>
          <button type="button" role="radio" aria-checked={site === "dark"} onClick={() => setSite("dark")}>Dark site</button>
        </div>
      </div>
    </div>
  </div>;
}
