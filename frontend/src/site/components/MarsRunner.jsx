import { useEffect, useRef } from "react";

/**
 * Footer mini game: the SalesMars planet rolls along the Mars floor. Click, tap or press Space (when focused) to start; again to jump
 * over cacti and rocks. Nothing runs until it is on screen; the loop stops when it scrolls away or the tab is hidden.
 */
const MARS = "#ff5a1f", AMBER = "#ff9a30", SPACE = "#100806";
const BEST_KEY = "salesmars.runner.best";

export function MarsRunner({ className = "h-[180px] sm:h-[220px]" }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const api = useRef(null);

  useEffect(() => {
    const el = canvas.current, box = wrap.current;
    if (!el || !box || !el.getContext) return undefined;
    const ctx = el.getContext("2d");
    if (!ctx) return undefined;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let W = 0, H = 0, dpr = 1, ground = 0, R = 20;
    let stars = [], raf = 0, visible = false, last = 0;
    let best = Number(localStorage.getItem(BEST_KEY) || 0) || 0;
    const s = { mode: "idle", x: 0, y: 0, vy: 0, angle: 0, speed: 0, dist: 0, score: 0, obstacles: [], next: 0, hills: 0 };

    function size() {
      const r = box.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(320, r.width); H = r.height;
      el.width = W * dpr; el.height = H * dpr;
      el.style.width = `${W}px`; el.style.height = `${H}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ground = H - 44; R = W < 640 ? 16 : 22;
      s.x = Math.max(70, Math.min(W * 0.16, 260));
      if (s.mode !== "run") s.y = ground - R;
      // Before the first game, a cactus and a rock cluster stand on the floor as scenery.
      if (s.mode === "idle") s.obstacles = [{ x: W * 0.68, w: W < 640 ? 22 : 28, h: W < 640 ? 40 : 52, cactus: true }, { x: W * 0.8, w: W < 640 ? 44 : 64, h: W < 640 ? 18 : 26, cactus: false }];
      // Stars: fixed, seeded by position so a resize does not reshuffle them wildly.
      stars = Array.from({ length: Math.round(W / 38) }, (_, i) => ({ x: (i * 97.3) % W, y: 14 + ((i * 53.7) % (ground - 70)), r: i % 5 ? 1 : 1.6 }));
      draw();
    }
    function reset() {
      Object.assign(s, { mode: "run", y: ground - R, vy: 0, speed: W < 640 ? 260 : 340, dist: 0, score: 0, obstacles: [], next: 0.9 });
    }
    function press() {
      if (s.mode === "run") { if (s.y >= ground - R - 0.5) s.vy = -(W < 640 ? 560 : 640); }
      else { reset(); start(); }
    }
    api.current = press;

    function spawn() {
      const cactus = Math.random() < 0.55;
      const h = cactus ? (W < 640 ? 34 : 44) + Math.random() * 12 : (W < 640 ? 18 : 24);
      const w = cactus ? (W < 640 ? 22 : 28) : (W < 640 ? 44 : 58);
      s.obstacles.push({ x: W + 20, w, h, cactus });
      // The gap shrinks a little as the speed grows, never below what a jump can clear.
      s.next = Math.max(0.75, 1.5 - s.speed / 1400) + Math.random() * 0.9;
    }
    function step(dt) {
      if (s.mode === "run") {
        s.speed = Math.min(s.speed + dt * 9, 720);
        s.dist += s.speed * dt; s.score = Math.floor(s.dist / 40);
        s.vy += 1900 * dt; s.y = Math.min(s.y + s.vy * dt, ground - R);
        if (s.y >= ground - R) s.vy = 0;
        s.next -= dt; if (s.next <= 0) spawn();
        s.obstacles.forEach((o) => { o.x -= s.speed * dt; });
        s.obstacles = s.obstacles.filter((o) => o.x + o.w > -20);
        // Circle against box, with a little forgiveness.
        for (const o of s.obstacles) {
          const cx = Math.max(o.x + 3, Math.min(s.x, o.x + o.w - 3)), cy = Math.max(ground - o.h + 3, Math.min(s.y, ground));
          if ((s.x - cx) ** 2 + (s.y - cy) ** 2 < (R - 3) ** 2) {
            s.mode = "over";
            if (s.score > best) { best = s.score; try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* private mode */ } }
          }
        }
      }
      const roll = s.mode === "run" ? s.speed : 60;
      if (s.mode !== "over") { s.angle += (roll * dt) / R; s.hills += roll * dt * 0.25; }
    }

    function hills(offset, amp, base, color, period) {
      ctx.beginPath(); ctx.moveTo(0, ground);
      for (let x = 0; x <= W + 10; x += 10) {
        const t = (x + offset) / period;
        ctx.lineTo(x, ground - base - amp * (0.55 + 0.45 * Math.sin(t) * Math.sin(t * 0.37 + 1.3)));
      }
      ctx.lineTo(W, ground); ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    }
    function cactus(o) {
      const cx = o.x + o.w / 2, top = ground - o.h, arm = o.w * 0.42;
      ctx.beginPath();
      ctx.moveTo(cx - 4, ground); ctx.lineTo(cx - 4, top + 6); ctx.arc(cx, top + 6, 4, Math.PI, 0); ctx.lineTo(cx + 4, ground);
      ctx.moveTo(cx - 4, ground - o.h * 0.45); ctx.lineTo(cx - arm + 3, ground - o.h * 0.45); ctx.arc(cx - arm + 3, ground - o.h * 0.45 - 3, 3, Math.PI / 2, Math.PI); ctx.lineTo(cx - arm, ground - o.h * 0.72);
      ctx.moveTo(cx + 4, ground - o.h * 0.58); ctx.lineTo(cx + arm - 3, ground - o.h * 0.58); ctx.arc(cx + arm - 3, ground - o.h * 0.58 - 3, 3, Math.PI / 2, 0, true); ctx.lineTo(cx + arm, ground - o.h * 0.85);
      ctx.stroke();
    }
    function rocks(o) {
      const r1 = o.h * 0.75, r2 = o.h, r3 = o.h * 0.6;
      ctx.beginPath();
      ctx.arc(o.x + r1, ground, r1, Math.PI, 0);
      ctx.moveTo(o.x + o.w * 0.3 + r2 * 2, ground); ctx.arc(o.x + o.w * 0.3 + r2, ground, r2, 0, Math.PI, true);
      ctx.moveTo(o.x + o.w, ground); ctx.arc(o.x + o.w - r3, ground, r3, 0, Math.PI, true);
      ctx.stroke();
    }
    function planet() {
      const { x, y } = s;
      if (s.mode === "run" && s.y >= ground - R - 1) {
        ctx.strokeStyle = MARS; ctx.lineCap = "round";
        [[-0.35, 1.25], [0.05, 1.7], [0.45, 1.25]].forEach(([dy, len], i) => {
          ctx.globalAlpha = 0.85 - i * 0.15; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.moveTo(x - R - 8, y + dy * R); ctx.lineTo(x - R - 8 - len * R, y + dy * R); ctx.stroke();
        });
        ctx.globalAlpha = 1;
      }
      ctx.save();
      ctx.shadowColor = "rgba(255,90,31,.55)"; ctx.shadowBlur = 18;
      ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fillStyle = MARS; ctx.fill();
      ctx.restore();
      // The logo's dark band, turning with the roll.
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.clip();
      ctx.translate(x, y); ctx.rotate(s.angle);
      ctx.beginPath(); ctx.moveTo(-R * 1.1, R * 0.28); ctx.quadraticCurveTo(0, R * 0.62, R * 1.1, -R * 0.05);
      ctx.strokeStyle = SPACE; ctx.lineWidth = R * 0.2; ctx.stroke();
      ctx.restore();
    }
    function draw() {
      if (!W) return;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = AMBER;
      stars.forEach((st) => { ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill(); });
      ctx.globalAlpha = 1;
      hills(s.hills * 0.6, 38, 6, "rgba(122,36,10,.38)", 150);
      hills(s.hills, 22, 0, "rgba(96,28,9,.6)", 95);
      // Ground: a glowing orange line.
      ctx.save(); ctx.shadowColor = "rgba(255,90,31,.8)"; ctx.shadowBlur = 10;
      ctx.fillStyle = MARS; ctx.fillRect(0, ground - 1, W, 2.5); ctx.restore();
      ctx.strokeStyle = MARS; ctx.lineWidth = 2.5; ctx.lineJoin = "round"; ctx.lineCap = "round";
      s.obstacles.forEach((o) => (o.cactus ? cactus(o) : rocks(o)));
      planet();
      ctx.font = '500 13px "Geist Mono", ui-monospace, monospace'; ctx.textBaseline = "top";
      ctx.fillStyle = "#b9a99c"; ctx.textAlign = "right";
      if (s.mode !== "idle") ctx.fillText(`${String(s.score).padStart(5, "0")}${best ? `   Best ${String(best).padStart(5, "0")}` : ""}`, W - 20, 16);
      ctx.textAlign = "center"; ctx.fillStyle = "#f5f0e8"; ctx.font = '500 14px Geist, Inter, system-ui, sans-serif';
      if (s.mode === "idle") ctx.fillText("Click to play", W / 2, ground - 92);
      if (s.mode === "over") { ctx.fillText(`Game over · ${s.score}`, W / 2, ground - 104); ctx.fillStyle = "#b9a99c"; ctx.fillText("Click to play again", W / 2, ground - 82); }
    }
    function frame(t) {
      raf = 0;
      const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
      step(dt); draw();
      const idleStill = reduced && s.mode === "idle";
      if (visible && !document.hidden && s.mode !== "over" && !idleStill) raf = requestAnimationFrame(frame);
    }
    function start() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }

    size();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(size) : null;
    ro?.observe(box);
    const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); }) : null;
    io?.observe(box);
    const onVis = () => { if (!document.hidden && visible) start(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); io?.disconnect(); document.removeEventListener("visibilitychange", onVis); api.current = null; };
  }, []);

  const press = (e) => { e.preventDefault(); api.current?.(); };
  return (<div ref={wrap} role="button" tabIndex={0} aria-label="Mars runner mini game. Press to start, press again to jump over cacti and rocks."
      onPointerDown={press}
      onKeyDown={(e) => { if (e.key === " " || e.key === "Enter" || e.key === "ArrowUp") press(e); }}
      className={`relative w-full ${className} cursor-pointer select-none outline-none [touch-action:manipulation] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-mars`}>
      <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 block" />
    </div>);
}
