// The four SalesMars agent characters (design board "AI agent characters"). Each has one job, one face and one colour.
const frame = (size, label, children) => <svg width={size} height={size} viewBox="0 0 200 200" role={label ? "img" : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true}>{children}</svg>;
const shadow = (rx) => <ellipse cx="100" cy="182" rx={rx} ry="6" fill="#000" opacity="0.35" />;

export const CHARACTERS = {
  rova: { name: "Rova", role: "Lead qualifier", color: "#FF5A1F", label: "Rova, an orange round robot wearing a headset",
    art: <>{shadow(44)}<line x1="100" y1="50" x2="100" y2="32" stroke="#FF9A30" strokeWidth="4" strokeLinecap="round" /><circle cx="100" cy="28" r="6" fill="#FF9A30" /><circle cx="100" cy="110" r="60" fill="#FF5A1F" />
      <rect x="62" y="88" width="76" height="40" rx="20" fill="#100806" /><circle cx="86" cy="106" r="6" fill="#F5F0E8" /><circle cx="114" cy="106" r="6" fill="#F5F0E8" />
      <path d="M92 118 Q100 124 108 118" fill="none" stroke="#F5F0E8" strokeWidth="3" strokeLinecap="round" /><rect x="32" y="94" width="14" height="30" rx="7" fill="#F5F0E8" />
      <path d="M39 124 Q42 150 70 152" fill="none" stroke="#F5F0E8" strokeWidth="4" strokeLinecap="round" /><circle cx="74" cy="152" r="5" fill="#F5F0E8" /></> },
  orbit: { name: "Orbit", role: "Sales strategist", color: "#FF9A30", label: "Orbit, a tall amber capsule robot with a ring around it",
    art: <>{shadow(40)}<circle cx="164" cy="52" r="8" fill="#F5F0E8" /><rect x="60" y="48" width="80" height="124" rx="40" fill="#FF9A30" /><rect x="70" y="76" width="60" height="34" rx="17" fill="#100806" />
      <path d="M82 96 q6 -6 12 0" fill="none" stroke="#F5F0E8" strokeWidth="3" strokeLinecap="round" /><path d="M106 96 q6 -6 12 0" fill="none" stroke="#F5F0E8" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="100" cy="134" rx="70" ry="14" fill="none" stroke="#F5F0E8" strokeWidth="4" transform="rotate(-12 100 134)" /></> },
  ping: { name: "Ping", role: "Follow-up agent", color: "#F5F0E8", label: "Ping, an ivory square robot with sound waves",
    art: <>{shadow(44)}<rect x="50" y="62" width="100" height="100" rx="28" fill="#F5F0E8" /><rect x="64" y="86" width="72" height="36" rx="18" fill="#100806" /><circle cx="86" cy="104" r="6" fill="#FF5A1F" /><circle cx="114" cy="104" r="6" fill="#FF5A1F" />
      <rect x="94" y="48" width="12" height="16" rx="6" fill="#FF5A1F" /><path d="M162 94 q12 18 0 36" fill="none" stroke="#FF5A1F" strokeWidth="4" strokeLinecap="round" />
      <path d="M174 84 q20 28 0 56" fill="none" stroke="#FF5A1F" strokeWidth="4" strokeLinecap="round" opacity="0.55" /><path d="M38 94 q-12 18 0 36" fill="none" stroke="#FF5A1F" strokeWidth="4" strokeLinecap="round" /></> },
  pulse: { name: "Pulse", role: "Sales analyst", color: "#47C78A", label: "Pulse, a dark hexagon robot with a chart line on its chest",
    art: <>{shadow(44)}<polygon points="100,38 154,68 154,142 100,172 46,142 46,68" fill="#2C1B15" stroke="#FF5A1F" strokeWidth="3" strokeLinejoin="round" /><rect x="66" y="72" width="68" height="32" rx="16" fill="#100806" />
      <rect x="80" y="82" width="12" height="12" rx="3" fill="#47C78A" /><rect x="108" y="82" width="12" height="12" rx="3" fill="#47C78A" />
      <polyline points="66,140 82,126 96,132 112,114 134,118" fill="none" stroke="#47C78A" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></> },
  // Agents the owner creates have no character of their own.
  custom: { name: "Agent", role: "Custom agent", color: "#B9A99C", label: "",
    art: <><rect x="50" y="70" width="100" height="90" rx="30" fill="#2C1B15" stroke="#817268" strokeWidth="4" /><line x1="100" y1="70" x2="100" y2="46" stroke="#817268" strokeWidth="4" strokeLinecap="round" /><circle cx="100" cy="42" r="6" fill="#817268" />
      <circle cx="84" cy="112" r="6" fill="#F5F0E8" /><circle cx="116" cy="112" r="6" fill="#F5F0E8" /></> },
};

/** One character by key: "rova", "orbit", "ping", "pulse" or "custom". Decorative unless `labelled` is set. */
export default function CrewCharacter({ who, size = 44, labelled = false }) {
  const character = CHARACTERS[who] || CHARACTERS.custom;
  return frame(size, labelled ? character.label : "", character.art);
}
export const Rova = (props) => <CrewCharacter who="rova" {...props} />;
export const Orbit = (props) => <CrewCharacter who="orbit" {...props} />;
export const Ping = (props) => <CrewCharacter who="ping" {...props} />;
export const Pulse = (props) => <CrewCharacter who="pulse" {...props} />;
