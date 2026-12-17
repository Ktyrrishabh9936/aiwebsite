"""One look for everything an owner embeds on their website: booking page, website chat and lead forms.

mode:
  auto    match the website the embed sits on (the loader script reads its colours and font); a direct link follows
          the visitor's light / dark setting
  light   white card, dark text
  dark    dark card, light text
  custom  the owner's own background and text colours
accent is used for buttons and highlights in every mode. The public pages pick readable text on top of it.
"""
import re

from fastapi import HTTPException

HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
MODES = ("auto", "light", "dark", "custom")
RADII = ("square", "rounded", "pill")
FONTS = ("inherit", "system", "inter")
THEME_KEYS = ("mode", "accent", "background", "text", "radius", "font")
DEFAULT_THEME = {"mode": "auto", "accent": "#FF5A1F", "background": "#FFFFFF", "text": "#111827", "radius": "rounded", "font": "inherit"}


def _hex(value):
    value = str(value or "").strip()
    return value.upper() if HEX.match(value) else ""


def clean_theme(incoming=None, stored=None, legacy_accent=None, legacy_theme=None, legacy_rounded=None):
    """Validated theme. ``incoming`` comes from the owner and is checked strictly (422 on a bad value);
    ``stored`` is what is saved (older documents may only have accent / theme / rounded) and falls back quietly."""
    incoming = incoming if isinstance(incoming, dict) else {}
    stored = stored if isinstance(stored, dict) else {}
    out = dict(DEFAULT_THEME)
    # Older documents: a light/dark choice and one accent colour.
    if stored.get("mode") in MODES:
        out["mode"] = stored["mode"]
    elif legacy_theme in ("light", "dark"):
        out["mode"] = legacy_theme
    for key in ("accent", "background", "text"):
        value = _hex(stored.get(key)) or (_hex(legacy_accent) if key == "accent" else "")
        if value:
            out[key] = value
    if stored.get("radius") in RADII:
        out["radius"] = stored["radius"]
    elif legacy_rounded is False:
        out["radius"] = "square"
    if stored.get("font") in FONTS:
        out["font"] = stored["font"]

    if "mode" in incoming:
        if incoming["mode"] not in MODES:
            raise HTTPException(422, "Theme must be auto, light, dark or custom")
        out["mode"] = incoming["mode"]
    for key, label in (("accent", "Accent"), ("background", "Background"), ("text", "Text")):
        if key in incoming:
            value = _hex(incoming[key])
            if not value:
                raise HTTPException(422, f"{label} colour must be a hex value like #FF5A1F")
            out[key] = value
    if "radius" in incoming:
        if incoming["radius"] not in RADII:
            raise HTTPException(422, "Corners must be square, rounded or pill")
        out["radius"] = incoming["radius"]
    if "font" in incoming:
        if incoming["font"] not in FONTS:
            raise HTTPException(422, "Font must be inherit, system or inter")
        out["font"] = incoming["font"]
    return out


def legacy_theme_name(theme):
    """The old light/dark field, kept for readers that only know it."""
    if theme["mode"] == "dark":
        return "dark"
    if theme["mode"] == "custom":
        return "dark" if luminance(theme["background"]) < 0.4 else "light"
    return "light"


def luminance(color):
    color = _hex(color) or "#FFFFFF"
    channels = []
    for index in (1, 3, 5):
        value = int(color[index:index + 2], 16) / 255
        channels.append(value / 12.92 if value <= 0.03928 else ((value + 0.055) / 1.055) ** 2.4)
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]


def contrast(first, second):
    a, b = sorted((luminance(first), luminance(second)), reverse=True)
    return (a + 0.05) / (b + 0.05)


