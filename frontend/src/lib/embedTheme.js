// One look for everything an owner embeds (booking page, website chat, lead forms). Same model as backend/embed_theme.py.
// mode: auto (match the website it sits on, or the visitor's light/dark setting) | light | dark | custom.

export const DEFAULT_THEME = { mode: "auto", accent: "#FF5A1F", background: "#FFFFFF", text: "#111827", radius: "rounded", font: "inherit" };
export const MODES = ["auto", "light", "dark", "custom"];
export const RADII = ["square", "rounded", "pill"];
// A curated set that looks good on light and dark sites; SalesMars orange first.
export const PALETTE = ["#FF5A1F", "#E11D48", "#DB2777", "#C026D3", "#7C3AED", "#4F46E5", "#2563EB", "#0284C7",
  "#0891B2", "#0D9488", "#059669", "#16A34A", "#65A30D", "#CA8A04", "#EA580C", "#111827"];
export const BACKGROUNDS = ["#FFFFFF", "#F8FAFC", "#F5F5F4", "#FFF7ED", "#ECFEFF", "#F0FDF4", "#1F2937", "#111827", "#0B0D12", "#0F172A", "#1E1B4B", "#271A12"];
export const SYSTEM_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const INTER = "Inter, " + SYSTEM_FONT;
const LIGHT = { page: "#F6F7F9", card: "#FFFFFF", text: "#111827" };
const DARK = { page: "#0B0D12", card: "#141821", text: "#F3F4F6" };

export const isHex = (value) => /^#[0-9a-fA-F]{6}$/.test(String(value || ""));
const hex = (value, fallback) => (isHex(value) ? String(value).toUpperCase() : fallback);
const rgb = (color) => [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16));
const toHex = (parts) => "#" + parts.map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("").toUpperCase();

