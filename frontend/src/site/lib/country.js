// The Next.js site read the visitor's country from the host's IP headers. In the browser we read it from the
// device's time zone, then its language (for example en-IN), and default to the US, as the original did.
const ZONES = {
  "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Europe/London": "GB", "Europe/Belfast": "GB", "Asia/Dubai": "AE",
  "Asia/Singapore": "SG", "Europe/Berlin": "DE", "Europe/Busingen": "DE",
};
const CANADA = /^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Montreal|Moncton|Glace_Bay|Goose_Bay|Whitehorse|Yellowknife|Iqaluit|Dawson|Dawson_Creek|Creston|Fort_Nelson|Rankin_Inlet|Resolute|Cambridge_Bay|Inuvik|Atikokan|Blanc-Sablon|Swift_Current)$/;
const US = /^(America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Indiana\/.*|Kentucky\/.*|North_Dakota\/.*|Menominee|Juneau|Sitka|Nome|Adak|Yakutat|Metlakatla)|Pacific\/Honolulu)$/;

/** ISO-3166 alpha-2 country of the visitor. Defaults to US when unknown. */
export function detectCountry() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (ZONES[zone]) return ZONES[zone];
    if (CANADA.test(zone)) return "CA";
    if (US.test(zone)) return "US";
    if (zone.startsWith("Australia/")) return "AU";
    const region = (navigator.languages || [navigator.language]).map((tag) => (tag || "").split("-")[1]).find((part) => /^[A-Z]{2}$/i.test(part || ""));
    if (region) return region.toUpperCase();
  } catch {
    // No Intl or navigator: fall through.
  }
  return "US";
}
