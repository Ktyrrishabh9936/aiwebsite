// SalesMars agent characters (design board "AI agent characters"). Each has one job, one face and one colour.
// Same drawing rules for all: 200x200, a floor shadow, a dark visor with two eyes, one distinctive body shape and one prop.
const frame = (size, label, children) => <svg width={size} height={size} viewBox="0 0 200 200" role={label ? "img" : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true}>{children}</svg>;
const shadow = (rx) => <ellipse cx="100" cy="182" rx={rx} ry="6" fill="#000" opacity="0.35" />;
const eyes = (y, colour = "#F5F0E8", x1 = 86, x2 = 114) => <><circle cx={x1} cy={y} r="6" fill={colour} /><circle cx={x2} cy={y} r="6" fill={colour} /></>;

/** The plain face for agents the owner creates; `tint` gives each one its own colour. */
const customArt = (tint = "#817268") => <>{shadow(40)}<rect x="50" y="70" width="100" height="90" rx="30" fill="#2C1B15" stroke={tint} strokeWidth="4" />
  <line x1="100" y1="70" x2="100" y2="46" stroke={tint} strokeWidth="4" strokeLinecap="round" /><circle cx="100" cy="42" r="6" fill={tint} />
  <rect x="66" y="96" width="68" height="32" rx="16" fill="#100806" />{eyes(112, tint)}</>;

