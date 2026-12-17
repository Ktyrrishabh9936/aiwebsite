import "./Skeleton.css";

// Placeholders that hold the exact space the loaded content will take, so nothing jumps when data arrives.
// All of them are hidden from screen readers; the wrapper announces "Loading" once.

/** One grey bar. width/height accept any CSS length. */
export function Bone({ w = "100%", h = 12, r, className = "", style }) {
  return <span className={`sk-bone ${className}`} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden="true" />;
}

/** A few text lines; the last one shorter. */
export function Lines({ count = 3, h = 12, gap = 10, last = "60%" }) {
  return <span className="sk-lines" style={{ gap }} aria-hidden="true">
    {Array.from({ length: count }, (_, i) => <Bone key={i} h={h} w={i === count - 1 && count > 1 ? last : "100%"} />)}
  </span>;
}

/** A row of number tiles (label, big number, hint), the same height as the real tiles. */
export function Tiles({ count = 3, height = 108, className = "" }) {
  return <div className={`sk-tiles ${className}`} style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }} aria-hidden="true">
    {Array.from({ length: count }, (_, i) => <div key={i} className="sk-card sk-tile" style={{ height }}>
      <Bone w="45%" h={10} /><Bone w="55%" h={26} r={6} /><Bone w="70%" h={10} />
    </div>)}
  </div>;
}

/** A list of rows (avatar dot + two lines + a pill), each `rowHeight` tall. */
export function Rows({ count = 6, rowHeight = 56, avatar = true, pill = true }) {
  return <div className="sk-rows" aria-hidden="true">
    {Array.from({ length: count }, (_, i) => <div key={i} className="sk-row" style={{ height: rowHeight }}>
      {avatar && <Bone w={32} h={32} r={999} />}
      <span className="sk-row-text"><Bone w={`${55 - (i % 3) * 8}%`} h={12} /><Bone w={`${35 + (i % 2) * 10}%`} h={10} /></span>
      {pill && <Bone w={64} h={20} r={999} />}
    </div>)}
  </div>;
}

/** A table: header bar + rows with `cols` cells. */
export function Table({ rows = 8, cols = 5, rowHeight = 48 }) {
  return <div className="sk-table" aria-hidden="true">
    <div className="sk-trow sk-thead" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{Array.from({ length: cols }, (_, i) => <Bone key={i} w="50%" h={10} />)}</div>
    {Array.from({ length: rows }, (_, r) => <div key={r} className="sk-trow" style={{ height: rowHeight, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {Array.from({ length: cols }, (_, c) => <Bone key={c} w={`${c === 0 ? 70 : 40 + ((r + c) % 3) * 15}%`} h={11} />)}
    </div>)}
  </div>;
}

/** A card with a title and some lines, at a fixed minimum height. */
export function Card({ height = 180, lines = 3, title = true, className = "" }) {
  return <div className={`sk-card ${className}`} style={{ minHeight: height }} aria-hidden="true">
    {title && <Bone w="35%" h={14} />}
    <Lines count={lines} />
  </div>;
}

/** A chart area with a fixed height. */
export function Chart({ height = 220 }) {
  return <div className="sk-card sk-chart" style={{ height }} aria-hidden="true"><Bone w="30%" h={12} /><span className="sk-chart-bars">
    {[40, 65, 50, 80, 55, 70, 45, 90, 60, 75, 50, 85].map((v, i) => <Bone key={i} h={`${v}%`} w="100%" r={4} />)}
  </span></div>;
}

/** Wrapper: announces loading once and stacks its children with the page's normal gap. */
export default function Skeleton({ label = "Loading", gap = 16, children, className = "" }) {
  return <div className={`sk ${className}`} role="status" aria-label={label} aria-busy="true" style={{ gap }}>{children}</div>;
}

/** What a page shows while its file downloads: a title bar, tiles and a list. Same shape as most pages. */
export function PageSkeleton() {
  return <Skeleton label="Loading page" className="sk-page">
    <Bone w={220} h={22} r={6} />
    <Tiles count={3} />
    <div className="sk-card"><Rows count={6} /></div>
  </Skeleton>;
}