# Loader scripts paste this in: it reads how the website looks around the embed spot, so "Auto" can match it.
HOST_LOOK_JS = r"""
  function smHex(c){ var m = String(c || "").match(/rgba?\(([^)]+)\)/); if (!m) return ""; var p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
    if (p.length > 3 && p[3] < 0.6) return ""; return "#" + p.slice(0, 3).map(function(v){ return ("0" + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(""); }
  function smLook(node){
    var out = {}, n = node && node.nodeType === 1 ? node : document.body;
    for (var el = n; el && el.nodeType === 1; el = el.parentElement) { var b = smHex(getComputedStyle(el).backgroundColor); if (b) { out.bg = b; break; } }
    if (!out.bg) out.bg = smHex(getComputedStyle(document.documentElement).backgroundColor) || "#ffffff";
    var cs = getComputedStyle(n); out.fg = smHex(cs.color); out.font = String(cs.fontFamily || "").slice(0, 200);
    var btn = document.querySelector("button:not([data-salesmars]), .btn, .button, [class*='btn-primary']");
    if (btn) { var bb = smHex(getComputedStyle(btn).backgroundColor); if (bb && bb !== out.bg) out.accent = bb; }
    return out;
  }
  function smAddLook(url, node){ try { var l = smLook(node); if (l.bg) url.searchParams.set("sm_bg", l.bg); if (l.fg) url.searchParams.set("sm_fg", l.fg);
    if (l.font) url.searchParams.set("sm_font", l.font); if (l.accent) url.searchParams.set("sm_accent", l.accent); } catch(e) {} }
"""


# The same colour rules as frontend/src/lib/embedTheme.js, for form.js (which draws the form straight into the page).
RESOLVE_JS = r"""
  function smRgb(h){ return [1,3,5].map(function(i){ return parseInt(h.slice(i, i + 2), 16); }); }
  function smOk(h){ return /^#[0-9a-fA-F]{6}$/.test(String(h || "")); }
  function smLum(h){ var c = smRgb(smOk(h) ? h : "#ffffff").map(function(v){ v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126*c[0] + 0.7152*c[1] + 0.0722*c[2]; }
  function smCon(a, b){ var x = smLum(a), y = smLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function smMix(a, b, t){ var x = smRgb(a), y = smRgb(b); return "#" + x.map(function(v, i){ return ("0" + Math.round(v + (y[i] - v) * t).toString(16)).slice(-2); }).join(""); }
  function smOn(bg){ return smCon(bg, "#ffffff") >= smCon(bg, "#111827") ? "#ffffff" : "#111827"; }
  function smEnsure(c, bg, r, to){ if (smCon(c, bg) >= r) return c; for (var t = 0.1; t <= 1.001; t += 0.1) { var n = smMix(c, to, t); if (smCon(n, bg) >= r) return n; } return to; }
  function smResolve(a, host, prefersDark){
    var mode = ["auto","light","dark","custom"].indexOf(a.mode) >= 0 ? a.mode : (a.theme === "dark" ? "dark" : a.theme === "light" ? "light" : "auto");
    var sys = "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif", font = a.font === "inter" ? "Inter," + sys : sys, card, text;
    if (mode === "custom") { card = smOk(a.background) ? a.background : "#ffffff"; text = smOk(a.text) ? a.text : smOn(card); }
    else if (mode === "auto" && host && smOk(host.bg)) { card = host.bg; text = smOk(host.fg) && smCon(host.fg, card) >= 4.5 ? host.fg : smOn(card); if (a.font !== "system" && a.font !== "inter" && host.font) font = host.font; }
    else if (mode === "dark" || (mode === "auto" && prefersDark)) { card = "#141821"; text = "#f3f4f6"; }
    else { card = "#ffffff"; text = "#111827"; }
    if (smCon(text, card) < 4.5) text = smOn(card);
    var accent = smOk(a.accent) ? a.accent : (smOk(a.accent_color) ? a.accent_color : "#FF5A1F");
    if (mode === "auto" && host && smOk(host.accent) && accent.toUpperCase() === "#FF5A1F") accent = host.accent;
    accent = smEnsure(accent, card, 3, smOn(card));
    var radius = a.radius || (a.rounded === false ? "square" : "rounded");
    return {card: card, text: text, muted: smEnsure(smMix(text, card, 0.35), card, 4.5, text), line: smMix(card, text, 0.16), field: smMix(card, text, 0.03),
      accent: accent, on: smCon(accent, "#ffffff") >= 3 ? "#ffffff" : "#111827", font: font, box: {square: "6px", rounded: "18px", pill: "26px"}[radius] || "18px", ctl: {square: "4px", rounded: "12px", pill: "999px"}[radius] || "12px",
      dark: smLum(card) < 0.4};
  }
"""