export const CHARACTERS = {
  rova: { name: "Rova", role: "Calling agent", color: "#FF5A1F", label: "Rova, an orange round robot wearing a headset",
    art: <>{shadow(44)}<line x1="100" y1="50" x2="100" y2="32" stroke="#FF9A30" strokeWidth="4" strokeLinecap="round" /><circle cx="100" cy="28" r="6" fill="#FF9A30" /><circle cx="100" cy="110" r="60" fill="#FF5A1F" />
      <rect x="62" y="88" width="76" height="40" rx="20" fill="#100806" />{eyes(106)}
      <path d="M92 118 Q100 124 108 118" fill="none" stroke="#F5F0E8" strokeWidth="3" strokeLinecap="round" /><rect x="32" y="94" width="14" height="30" rx="7" fill="#F5F0E8" />
      <path d="M39 124 Q42 150 70 152" fill="none" stroke="#F5F0E8" strokeWidth="4" strokeLinecap="round" /><circle cx="74" cy="152" r="5" fill="#F5F0E8" /></> },
  orbit: { name: "Orbit", role: "Sales strategist", color: "#FF9A30", label: "Orbit, a tall amber capsule robot with a ring around it",
    art: <>{shadow(40)}<circle cx="164" cy="52" r="8" fill="#F5F0E8" /><rect x="60" y="48" width="80" height="124" rx="40" fill="#FF9A30" /><rect x="70" y="76" width="60" height="34" rx="17" fill="#100806" />
      <path d="M82 96 q6 -6 12 0" fill="none" stroke="#F5F0E8" strokeWidth="3" strokeLinecap="round" /><path d="M106 96 q6 -6 12 0" fill="none" stroke="#F5F0E8" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="100" cy="134" rx="70" ry="14" fill="none" stroke="#F5F0E8" strokeWidth="4" transform="rotate(-12 100 134)" /></> },
  ping: { name: "Ping", role: "Follow-up agent", color: "#F5F0E8", label: "Ping, an ivory square robot with sound waves",
    art: <>{shadow(44)}<rect x="50" y="62" width="100" height="100" rx="28" fill="#F5F0E8" /><rect x="64" y="86" width="72" height="36" rx="18" fill="#100806" />{eyes(104, "#FF5A1F")}
      <rect x="94" y="48" width="12" height="16" rx="6" fill="#FF5A1F" /><path d="M162 94 q12 18 0 36" fill="none" stroke="#FF5A1F" strokeWidth="4" strokeLinecap="round" />
      <path d="M174 84 q20 28 0 56" fill="none" stroke="#FF5A1F" strokeWidth="4" strokeLinecap="round" opacity="0.55" /><path d="M38 94 q-12 18 0 36" fill="none" stroke="#FF5A1F" strokeWidth="4" strokeLinecap="round" /></> },
  pitch: { name: "Pitch", role: "Proposal agent", color: "#FFC24B", label: "Pitch, a golden arch-shaped robot holding a proposal with a ribbon",
    art: <>{shadow(44)}<path d="M52 166 V98 a48 48 0 0 1 96 0 V166 Z" fill="#FFC24B" /><rect x="64" y="84" width="72" height="34" rx="17" fill="#100806" />{eyes(101)}
      <path d="M90 128 h20" stroke="#100806" strokeWidth="4" strokeLinecap="round" opacity="0.5" />
      <rect x="128" y="110" width="44" height="56" rx="6" fill="#F5F0E8" transform="rotate(8 150 138)" />
      <path d="M138 126 h22 M138 136 h22 M138 146 h14" stroke="#2C1B15" strokeWidth="3" strokeLinecap="round" transform="rotate(8 150 138)" />
      <circle cx="160" cy="164" r="9" fill="#FF5A1F" /><path d="M155 171 l-4 12 M165 171 l4 12" stroke="#FF5A1F" strokeWidth="4" strokeLinecap="round" /></> },
  halo: { name: "Halo", role: "Customer care agent", color: "#F7A1B0", label: "Halo, a soft pink round robot with a halo and a heart",
    art: <>{shadow(42)}<ellipse cx="100" cy="36" rx="30" ry="8" fill="none" stroke="#FFC24B" strokeWidth="4" /><ellipse cx="100" cy="114" rx="58" ry="56" fill="#F7A1B0" />
      <rect x="64" y="86" width="72" height="34" rx="17" fill="#100806" /><path d="M80 104 q6 -6 12 0 M108 104 q6 -6 12 0" fill="none" stroke="#F5F0E8" strokeWidth="3" strokeLinecap="round" />
      <path d="M100 160 c-18 -12 -24 -20 -24 -28 a10 10 0 0 1 24 -4 a10 10 0 0 1 24 4 c0 8 -6 16 -24 28 z" fill="#FF5A1F" stroke="#F5F0E8" strokeWidth="3" strokeLinejoin="round" /></> },
  bolt: { name: "Bolt", role: "Automation builder", color: "#7AA7FF", label: "Bolt, a blue square robot with a lightning antenna and a gear",
    art: <>{shadow(46)}<path d="M104 22 L90 46 H102 L94 62" fill="none" stroke="#FFC24B" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="48" y="62" width="104" height="100" rx="18" fill="#7AA7FF" /><rect x="62" y="84" width="76" height="34" rx="10" fill="#100806" />
      <rect x="80" y="95" width="12" height="12" rx="3" fill="#F5F0E8" /><rect x="108" y="95" width="12" height="12" rx="3" fill="#F5F0E8" />
      <g transform="translate(152 148)"><circle r="17" fill="#2C1B15" stroke="#F5F0E8" strokeWidth="4" strokeDasharray="7 5" /><circle r="6" fill="#F5F0E8" /></g>
      <path d="M78 136 h44" stroke="#100806" strokeWidth="4" strokeLinecap="round" opacity="0.45" /></> },
  echo: { name: "Echo", role: "Website chat", color: "#3FC1B0", label: "Echo, a teal speech-bubble robot with chat dots",
    art: <>{shadow(42)}<path d="M50 70 a20 20 0 0 1 20 -20 h60 a20 20 0 0 1 20 20 v62 a20 20 0 0 1 -20 20 h-38 l-22 20 v-20 a20 20 0 0 1 -20 -20 z" fill="#3FC1B0" />
      <rect x="64" y="72" width="72" height="34" rx="17" fill="#100806" />{eyes(89)}
      <circle cx="84" cy="128" r="5" fill="#F5F0E8" /><circle cx="100" cy="128" r="5" fill="#F5F0E8" opacity="0.75" /><circle cx="116" cy="128" r="5" fill="#F5F0E8" opacity="0.5" /></> },
  pulse: { name: "Pulse", role: "Sales analyst", color: "#47C78A", label: "Pulse, a dark hexagon robot with a chart line on its chest",
    art: <>{shadow(44)}<polygon points="100,38 154,68 154,142 100,172 46,142 46,68" fill="#2C1B15" stroke="#FF5A1F" strokeWidth="3" strokeLinejoin="round" /><rect x="66" y="72" width="68" height="32" rx="16" fill="#100806" />
      <rect x="80" y="82" width="12" height="12" rx="3" fill="#47C78A" /><rect x="108" y="82" width="12" height="12" rx="3" fill="#47C78A" />
      <polyline points="66,140 82,126 96,132 112,114 134,118" fill="none" stroke="#47C78A" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></> },
  custom: { name: "Agent", role: "Custom agent", color: "#B9A99C", label: "A plain robot face", art: customArt() },
};

/** Faces the owner can pick for an agent, in picker order. */
export const FACE_KEYS = ["rova", "orbit", "ping", "pitch", "halo", "bolt", "echo", "pulse", "custom"];

/** A stable colour for an owner-made agent's plain face, from its id (same id, same colour). */
export function tintFor(id = "") {
  let hash = 0;
  for (const char of String(id)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `hsl(${hash % 360} 70% 64%)`;
}

/** One character by key. Decorative unless `labelled` is set. `tint` colours the plain custom face. */
export default function CrewCharacter({ who, size = 44, labelled = false, tint }) {
  const character = CHARACTERS[who] || CHARACTERS.custom;
  const art = (who === "custom" || !CHARACTERS[who]) && tint ? customArt(tint) : character.art;
  return frame(size, labelled ? character.label : "", art);
}
export const Rova = (props) => <CrewCharacter who="rova" {...props} />;
export const Orbit = (props) => <CrewCharacter who="orbit" {...props} />;
export const Ping = (props) => <CrewCharacter who="ping" {...props} />;
export const Pulse = (props) => <CrewCharacter who="pulse" {...props} />;
