import { countryByIso } from "../../lib/countries";
import { prefersDarkScheme, resolveTheme, withLegacy } from "../../lib/embedTheme";

/** Visual preview that mirrors the hosted embed form (backend/lead_forms.py EMBED_JS). */
export default function FormPreview({ form }) {
  const a = form.appearance || {};
  const f = form.fields || {};
  const look = resolveTheme(withLegacy(a), { prefersDark: prefersDarkScheme() });
  const accent = look.accent;
  const radius = look.control;
  const palette = { bg: look.card, fg: look.text, mute: look.muted, line: look.line, field: look.soft };
  const input = { width: "100%", border: `1px solid ${palette.line}`, borderRadius: radius, padding: "10px 12px", fontSize: 14, background: palette.field, color: palette.mute };
  const country = countryByIso(f.phone?.default_country);
  const Field = ({ name, children }) => f[name]?.enabled ? (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 5 }}>{f[name].label}{f[name].required ? " *" : ""}</div>
      {children}
    </div>
  ) : null;
  return (
    <div aria-label="Form preview" style={{ fontFamily: look.font, background: palette.bg, color: palette.fg, border: `1px solid ${palette.line}`, borderRadius: look.radius, padding: 24, boxShadow: "0 10px 30px rgba(15,23,42,.08)" }}>
      {form.status !== "active" && <div style={{ fontSize: 11, fontWeight: 700, color: "#b45309", background: "#fef3c7", borderRadius: 999, display: "inline-block", padding: "2px 8px", marginBottom: 10 }}>Paused — visitors see “not accepting submissions”</div>}
      {a.title && <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>{a.title}</div>}
      {a.subtitle && <div style={{ fontSize: 13, color: palette.mute, marginBottom: 16, lineHeight: 1.5 }}>{a.subtitle}</div>}
      <Field name="full_name"><div style={input}>{f.full_name?.placeholder || " "}</div></Field>
      <Field name="email"><div style={input}>{f.email?.placeholder || " "}</div></Field>
      <Field name="phone">
        <div style={{ display: "flex", gap: 8 }}>
          <div style={{ ...input, width: 104, flex: "none", color: palette.fg }}>{country.flag} {country.dial} ▾</div>
          <div style={input}>{f.phone?.placeholder || " "}</div>
        </div>
      </Field>
      <Field name="requirement"><div style={{ ...input, minHeight: 72 }}>{f.requirement?.placeholder || " "}</div></Field>
      <div style={{ background: accent, color: look.onAccent, textAlign: "center", fontWeight: 700, fontSize: 14, borderRadius: radius, padding: "12px 16px", marginTop: 4 }}>{a.button_label || "Submit"}</div>
      <div style={{ textAlign: "center", fontSize: 10, color: palette.mute, marginTop: 10 }}>Secured by SalesMars</div>
    </div>
  );
}
