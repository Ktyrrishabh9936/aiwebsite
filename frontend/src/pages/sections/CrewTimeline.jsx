import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Bell, CalendarDays, CheckSquare, HelpCircle, Mail, MessageCircle, Phone } from "lucide-react";
import { Bone } from "../../components/Skeleton";
import CrewCharacter, { tintFor } from "../../components/CrewCharacters";
import { changeStep, clock, failToast } from "../../components/StepChange";

const RANGES = [[1, "Today"], [3, "3 days"], [7, "7 days"]];
const PX_PER_HOUR = { 1: 72, 3: 26, 7: 12 };
const PILL = { 1: 136, 3: 112, 7: 96 };
const LANE = 34;
const KINDS = [["all", "Everything"], ["call", "Calls"], ["message", "Emails and WhatsApp"], ["meeting", "Meetings"], ["needs", "Needs you"]];
const KIND_ICON = { call: Phone, email: Mail, whatsapp: MessageCircle, notify: Bell, task: CheckSquare, meeting: CalendarDays, lead_request: HelpCircle };
const STATE_TEXT = { running: "Now", needs_you: "Needs you", upcoming: "Planned", done: "Done", failed: "Didn’t work", skipped: "Skipped" };
const HOUR = 3600000;

const startOfToday = () => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(); };
const matches = (row, kind) => kind === "all" || (kind === "call" && row.kind === "call") || (kind === "message" && (row.kind === "email" || row.kind === "whatsapp"))
  || (kind === "meeting" && row.kind === "meeting") || (kind === "needs" && row.state === "needs_you");

/** Rows: every enabled agent (so a bar can be dropped on any of them), then "You" for meetings and asks, then steps no agent owns. */
function rowsOf(flow, items) {
  const agents = (flow?.agents || []).filter((agent) => agent.enabled || items.some((row) => row.agent?.id === agent.id));
  const rows = agents.map((agent) => ({ key: agent.id, label: agent.name, agent }));
  if (items.some((row) => !row.agent?.id && (row.source === "meeting" || !row.agent?.name))) rows.push({ key: "you", label: "You" });
  if (items.some((row) => !row.agent?.id && row.agent?.name)) rows.push({ key: "other", label: "Other" });
  return rows;
}
const rowKeyOf = (row) => (row.agent?.id ? row.agent.id : row.source === "meeting" || !row.agent?.name ? "you" : "other");

function ticksFor(range, start) {
  const ticks = [];
  const step = range === 1 ? 1 : range === 3 ? 6 : 12;
  for (let hour = 0; hour <= range * 24; hour += step) {
    const at = new Date(start + hour * HOUR);
    const major = at.getHours() === 0;
    const text = range === 1 ? at.toLocaleTimeString([], { hour: "numeric" }).toLowerCase()
      : major ? at.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) : at.toLocaleTimeString([], { hour: "numeric" }).toLowerCase();
    ticks.push({ hour, text, major });
  }
  return ticks;
}

