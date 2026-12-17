import { buttonText, contrast, contrastIssues, fixContrast, hostFromParams, resolveTheme, themeVars, withLegacy } from "./embedTheme";

test("contrast follows the WCAG formula", () => {
  expect(contrast("#FFFFFF", "#000000")).toBeCloseTo(21, 1);
  expect(contrast("#777777", "#777777")).toBeCloseTo(1, 5);
});

test("orange buttons keep white text; pale buttons get dark text", () => {
  expect(buttonText("#FF5A1F")).toBe("#FFFFFF");
  expect(buttonText("#FDE047")).toBe("#111827");
});

test("auto mode takes the website's background, text and font", () => {
  const look = resolveTheme({ mode: "auto" }, { host: { bg: "#0F172A", fg: "#E2E8F0", font: "Georgia, serif" } });
  expect(look.card).toBe("#0F172A");
  expect(look.text).toBe("#E2E8F0");
  expect(look.font).toBe("Georgia, serif");
  expect(look.blend).toBe(true);
  expect(look.dark).toBe(true);
});

test("auto mode without a website follows the visitor's setting", () => {
  expect(resolveTheme({ mode: "auto" }, { prefersDark: true }).dark).toBe(true);
  expect(resolveTheme({ mode: "auto" }, { prefersDark: false }).dark).toBe(false);
  expect(resolveTheme({ mode: "light" }, { prefersDark: true }).dark).toBe(false);
});

test("unreadable website text and a faint accent are corrected", () => {
  const look = resolveTheme({ mode: "auto", accent: "#FFFF00" }, { host: { bg: "#FFFFFF", fg: "#EEEEEE" } });
  expect(contrast(look.text, look.card)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(look.accent, look.card)).toBeGreaterThanOrEqual(3);
});

test("custom colours are checked and can be fixed in one go", () => {
  const bad = { mode: "custom", background: "#FFFFFF", text: "#EEEEEE", accent: "#FFFF66" };
  expect(contrastIssues(bad)).toEqual(["text", "accent"]);
  expect(contrastIssues(fixContrast(bad))).toEqual([]);
  expect(contrastIssues({ ...bad, mode: "light" })).toEqual([]);
});

test("host params from the loader are validated", () => {
  const host = hostFromParams(new URLSearchParams("sm_bg=%23101010&sm_fg=red&sm_font=Inter%3Bx%7Bcolor%3Ared%7D&sm_accent=%23ABCDEF"));
  expect(host).toEqual({ bg: "#101010", fg: "", font: "Interxcolorred", accent: "#ABCDEF" });
});

test("older embeds map to the new shape", () => {
  expect(withLegacy({ theme: "dark", accent_color: "#123456", rounded: false })).toMatchObject({ mode: "dark", accent: "#123456", radius: "square" });
  expect(withLegacy({ mode: "custom", radius: "pill" })).toMatchObject({ mode: "custom", radius: "pill", accent: "#FF5A1F" });
});

test("themeVars gives css variables with the prefix", () => {
  const vars = themeVars(resolveTheme({ mode: "dark", radius: "pill" }), "bk");
  expect(vars["--bk-ctl"]).toBe("999px");
  expect(vars.colorScheme).toBe("dark");
});