export function luminance(color) {
  const [r, g, b] = rgb(hex(color, "#FFFFFF")).map((value) => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(first, second) {
  const [a, b] = [luminance(first), luminance(second)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}
/** Mix `a` toward `b` by t (0..1). */
export function mix(a, b, t) {
  const [x, y] = [rgb(hex(a, "#FFFFFF")), rgb(hex(b, "#000000"))];
  return toHex(x.map((value, index) => value + (y[index] - value) * t));
}
/** White or near-black, whichever reads better on `bg`. */
export const readableOn = (bg) => (contrast(bg, "#FFFFFF") >= contrast(bg, "#111827") ? "#FFFFFF" : "#111827");
export const isDark = (bg) => luminance(bg) < 0.4;

/** Nudges `color` toward `toward` until it has at least `ratio` contrast with `bg`. */
function ensure(color, bg, ratio, toward) {
  if (contrast(color, bg) >= ratio) return color;
  for (let t = 0.1; t <= 1.001; t += 0.1) { const next = mix(color, toward, t); if (contrast(next, bg) >= ratio) return next; }
  return toward;
}

/** Text on a filled button: white whenever it is readable at button size (bold text needs 3:1). */
export function buttonText(bg) {
  return contrast(bg, "#FFFFFF") >= 3 ? "#FFFFFF" : "#111827";
}

/** Problems with a custom colour combination, for the owner's warning. */
export function contrastIssues(theme) {
  const t = { ...DEFAULT_THEME, ...(theme || {}) };
  if (t.mode !== "custom") return [];
  const issues = [];
  if (contrast(t.text, t.background) < 4.5) issues.push("text");
  if (contrast(t.accent, t.background) < 3) issues.push("accent");
  return issues;
}
/** The same theme with readable text and accent (one-click fix). */
export function fixContrast(theme) {
  const t = { ...DEFAULT_THEME, ...(theme || {}) };
  const text = contrast(t.text, t.background) >= 4.5 ? t.text : readableOn(t.background);
  return { ...t, text, accent: ensure(t.accent, t.background, 3, readableOn(t.background)) };
}

/** What the loader script read from the host page (URL params sm_bg, sm_fg, sm_font, sm_accent), validated. */
export function hostFromParams(params) {
  const get = (name) => (params && params.get ? params.get(name) : null);
  const font = String(get("sm_font") || "").replace(/[^\w\s,'"-]/g, "").slice(0, 200);
  return { bg: isHex(get("sm_bg")) ? get("sm_bg") : "", fg: isHex(get("sm_fg")) ? get("sm_fg") : "", font, accent: isHex(get("sm_accent")) ? get("sm_accent") : "" };
}

/**
 * Colours ready to use. `host` = what the website looks like (auto mode inside a loader), `prefersDark` = the visitor's setting.
 * Returns page (behind the card; transparent when it blends into a website), card, text, muted, line, soft, accent, onAccent,
 * radius / control radius in px and the font stack.
 */
export function resolveTheme(appearance, { host = null, prefersDark = false } = {}) {
  const t = { ...DEFAULT_THEME, ...(appearance || {}) };
  if (!MODES.includes(t.mode)) t.mode = appearance?.theme === "dark" ? "dark" : appearance?.theme === "light" ? "light" : "auto";
  let page; let card; let text; let blend = false; let font = t.font === "inter" ? INTER : SYSTEM_FONT;
  if (t.mode === "custom") {
    card = hex(t.background, "#FFFFFF"); text = hex(t.text, readableOn(card)); page = mix(card, readableOn(card), 0.04);
  } else if (t.mode === "auto" && host?.bg) {
    card = host.bg; text = host.fg && contrast(host.fg, card) >= 4.5 ? host.fg : readableOn(card); page = "transparent"; blend = true;
    if (t.font === "inherit" && host.font) font = host.font;
  } else {
    const base = t.mode === "dark" || (t.mode === "auto" && prefersDark) ? DARK : LIGHT;
    ({ page, card, text } = base);
  }
  if (contrast(text, card) < 4.5) text = readableOn(card);
  let accent = hex(t.accent, DEFAULT_THEME.accent);
  if (t.mode === "auto" && host?.accent && accent === DEFAULT_THEME.accent) accent = host.accent;
  accent = ensure(accent, card, 3, readableOn(card));
  const muted = ensure(mix(text, card, 0.35), card, 4.5, text);
  return {
    mode: t.mode, dark: isDark(card), blend, page, card, text, muted, accent,
    line: mix(card, text, 0.14), soft: mix(card, text, 0.06), onAccent: buttonText(accent),
    radius: { square: 4, rounded: 16, pill: 24 }[t.radius] ?? 16, control: { square: 4, rounded: 10, pill: 999 }[t.radius] ?? 10, font,
  };
}

/** An appearance in the current shape; older embeds only stored theme light/dark, accent_color and rounded. */
export function withLegacy(appearance) {
  const a = appearance || {};
  return {
    ...a,
    mode: MODES.includes(a.mode) ? a.mode : a.theme === "dark" ? "dark" : a.theme === "light" ? "light" : "auto",
    accent: isHex(a.accent) ? a.accent : isHex(a.accent_color) ? a.accent_color : DEFAULT_THEME.accent,
    radius: RADII.includes(a.radius) ? a.radius : a.rounded === false ? "square" : "rounded",
    font: ["inherit", "system", "inter"].includes(a.font) ? a.font : "inherit",
  };
}

/** CSS custom properties for a renderer, e.g. themeVars(resolved, "bk") -> { "--bk-card": ... }. */
export function themeVars(r, prefix) {
  return {
    [`--${prefix}-bg`]: r.page, [`--${prefix}-card`]: r.card, [`--${prefix}-text`]: r.text, [`--${prefix}-muted`]: r.muted,
    [`--${prefix}-line`]: r.line, [`--${prefix}-soft`]: r.soft, [`--${prefix}-accent`]: r.accent, [`--${prefix}-on-accent`]: r.onAccent,
    [`--${prefix}-radius`]: `${r.radius}px`, [`--${prefix}-ctl`]: `${r.control}px`, [`--${prefix}-font`]: r.font,
    colorScheme: r.dark ? "dark" : "light",
  };
}

/** The visitor's light/dark setting, read once. */
export const prefersDarkScheme = () => { try { return window.matchMedia("(prefers-color-scheme: dark)").matches; } catch { return false; } };