/** Gantt-style chart of the crew's work: done today, running now and planned for the next days, from the live feed. */
export default function CrewTimeline({ ws, base, flow, feed, onChangeRow, onSaved }) {
  const [range, setRange] = useState(1);
  const [kind, setKind] = useState("all");
  const [drag, setDrag] = useState(null);      // { id, dx, dy }
  const [pending, setPending] = useState({});  // id -> { at, row } while a move saves
  const scroller = useRef(null);
  const navigate = useNavigate();
  const start = startOfToday();
  const end = start + range * 24 * HOUR;
  const px = PX_PER_HOUR[range];
  const width = range * 24 * px;
  const now = Date.now();
  const nowX = ((now - start) / HOUR) * px;

  const items = useMemo(() => (feed?.items || []).map((row) => (pending[row.id] ? { ...row, at: pending[row.id].at, agent: pending[row.id].agent || row.agent } : row))
    .filter((row) => row.at && matches(row, kind)).filter((row) => { const at = new Date(row.at).getTime(); return at >= start && at < end; }), [feed, pending, kind, start, end]);
  const rows = useMemo(() => rowsOf(flow, items), [flow, items]);
  const laid = useMemo(() => {
    const out = {};
    rows.forEach((row) => {
      const mine = items.filter((item) => rowKeyOf(item) === row.key).sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const ends = [];
      out[row.key] = mine.map((item) => {
        const x = ((new Date(item.at).getTime() - start) / HOUR) * px;
        let lane = ends.findIndex((value) => value <= x);
        if (lane < 0) { lane = ends.length; ends.push(0); }
        ends[lane] = x + PILL[range] + 6;
        return { item, x, lane };
      });
      out[row.key].lanes = Math.max(1, ends.length);
    });
    return out;
  }, [rows, items, start, px, range]);

  // Open on "now", a little in from the left edge.
  useEffect(() => { if (scroller.current && nowX > 0) scroller.current.scrollLeft = Math.max(0, nowX - 160); }, [range, feed === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const ticks = ticksFor(range, start);
  const begin = (event, row) => {
    if (event.button !== 0) return;
    const origin = { x: event.clientX, y: event.clientY };
    let moved = false;
    const onMove = (move) => {
      const dx = move.clientX - origin.x;
      const dy = move.clientY - origin.y;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      moved = true;
      setDrag({ id: row.id, dx, dy });
    };
    const onUp = async (up) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDrag(null);
      if (!moved) { onChangeRow(row); return; }
      const shift = ((up.clientX - origin.x) / px) * HOUR;
      const at = new Date(Math.round((new Date(row.at).getTime() + shift) / 300000) * 300000);
      const target = document.elementFromPoint?.(up.clientX, up.clientY)?.closest?.("[data-row]")?.getAttribute("data-row");
      const handOver = target && target !== rowKeyOf(row) && !["you", "other"].includes(target);
      if (handOver && row.source !== "action") toast.message("Only steps from the AI plan can go to another agent. The time is moved.");
      if (at.getTime() < Date.now() - 60000) { toast.error("Pick a time later than now"); return; }
      const agent = handOver && row.source === "action" ? (flow?.agents || []).find((value) => value.id === target) : null;
      setPending((current) => ({ ...current, [row.id]: { at: at.toISOString(), agent: agent ? { id: agent.id, name: agent.name } : null } }));
      try {
        await changeStep(ws.id, row, { at: at.toISOString(), agentId: agent?.id });
        toast.success(`${row.title} · ${row.lead_name} moved to ${clock(at)}${agent ? ` for ${agent.name}` : ""}`);
        await onSaved?.();
      } catch (e) { failToast(e); }
      finally { setPending((current) => { const next = { ...current }; delete next[row.id]; return next; }); }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const planned = items.filter((row) => row.state === "upcoming" || row.state === "needs_you").length;
  return <div className="tl" data-testid="crew-timeline">
    <div className="tl-bar">
      <div className="cf-views" role="tablist" aria-label="Time range">{RANGES.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={range === value} aria-current={range === value ? "page" : undefined} onClick={() => setRange(value)}>{label}</button>)}</div>
      <label className="ct-filter">Show<select className="cw-input" data-size="sm" value={kind} onChange={(event) => setKind(event.target.value)}>{KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <span className="cf-grow" />
      <span className="tl-sum">{feed ? `${items.length} on the chart · ${planned} planned` : ""}</span>
      <div className="tl-legend" aria-hidden="true">{["done", "running", "upcoming", "needs_you", "failed"].map((state) => <span key={state} data-state={state}>{STATE_TEXT[state]}</span>)}</div>
    </div>
    {!feed || !flow ? <div className="tl-skel" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <span key={i}><Bone w={120} h={14} /><Bone w="70%" h={26} r={8} /></span>)}</div> :
      <div className="tl-grid">
        <div className="tl-names">
          <div className="tl-corner" />
          {rows.map((row) => <div key={row.key} className="tl-name" style={{ height: laid[row.key].lanes * LANE + 18 }}>
            {row.agent ? <span className="cf-face" style={{ width: 28, height: 28 }} aria-hidden="true"><CrewCharacter who={row.agent.character || "custom"} size={28} tint={row.agent.character === "custom" || !row.agent.character ? tintFor(row.agent.id) : undefined} /></span>
              : <span className="tl-you" aria-hidden="true">{row.label[0]}</span>}
            <span><b>{row.label}</b><small>{laid[row.key].length ? `${laid[row.key].length} on the chart` : "Nothing planned"}</small></span></div>)}
        </div>
        <div className="tl-scroll" ref={scroller}>
          <div className="tl-canvas" style={{ width }}>
            <div className="tl-ticks">{ticks.map((tick) => <span key={tick.hour} data-major={tick.major || undefined} style={{ left: tick.hour * px }}>{tick.text}</span>)}</div>
            {ticks.map((tick) => <i key={`g${tick.hour}`} className="tl-gridline" data-major={tick.major || undefined} style={{ left: tick.hour * px }} />)}
            {nowX >= 0 && nowX <= width && <i className="tl-now" style={{ left: nowX }}><span>Now</span></i>}
            {rows.map((row) => <div key={row.key} className="tl-row" data-row={row.key} style={{ height: laid[row.key].lanes * LANE + 18 }}>
              {laid[row.key].map(({ item, x, lane }) => {
                const Icon = KIND_ICON[item.kind] || CheckSquare;
                const dragging = drag?.id === item.id;
                const label = `${item.title} · ${item.lead_name} · ${clock(item.at)}${item.agent?.name ? ` · ${item.agent.name}` : ""}${item.detail ? ` · ${item.detail}` : ""}`;
                return <button key={item.id} type="button" className="tl-pill" data-state={item.state} data-edit={item.editable || undefined} data-saving={pending[item.id] ? true : undefined}
                  data-dragging={dragging || undefined} title={label} aria-label={`${STATE_TEXT[item.state]}: ${label}${item.editable ? ". Press to change" : ". Opens the lead"}`}
                  style={{ left: x, top: 9 + lane * LANE, width: PILL[range], transform: dragging ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined }}
                  onPointerDown={item.editable ? (event) => begin(event, item) : undefined}
                  onClick={item.editable ? (event) => { if (event.detail === 0) onChangeRow(item); } : () => item.lead_id && navigate(`${base}/leads/${item.lead_id}`)}>
                  <Icon size={13} aria-hidden="true" /><span>{item.lead_name}</span>
                </button>;
              })}
            </div>)}
          </div>
        </div>
      </div>}
    {feed && items.length === 0 && <p className="cf-note tl-empty">Nothing on the chart for this range yet. When a lead comes, every call, email and meeting appears here with its time. <Link to={`${base}/leads`}>See your leads</Link></p>}
  </div>;
}
