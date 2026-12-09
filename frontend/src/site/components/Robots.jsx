export function Logo({ size = 26 }) {
    return (<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="#FF5A1F"/>
      <path d="M3 15c4 2 14 2 18-3" fill="none" stroke="#100806" strokeWidth="2"/>
    </svg>);
}
export function Orbit({ size = 140 }) {
    return (<svg width={size} height={size} viewBox="0 0 200 200" role="img" aria-label="Orbit, the AI Manager character" className="flex-none">
      <circle cx="164" cy="52" r="8" fill="#F5F0E8"/>
      <rect x="60" y="48" width="80" height="124" rx="40" fill="#FF9A30"/>
      <rect x="70" y="76" width="60" height="34" rx="17" fill="#100806"/>
      <path d="M82 96 q6 -6 12 0" fill="none" stroke="#F5F0E8" strokeWidth="3" strokeLinecap="round"/>
      <path d="M106 96 q6 -6 12 0" fill="none" stroke="#F5F0E8" strokeWidth="3" strokeLinecap="round"/>
      <ellipse cx="100" cy="134" rx="70" ry="14" fill="none" stroke="#F5F0E8" strokeWidth="4" transform="rotate(-12 100 134)"/>
    </svg>);
}
export function Rova() {
    return (<svg width="80" height="80" viewBox="0 0 200 200" aria-hidden="true">
      <circle cx="100" cy="110" r="60" fill="#FF5A1F"/>
      <rect x="62" y="88" width="76" height="40" rx="20" fill="#100806"/>
      <circle cx="86" cy="106" r="6" fill="#F5F0E8"/><circle cx="114" cy="106" r="6" fill="#F5F0E8"/>
      <rect x="32" y="94" width="14" height="30" rx="7" fill="#F5F0E8"/>
      <line x1="100" y1="50" x2="100" y2="32" stroke="#FF9A30" strokeWidth="4"/>
      <circle cx="100" cy="28" r="6" fill="#FF9A30"/>
    </svg>);
}
export function Ping() {
    return (<svg width="80" height="80" viewBox="0 0 200 200" aria-hidden="true">
      <rect x="50" y="62" width="100" height="100" rx="28" fill="#F5F0E8"/>
      <rect x="64" y="86" width="72" height="36" rx="18" fill="#100806"/>
      <circle cx="86" cy="104" r="6" fill="#FF5A1F"/><circle cx="114" cy="104" r="6" fill="#FF5A1F"/>
      <path d="M162 94 q12 18 0 36" fill="none" stroke="#FF5A1F" strokeWidth="4" strokeLinecap="round"/>
      <path d="M38 94 q-12 18 0 36" fill="none" stroke="#FF5A1F" strokeWidth="4" strokeLinecap="round"/>
    </svg>);
}
export function Pulse() {
    return (<svg width="80" height="80" viewBox="0 0 200 200" aria-hidden="true">
      <polygon points="100,38 154,68 154,142 100,172 46,142 46,68" fill="#2C1B15" stroke="#FF5A1F" strokeWidth="3"/>
      <rect x="66" y="72" width="68" height="32" rx="16" fill="#100806"/>
      <rect x="80" y="82" width="12" height="12" rx="3" fill="#47C78A"/><rect x="108" y="82" width="12" height="12" rx="3" fill="#47C78A"/>
      <polyline points="66,140 82,126 96,132 112,114 134,118" fill="none" stroke="#47C78A" strokeWidth="4" strokeLinecap="round"/>
    </svg>);
}
