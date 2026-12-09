import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, useNavigate } from "react-router-dom";
import { demoStatus, sendDemoActivity } from "../../lib/backend";
import { buildSteps, DEMO_KEY } from "../../lib/demoScript";
import { maskPhone } from "../../lib/phone";
import { track } from "../../lib/track";
import { activity, markSeen } from "../../lib/activity";
import { Logo } from "../Robots";
import { SCENES } from "./Scenes";
import { DecisionDialog } from "./DecisionDialog";
const TICK = 100;
const POLL_MS = 3000;
const NO_ANSWER_MS = 60000;
const ANALYSIS_MS = 45000; // Retell posts the call analysis a few seconds after hang-up; stop waiting after this
const STAGES = ["NEW", "QUALIFIED", "MEETING", "PROPOSAL", "WON"];
const GHOSTS = [["Meera J.", "AI calling"], ["Arjun P.", "Qualified · 2h ago"], null, ["Sana K.", "Proposal sent"], ["Leo D.", "Won last week"]];
const NAV = ["AI Manager", "Leads", "Follow-ups", "AI crew", "Reports"];
// Demo details live in sessionStorage (never in the URL).
const subscribe = () => () => { };
const readDemo = () => sessionStorage.getItem(DEMO_KEY);
const readReduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const now = () => Date.now();
const answered = (c) => c === "in_call" || c === "ended";
export function DemoApp() {
    const navigate = useNavigate();
    const raw = useSyncExternalStore(subscribe, readDemo, () => undefined);
    const reduced = useSyncExternalStore(subscribe, readReduced, () => false);
    const data = useMemo(() => { try {
        return raw ? JSON.parse(raw) : null;
    }
    catch {
        return null;
    } }, [raw]);
    useEffect(() => { if (raw === null)
        navigate("/#live-demo", { replace: true }); }, [raw, navigate]);
    if (!data)
        return <div className="flex h-dvh items-center justify-center text-site-sub">Loading your demo…</div>;
    return <Run d={data} reduced={reduced}/>;
}
function Run({ d, reduced }) {
    const steps = useMemo(() => buildSteps(d), [d]);
    const [s, setS] = useState({ step: 0, el: 0 });
    const [paused, setPaused] = useState(false);
    const [speed, setSpeed] = useState(1);
    const [live, setLive] = useState(null);
    const [goOn, setGoOn] = useState(false); // visitor chose to see the rest after a call with no meeting booked
    const [endedAt, setEndedAt] = useState(0);
    const call = live?.status ?? null;
    const [fallback, setFallback] = useState(false);
    const [real, setReal] = useState(!d.simulated);
    const [notes, setNotes] = useState({}); // scene -> the visitor's latest note
    const [events, setEvents] = useState([]); // decisions and revisions, shown in the activity feed
    const [revising, setRevising] = useState(false);
    const [closed, setClosed] = useState(false); // visitor dismissed the popup with Esc
    const started = useRef(0);
    const doneTracked = useRef(false);
    const cur = steps[s.step];
    // Activity for the lead sheet: each demo step seen, and a final report when the visitor leaves.
    useEffect(() => { markSeen(`Demo: ${cur.title}`); }, [cur.title]);
    const report = useRef(() => { });
    useEffect(() => {
        report.current = () => {
            if (!d.leadId)
                return;
            sendDemoActivity(({
                leadId: d.leadId, activity: activity(), demoStep: `${s.step + 1}/${steps.length} ${cur.title}`,
                callStatus: live?.status ?? (real ? "" : "sample"), qualification: live?.qualification ?? null,
            }));
        };
    });
    useEffect(() => {
        const onHide = () => report.current();
        window.addEventListener("pagehide", onHide);
        return () => { window.removeEventListener("pagehide", onHide); onHide(); };
    }, []);
    useEffect(() => { if (cur.kind === "done")
        report.current(); }, [cur.kind]);
    const analysed = !!live?.qualification || (endedAt > 0 && now() - endedAt > ANALYSIS_MS);
    const hold = real && !fallback && ((s.step === 1 && !answered(call)) || (s.step === 2 && !(analysed && (live?.qualification?.meetingBooked || goOn))));
    const holdRef = useRef(hold);
    useEffect(() => { holdRef.current = hold; }, [hold]);
    useEffect(() => { started.current = now(); }, []);
    // One clock drives every scene. AI steps advance when their time is up; human steps wait for a click.
    useEffect(() => {
        if (paused)
            return;
        const t = setInterval(() => {
            setS((prev) => {
                const st = steps[prev.step];
                const el = prev.el + TICK * speed;
                if (el >= st.ms && st.kind === "ai" && !holdRef.current)
                    return { step: prev.step + 1, el: 0 };
                return { step: prev.step, el: Math.min(el, st.kind === "ai" ? el : st.ms + 60000) };
            });
        }, TICK);
        return () => clearInterval(t);
    }, [paused, speed, steps]);
    // Real call: poll status during the ring and call scenes; fall back to the sample call after 60 s unanswered.
    useEffect(() => {
        if (!hold || paused)
            return;
        const poll = async () => {
            if (now() - started.current > NO_ANSWER_MS && !answered(call)) {
                setFallback(true);
                return;
            }
            try {
                const j = (await demoStatus(d.id)).data || {};
                if (j.status)
                    setLive(j);
                if (j.status === "ended")
                    setEndedAt((t) => t || now());
                if (j.status === "failed")
                    setFallback(true);
            }
            catch { /* the 60 s fallback still applies */ }
        };
        poll();
        const t = setInterval(poll, POLL_MS);
        return () => clearInterval(t);
    }, [hold, paused, d.id, call]);
    useEffect(() => {
        if (cur.kind === "done" && !doneTracked.current) {
            doneTracked.current = true;
            track("demo_completed");
        }
    }, [cur.kind]);
    const next = () => { setClosed(false); setS((p) => ({ step: Math.min(p.step + 1, steps.length - 1), el: 0 })); };
    const replay = () => {
        setS({ step: 0, el: 0 });
        setPaused(false);
        setReal(false);
        setLive(null);
        setGoOn(false);
        setNotes({});
        setEvents([]);
        setRevising(false);
        setClosed(false);
        doneTracked.current = false;
    };
    const log = (e) => setEvents((list) => [...list, { ...e, at: s.step }]);
    function decide(approve, note) {
        if (note)
            setNotes((n) => ({ ...n, [cur.scene]: note }));
        if (approve) {
            log({ agent: "You", color: "#47C78A", title: "Approved", detail: note ? `Your note: ${note}` : cur.action ?? "Approved" });
            if (note)
                log({ agent: "AI Manager", color: "#FF9A30", title: "Applied your changes", detail: note });
            next();
            return;
        }
        log({ agent: "You", color: "#F4B44D", title: "Asked for changes", detail: note || "No details given." });
        setRevising(true);
        setTimeout(() => {
            setRevising(false);
            log({ agent: "AI Manager", color: "#FF9A30", title: "Revised it for you", detail: note ? `Updated with your feedback: ${note}` : "Prepared a new version. Have another look." });
        }, 2500 / speed);
    }
    const showDecision = cur.kind === "human" && !!cur.ask && s.el >= cur.ms && !revising && !closed;
    const Scene = SCENES[cur.scene];
    const pct = Math.round(((s.step + 1) / steps.length) * 100);
    return (<div className="flex min-h-dvh flex-col bg-site-space">
      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-site-line bg-site-bg2/95 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-6">
          <Link to="/" className="flex items-center gap-2" aria-label="SalesMars home"><Logo size={22}/><span className="hidden font-bold sm:inline">SalesMars</span></Link>
          <span className="hidden rounded-full border border-site-amber/45 px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.1em] text-site-amber sm:inline-flex sm:items-center sm:gap-1.5"><span className="pulse h-1.5 w-1.5 rounded-full bg-site-mars"/>LIVE DEMO</span>
          <div className="order-last min-w-0 basis-full md:order-none md:basis-auto md:flex-1">
            <p className="text-[11px] font-semibold tracking-[0.08em] text-site-amber">AI MANAGER · STEP {s.step + 1} OF {steps.length}</p>
            <p aria-live="polite" className="truncate text-[15px] font-semibold">{cur.title}</p>
          </div>
          <SimClock min={cur.simMin}/>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <div role="group" aria-label="Speed" className="flex overflow-hidden rounded-[10px] border border-site-muted">
              {[1, 2].map((x) => (<button key={x} type="button" aria-pressed={speed === x} onClick={() => setSpeed(x)} className={`h-9 px-3 text-[13px] font-medium ${speed === x ? "bg-site-hover text-site-ivory" : "text-site-sub hover:text-site-ivory"}`}>{x}×</button>))}
            </div>
            <button type="button" onClick={() => setPaused(!paused)} className="btn-sec h-9 px-3 text-[13px]">{paused ? "Resume" : "Pause"}</button>
            <button type="button" onClick={replay} className="btn-sec h-9 px-3 text-[13px]">Replay</button>
            <Link to="/" className="btn-sec h-9 px-3 text-[13px]">Exit demo</Link>
          </div>
        </div>
        <div role="progressbar" aria-label="Demo progress" aria-valuenow={s.step + 1} aria-valuemin={1} aria-valuemax={steps.length} className="h-1 bg-site-hover">
          <div className="h-1 bg-site-mars transition-[width] duration-500" style={{ width: `${pct}%` }}/>
        </div>
      </header>

      <div className="grid flex-1 lg:grid-cols-[200px_1fr] xl:grid-cols-[200px_1fr_340px]">
        {/* Sidebar */}
        <nav aria-label="App" className="hidden flex-col gap-1 border-r border-site-line bg-site-bg2 p-3 text-sm lg:flex">
          {NAV.map((n) => (<span key={n} aria-current={cur.nav === n ? "page" : undefined} className={`flex items-center justify-between rounded-[10px] px-3 py-2.5 transition-colors ${cur.nav === n ? "bg-site-hover text-site-ivory" : "text-site-sub"}`}>
              {n}{cur.nav === n && <span className="pulse h-1.5 w-1.5 rounded-full bg-site-amber"/>}
            </span>))}
          <div className="mt-auto rounded-[12px] border border-site-line p-3 text-xs leading-[18px] text-site-sub">
            You are the lead. Watch the AI work, and step in when it asks.
          </div>
        </nav>

        {/* Scene */}
        <main className="min-w-0 p-4 lg:p-6">
          {(hold || fallback) && (s.step === 1 || s.step === 2) && (<p role="status" className="mb-4 rounded-[12px] border border-site-line bg-site-surface px-4 py-2.5 text-sm">
              {fallback ? "We couldn’t reach you. The demo continues with a sample call." : <>Live call status: <b>{call ?? "placing call"}</b></>}
            </p>)}
          {s.step > 2 && cur.kind !== "done" && (<p role="note" className="mb-4 rounded-[12px] border border-site-info/50 bg-site-info/[0.08] px-4 py-2.5 text-sm">
              <b>Sample from here.</b> {real && !fallback ? "Your real call ended at qualification. " : ""}The next steps are a sample, only to show how SalesMars handles a lead after it qualifies.{real && !fallback ? " Your call details are shown at the end." : ""}
            </p>)}
          <div key={s.step}>
            <Scene el={s.el} reduced={reduced} d={d} step={cur} steps={steps} onNext={() => setClosed(false)} call={real && !fallback ? call : null} live={real && !fallback ? live : null} analysed={analysed} goOn={() => setGoOn(true)} notes={notes} revising={revising}/>
          </div>
        </main>

        {/* Pipeline + activity */}
        <aside className="flex min-w-0 flex-col gap-4 border-site-line p-4 lg:col-span-2 lg:p-6 xl:col-span-1 xl:border-l xl:bg-site-bg2">
          <section aria-label="Pipeline">
            <h2 className="mb-3 text-[13px] font-semibold tracking-[0.06em] text-site-sub">PIPELINE</h2>
            <ol className="grid grid-cols-1 gap-2 sm:grid-cols-5 xl:grid-cols-1">
              {STAGES.map((name, i) => <Stage key={name} name={name} i={i} cur={cur} phone={d.phone}/>)}
            </ol>
          </section>
          <section aria-label="Live activity" className="min-h-0">
            <h2 className="mb-3 text-[13px] font-semibold tracking-[0.06em] text-site-sub">LIVE ACTIVITY</h2>
            <ol className="flex max-h-[420px] flex-col gap-2 overflow-y-auto pr-1">
              {steps.slice(0, s.step + 1).flatMap((st, i) => [
            { key: st.title, st },
            ...events.filter((e) => e.at === i).map((e, j) => ({ key: `${i}-${j}`, st: { ...st, kind: "ai", agent: e.agent, color: e.color, title: e.title, detail: e.detail } })),
        ]).reverse().map((x, idx) => <Activity key={x.key} st={x.st} live={idx === 0}/>)}
            </ol>
          </section>
        </aside>
      </div>
      {showDecision && <DecisionDialog key={`${s.step}-${events.length}`} step={cur} onDecide={decide} onClose={() => setClosed(true)}/>}
    </div>);
}
function Stage({ name, i, cur, phone }) {
    const here = i === cur.stage, passed = i < cur.stage, g = GHOSTS[i];
    return (<li aria-current={here ? "step" : undefined} className={`rounded-[12px] border p-2.5 ${here ? "border-site-mars/60 bg-site-elevated" : "border-site-hover bg-site-surface"}`}>
      <p className={`flex justify-between text-[11px] font-semibold tracking-[0.06em] ${here ? "text-site-amber" : passed ? "text-site-ok" : "text-site-sub"}`}>
        {name}{passed && <span aria-label="completed">✓</span>}
      </p>
      {here && (<div key={name} className="rise mt-2 flex items-center justify-between gap-2 rounded-[10px] border border-site-mars px-2.5 py-2">
          <span className="min-w-0"><span className="block text-sm font-bold">You</span><span className="block truncate text-[11px] text-site-sub">{maskPhone(phone)}</span></span>
          <span className="pulse h-2 w-2 flex-none rounded-full" style={{ background: cur.color }}/>
        </div>)}
      {!here && g && <p className="mt-1.5 truncate text-[12px] text-site-sub">{g[0]} <span className="opacity-80">· {g[1]}</span></p>}
    </li>);
}
function Activity({ st, live }) {
    const human = st.kind === "human";
    return (<li className={`rise rounded-[12px] border px-3 py-2.5 ${human ? "border-site-warn bg-site-warn/[0.08]" : "border-site-hover bg-site-surface"}`}>
      <p className="mb-0.5 flex items-center gap-2 text-[11px] font-bold tracking-[0.06em]" style={{ color: st.color }}>
        <span className={`h-2 w-2 rounded-full ${live ? "pulse" : ""}`} style={{ background: st.color }}/>{st.agent.toUpperCase()}
      </p>
      <p className="text-[13px] font-semibold leading-[18px]">{st.title}</p>
      <p className="text-[12px] leading-[17px] text-site-sub">{st.detail}</p>
    </li>);
}
function SimClock({ min }) {
    const [base] = useState(() => now());
    const t = new Date(base + min * 60000);
    const label = t.toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" });
    return (<p className="hidden items-center gap-2 rounded-full border border-site-line bg-site-surface px-3 py-1 text-[13px] tabular-nums text-site-sub md:flex" title="Time in the story">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
      <span className="sr-only">Time in the story: </span>{label}
    </p>);
}
