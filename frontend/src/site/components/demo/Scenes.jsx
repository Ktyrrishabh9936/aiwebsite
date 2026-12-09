import { SiteLink as Link } from "../SiteLink";
import { callLines, followupLines, LINE_GAP } from "../../lib/demoScript";
import { maskPhone } from "../../lib/phone";
import { Ping, Pulse, Rova } from "../Robots";
/* ---------- timing helpers (pure, driven by elapsed) ---------- */
const at = (p, ms) => p.reduced || p.el >= ms;
function typed(p, text, start, cps = 42) {
    if (p.reduced)
        return text;
    return text.slice(0, Math.max(0, Math.floor(((p.el - start) / 1000) * cps)));
}
const Caret = ({ on }) => (on ? <span aria-hidden="true" className="pulse ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 bg-site-amber"/> : null);
/* ---------- shared bits ---------- */
function Panel({ title, badge, children, tone = "default" }) {
    return (<div className={`rise rounded-[18px] border bg-site-surface ${tone === "human" ? "border-site-warn" : "border-site-line"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-site-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {badge}
      </div>
      <div className="p-5">{children}</div>
    </div>);
}
function Chip({ color, children, live = false }) {
    return (<span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold" style={{ borderColor: color, color }}>
      <span className={`h-1.5 w-1.5 rounded-full ${live ? "pulse" : ""}`} style={{ background: color }}/>{children}
    </span>);
}
function Check({ on, children }) {
    return (<li className={`flex items-center gap-2.5 rounded-[10px] border px-3 py-2.5 text-sm transition-colors ${on ? "border-site-ok/50 bg-site-ok/[0.08] text-site-ivory" : "border-site-line text-site-sub"}`}>
      <span className={`inline-flex h-5 w-5 flex-none items-center justify-center rounded-full border ${on ? "border-site-ok bg-site-ok text-site-space" : "border-site-muted"}`}>
        {on && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>}
      </span>
      {children}<span className="sr-only">{on ? " (done)" : " (pending)"}</span>
    </li>);
}
function HumanButton({ p }) {
    if (p.revising) {
        return <p role="status" className="mt-5 flex items-center gap-2 text-sm text-site-amber"><span className="pulse h-2 w-2 rounded-full bg-site-amber"/>AI Manager is revising it with your feedback…</p>;
    }
    return (<button type="button" onClick={p.onNext} className="mt-5 inline-flex h-12 items-center gap-2 rounded-[10px] bg-site-warn px-5 text-[15px] font-semibold text-site-space hover:brightness-110">
      Your turn: approve or disapprove
    </button>);
}
function YourNote({ text }) {
    if (!text)
        return null;
    return (<p className="rise mt-3 rounded-[10px] border border-site-warn/50 bg-site-warn/[0.08] px-3 py-2.5 text-sm">
      <span className="block text-[11px] font-semibold tracking-[0.06em] text-site-warn">YOUR CHANGES</span>{text}
    </p>);
}
function Wave({ live }) {
    return (<div aria-hidden="true" className="flex h-10 items-center gap-[3px]">
      {Array.from({ length: 24 }, (_, i) => (<span key={i} className={`h-1 w-[3px] rounded-full bg-site-mars ${live ? "wave" : "opacity-40"}`} style={{ animationDelay: `${(i * 97) % 900}ms` }}/>))}
    </div>);
}
function Transcript({ p, lines }) {
    return (<ol aria-label="Call transcript" className="flex flex-col gap-2.5">
      {lines.map((l, i) => {
            const latest = lines.filter((_, j) => at(p, j * LINE_GAP)).length;
            if (!at(p, i * LINE_GAP) || i < latest - 6)
                return null; // keep the call panel above the fold
            const text = typed(p, l.text, i * LINE_GAP, 55);
            const you = l.who === "you";
            return (<li key={i} className={`rise flex ${you ? "justify-end" : ""}`}>
            <div className={`max-w-[85%] rounded-[14px] px-3.5 py-2.5 text-sm leading-5 ${you ? "rounded-br-[4px] bg-site-hover" : "rounded-bl-[4px] border border-site-mars/40 bg-site-elevated"}`}>
              <span className={`mb-0.5 block text-[11px] font-semibold tracking-[0.06em] ${you ? "text-site-sub" : "text-site-amber"}`}>{you ? "YOU" : "AI AGENT"}</span>
              {text}<Caret on={text.length < l.text.length}/>
            </div>
          </li>);
        })}
    </ol>);
}
const fmtCall = (ms) => {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
/* ---------- scenes ---------- */
function LeadScene(p) {
    const fields = [
        ["Phone", maskPhone(p.d.phone)], ["Email", p.d.email], ["Source", "Landing live demo"], ["Assigned to", "Rova · AI qualifier"], ["Looking for", p.d.req || "Not given"],
    ];
    const ready = at(p, 4500);
    return (<div className="flex flex-col gap-4">
      <div role="status" className="rise flex items-center gap-3 rounded-[14px] border border-site-info/50 bg-site-info/[0.08] px-4 py-3">
        <span className="pulse h-2.5 w-2.5 rounded-full bg-site-info"/>
        <p className="text-sm"><b>New lead</b> <span className="text-site-sub">· just now · from your website form</span></p>
      </div>
      <Panel title="Lead record" badge={<Chip color="#64A9FF" live={!ready}>{ready ? "Context ready" : "Building context"}</Chip>}>
        <div className="mb-4 flex items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-site-hover text-base font-bold text-site-amber">Y</span>
          <div><p className="text-lg font-bold">You</p><p className="text-[13px] text-site-sub">New · Main campaign</p></div>
        </div>
        <dl className="grid gap-2.5 sm:grid-cols-2">
          {fields.map(([k, v], i) => {
            const start = 600 + i * 700;
            const t = typed(p, v, start, 60);
            return (<div key={k} className={`rounded-[10px] border border-site-line bg-site-bg2 px-3 py-2.5 ${k === "Looking for" ? "sm:col-span-2" : ""}`}>
                <dt className="text-[11px] font-semibold tracking-[0.06em] text-site-sub">{k.toUpperCase()}</dt>
                <dd className="mt-0.5 min-h-5 break-words text-sm">{at(p, start) ? <>{t}<Caret on={t.length < v.length}/></> : <span className="text-site-sub">…</span>}</dd>
              </div>);
        })}
        </dl>
      </Panel>
    </div>);
}
function RingScene(p) {
    const connected = p.call ? p.call === "in_call" || p.call === "ended" : at(p, 3200);
    const label = connected ? "Connected" : p.call === "queued" ? "Placing call…" : "Ringing…";
    return (<Panel title="Outbound call" badge={<Chip color="#FF5A1F" live>{label}</Chip>}>
      <div className="flex flex-col items-center gap-5 py-6 text-center">
        <div className="relative">
          {!connected && <span aria-hidden="true" className="ringout absolute inset-0 rounded-full border-2 border-site-mars"/>}
          <div className="relative rounded-full bg-site-elevated p-3"><Rova /></div>
        </div>
        <div>
          <p className="text-xl font-bold">Rova is calling {maskPhone(p.d.phone)}</p>
          <p className="mt-1 text-sm text-site-sub">36 seconds after your enquiry · in your business’s name</p>
        </div>
        <Wave live={connected}/>
        <p className="text-sm text-site-sub">{connected ? "Call connected. Qualification starts now." : "Your phone should be ringing."}</p>
      </div>
    </Panel>);
}
function LiveCallScene(p) {
    const { status, lines, qualification: q } = p.live;
    const ended = status === "ended";
    const val = (v) => v ?? (ended && p.analysed ? "Not mentioned" : "Listening…");
    const yn = (v) => (v === null ? val(null) : v ? "Yes" : "No");
    const rows = [
        ["Business", val(q?.business ?? null), !!q?.business],
        ["Monthly leads", val(q?.monthlyLeads ?? null), !!q?.monthlyLeads],
        ["Conversion", val(q?.conversion ?? null), !!q?.conversion],
        ["Interested", yn(q?.interested ?? null), q?.interested === true],
        ["Meeting booked", q ? (q.meetingBooked ? q.meetingTime ?? "Yes" : "No") : val(null), !!q?.meetingBooked],
    ];
    return (<div className="grid gap-4 xl:grid-cols-[1fr_280px]">
      <Panel title="Live call · Rova" badge={<Chip color={ended ? "#47C78A" : "#FF5A1F"} live={!ended}>{ended ? "Call ended" : "In call"}</Chip>}>
        <div className="mb-4 flex items-center justify-between gap-4 rounded-[12px] border border-site-line bg-site-bg2 px-4 py-1">
          <span className="text-[13px] text-site-sub">You · {maskPhone(p.d.phone)}</span><Wave live={!ended}/>
        </div>
        {lines.length ? (<ol aria-label="Call transcript" className="flex flex-col gap-2.5">
            {lines.slice(-8).map((l, i) => (<li key={i} className={`flex ${l.who === "you" ? "justify-end" : ""}`}>
                <div className={`max-w-[85%] rounded-[14px] px-3.5 py-2.5 text-sm leading-5 ${l.who === "you" ? "rounded-br-[4px] bg-site-hover" : "rounded-bl-[4px] border border-site-mars/40 bg-site-elevated"}`}>
                  <span className={`mb-0.5 block text-[11px] font-semibold tracking-[0.06em] ${l.who === "you" ? "text-site-sub" : "text-site-amber"}`}>{l.who === "you" ? "YOU" : "AI AGENT"}</span>{l.text}
                </div>
              </li>))}
          </ol>) : <p className="text-sm text-site-sub">{ended ? "Getting the transcript…" : "Rova is talking with you now. The transcript fills in here."}</p>}
        <p className="mt-4 text-xs text-site-sub">This is your real call.</p>
      </Panel>
      <div className="flex flex-col gap-4">
        <Panel title="Qualification" badge={ended && !p.analysed ? <Chip color="#FF9A30" live>Analysing</Chip> : undefined}>
          <dl className="flex flex-col gap-2">
            {rows.map(([k, v, on]) => (<div key={k} className={`rounded-[10px] border px-3 py-2 ${on ? "border-site-ok/50 bg-site-ok/[0.08]" : "border-site-line"}`}>
                <dt className="text-[11px] font-semibold tracking-[0.06em] text-site-sub">{k.toUpperCase()}</dt>
                <dd className="text-sm">{v}</dd>
              </div>))}
          </dl>
        </Panel>
        {ended && p.analysed && (q?.meetingBooked ? (<Panel title="Call summary" badge={<Chip color="#47C78A">Qualified</Chip>}>
            <p className="text-sm leading-[21px] text-site-sub">{q.summary ?? "Meeting booked on the call."} <span className="text-site-ivory">Moved to Qualified.</span></p>
          </Panel>) : (<Panel title="Not qualified yet" badge={<Chip color="#F4B44D">No meeting</Chip>}>
            <p className="text-sm leading-[21px] text-site-sub">{q?.summary ? `${q.summary} ` : ""}No meeting was booked, so you stay in New. Ping will follow up in 2 days.</p>
            <button type="button" onClick={p.goOn} className="btn-pri mt-4 h-11 w-full text-sm">See what happens when a lead books</button>
          </Panel>))}
      </div>
    </div>);
}
function CallScene(p) {
    if (p.live)
        return <LiveCallScene {...p} live={p.live}/>;
    const lines = callLines(p.d.req || "General enquiry", p.d.email);
    const ticks = lines.flatMap((l, i) => (l.tick ? [{ k: l.tick, on: at(p, i * LINE_GAP + 900) }] : []));
    const ended = at(p, lines.length * LINE_GAP + 800);
    return (<div className="grid gap-4 xl:grid-cols-[1fr_260px]">
      <Panel title="Live call · Rova" badge={<Chip color={ended ? "#47C78A" : "#FF5A1F"} live={!ended}>{ended ? "Call ended" : `In call · ${fmtCall(p.el + 4000)}`}</Chip>}>
        <div className="mb-4 flex items-center justify-between gap-4 rounded-[12px] border border-site-line bg-site-bg2 px-4 py-1">
          <span className="text-[13px] text-site-sub">You · {maskPhone(p.d.phone)}</span><Wave live={!ended}/>
        </div>
        <Transcript p={p} lines={lines}/>
        <p className="mt-4 text-xs text-site-sub">Sample answers shown. On a real call, Rova asks the questions you set.</p>
      </Panel>
      <div className="flex flex-col gap-4">
        <Panel title="Qualification">
          <ul className="flex flex-col gap-2">{ticks.map((t) => <Check key={t.k} on={t.on}>{t.k}</Check>)}</ul>
        </Panel>
        {ended && (<Panel title="Call summary" badge={<Chip color="#47C78A">Saved</Chip>}>
            <p className="text-sm leading-[21px] text-site-sub">Small web agency. About 80 leads a month, 6 to 7 become clients. Slow to call leads back. Strategy call agreed. <span className="text-site-ivory">Moved to Qualified.</span></p>
          </Panel>)}
      </div>
    </div>);
}
function InsightsScene(p) {
    const score = p.reduced ? 87 : Math.min(87, Math.round((p.el / 2200) * 87));
    const C = 2 * Math.PI * 52;
    const reasons = ["80 leads a month, under 10% convert", "Loses leads to slow call-backs", "Agreed to a strategy call", "Picked up within a minute"];
    return (<Panel title="Pulse · AI Insights" badge={<Chip color="#47C78A">High intent</Chip>}>
      <div className="grid items-center gap-6 sm:grid-cols-[160px_1fr]">
        <div className="relative mx-auto h-[140px] w-[140px]">
          <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle cx="60" cy="60" r="52" fill="none" stroke="#2C1B15" strokeWidth="10"/>
            <circle cx="60" cy="60" r="52" fill="none" stroke="#47C78A" strokeWidth="10" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - score / 100)}/>
          </svg>
          <p className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-4xl font-extrabold">{score}</span><span className="text-[11px] font-semibold tracking-[0.08em] text-site-sub">INTENT / 100</span>
          </p>
        </div>
        <div className="flex items-start gap-4">
          <div className="hidden flex-none md:block"><Pulse /></div>
          <div className="min-w-0">
            <ul className="mb-4 flex flex-col gap-2">
              {reasons.map((r, i) => at(p, 1800 + i * 500) && <li key={r} className="rise flex items-center gap-2 text-sm"><span className="h-1.5 w-1.5 rounded-full bg-site-ok"/>{r}</li>)}
            </ul>
            {at(p, 4200) && <p className="rise rounded-[12px] border border-site-amber/40 bg-site-elevated px-4 py-3 text-sm"><span className="block text-[11px] font-semibold tracking-[0.08em] text-site-amber">BEST NEXT STEP</span>Confirm the strategy call while interest is high.</p>}
          </div>
        </div>
      </div>
    </Panel>);
}
function BookedScene(p) {
    const email = "Hi, thanks for speaking with Rova just now. I’ve booked your 20-minute strategy call with our team for tomorrow at 11:00. The invite is in your calendar. See you then!";
    const wa = "Hi! Your strategy call with SalesMars is booked for tomorrow at 11:00. Reply here if you need to move it.";
    const emailDone = 300 + (email.length / 60) * 1000;
    return (<div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Email · sent by Ping" badge={<Chip color="#F5F0E8" live={!at(p, emailDone)}>{at(p, emailDone) ? "Delivered" : "Writing"}</Chip>}>
        <p className="mb-1 break-words text-[13px] text-site-sub">To: {p.d.email}</p>
        <p className="mb-3 text-[13px] text-site-sub">Subject: Your SalesMars strategy call, tomorrow 11:00</p>
        <p className="min-h-[84px] text-sm leading-[21px]">{typed(p, email, 300, 60)}<Caret on={!at(p, emailDone)}/></p>
      </Panel>
      <Panel title="WhatsApp · sent by Ping" badge={<Chip color="#47C78A">{at(p, 6500) ? "Read ✓✓" : at(p, 5400) ? "Delivered ✓✓" : "Queued"}</Chip>}>
        <div className="min-h-[120px] rounded-[14px] bg-[#0b1a14] p-4">
          {at(p, 3600)
            ? <p className="rise ml-auto max-w-[90%] rounded-[12px] rounded-tr-[4px] bg-[#134d37] px-3 py-2 text-sm leading-5">{typed(p, wa, 3600, 70)}</p>
            : <p className="pt-8 text-center text-xs text-site-sub">Sends right after the email…</p>}
        </div>
      </Panel>
      <div className="lg:col-span-2">
        <Panel title="Calendar · tomorrow">
          <div className="grid grid-cols-[52px_1fr] gap-y-1.5 text-[13px]">
            {["10:00", "11:00", "12:00"].map((t) => (<div key={t} className="contents">
                <span className="pt-3 text-site-sub">{t}</span>
                <div className="min-h-11 rounded-[10px] border border-dashed border-site-line">
                  {t === "11:00" && at(p, 6200) && (<div className="rise flex h-full flex-wrap items-center justify-between gap-2 rounded-[10px] border border-site-mars bg-site-elevated px-3 py-2">
                      <span><b>Strategy call · You</b> <span className="text-site-sub">· 20 min</span></span><Chip color="#47C78A">Booked</Chip>
                    </div>)}
                </div>
              </div>))}
          </div>
        </Panel>
      </div>
    </div>);
}
function BriefScene(p) {
    const rows = [
        ["What they need", `Call every lead back fast; 80 a month, under 10% convert. Asked about: ${p.d.req || "a general enquiry"}.`],
        ["Likely objections", "“Will the AI sound robotic?” and “How long does setup take?”"],
        ["What to offer", "Growth Pro with done-for-you setup, starting this month."],
        ["Intent", "87 / 100 · 80 leads a month · converts under 10%"],
    ];
    return (<Panel title="Strategy call brief · prepared by AI Manager" tone="human" badge={<Chip color="#F4B44D" live>Your turn</Chip>}>
      <p className="mb-4 text-sm text-site-sub">Starts in 5 min · 20 min · with You</p>
      <dl className="grid gap-2.5 sm:grid-cols-2">
        {rows.map(([k, v], i) => at(p, i * 400) && (<div key={k} className="rise rounded-[12px] border border-site-line bg-site-bg2 p-3.5">
            <dt className="text-[11px] font-semibold tracking-[0.06em] text-site-amber">{k.toUpperCase()}</dt>
            <dd className="mt-1 break-words text-sm leading-5">{v}</dd>
          </div>))}
      </dl>
      <YourNote text={p.notes.brief}/>
      <HumanButton p={p}/>
    </Panel>);
}
function ProposalDoc({ p }) {
    const items = [p.d.req || "Sales follow-up system", "AI calling and qualification for every new lead", "Done-for-you setup and onboarding", "Monthly review with your AI Manager"];
    const title = "Faster replies, more qualified deals";
    return (<div className="rounded-[14px] bg-site-ivory p-6 text-site-space">
      <p className="text-[11px] font-bold tracking-[0.1em] text-[#7A2A10]">PROPOSAL · FOR YOU</p>
      <p className="mb-4 text-xl font-bold">{typed(p, title, 0, 50)}<Caret on={!at(p, (title.length / 50) * 1000)}/></p>
      <ul className="mb-4 flex flex-col gap-2 text-sm">
        {items.map((it, i) => at(p, 1200 + i * 700) && (<li key={i} className="rise flex items-start gap-2 break-words"><span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-site-mars"/>{it}</li>))}
      </ul>
      {at(p, 4400) && <div className="rise flex flex-wrap items-center justify-between gap-2 border-t border-[#d9cfc3] pt-3 text-sm"><span>Price</span><b>Matched to the budget from your call</b></div>}
      {at(p, 5000) && <p className="rise mt-2 text-sm text-[#5c4f45]">Start: this month · Terms: monthly, cancel anytime</p>}
      {[p.notes.brief, p.notes.approve].filter(Boolean).map((n) => (<p key={n} className="rise mt-3 rounded-[8px] bg-[#f3e3cf] px-3 py-2 text-sm"><b>Added from your notes:</b> {n}</p>))}
    </div>);
}
function ProposalScene(p) {
    const ready = at(p, 5500);
    return (<Panel title="Proposal · drafted from your call notes" badge={<Chip color="#FF9A30" live={!ready}>{ready ? "Draft ready" : "Writing"}</Chip>}>
      <ProposalDoc p={p}/>
    </Panel>);
}
function ApproveScene(p) {
    return (<Panel title="Approve before sending" tone="human" badge={<Chip color="#F4B44D" live>Your turn</Chip>}>
      <ProposalDoc p={{ ...p, reduced: true }}/>
      <p className="mt-4 text-sm text-site-sub">Nothing goes out without you. Check the price and terms, then send.</p>
      <HumanButton p={p}/>
    </Panel>);
}
function SignalsScene(p) {
    const opens = [["Opened the proposal", "2 min after sending", 300], ["Opened again · read the pricing", "1 h later", 1600], ["Opened a 3rd time · forwarded it", "3 h later", 2900]];
    return (<div className="flex flex-col gap-4">
      <Panel title="Buying signals" badge={<Chip color="#47C78A" live>Watching</Chip>}>
        <ol className="flex flex-col gap-2.5">
          {opens.map(([t, w, ms]) => at(p, ms) && (<li key={t} className="rise flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-site-ok/40 bg-site-ok/[0.08] px-4 py-3 text-sm">
              <span className="flex items-center gap-2.5"><span className="h-2 w-2 rounded-full bg-site-ok"/>{t}</span><span className="text-site-sub">{w}</span>
            </li>))}
        </ol>
      </Panel>
      {at(p, 4200) && (<Panel title="Ping scheduled a follow-up">
          <div className="flex items-center gap-4"><div className="flex-none"><Ping /></div><p className="text-sm leading-[21px]">Follow-up call tomorrow at 09:30, while the proposal is fresh. <span className="text-site-sub">No action needed from you.</span></p></div>
        </Panel>)}
    </div>);
}
function FollowupScene(p) {
    const lines = followupLines();
    const ended = at(p, lines.length * LINE_GAP + 600);
    return (<Panel title="Follow-up call · Ping" badge={<Chip color={ended ? "#47C78A" : "#FF5A1F"} live={!ended}>{ended ? "Ready to sign" : "In call"}</Chip>}>
      <div className="mb-4 flex justify-end"><Wave live={!ended}/></div>
      <Transcript p={p} lines={lines}/>
    </Panel>);
}
function CloseScene(p) {
    return (<Panel title="Close the deal" tone="human" badge={<Chip color="#F4B44D" live>Your turn</Chip>}>
      <ul className="flex flex-col gap-2">
        <Check on>Agreement prepared from the approved proposal</Check>
        <Check on={at(p, 600)}>First invoice ready</Check>
        <Check on={at(p, 1200)}>Start date: Monday</Check>
      </ul>
      <p className="mt-4 text-sm text-site-sub">Send the agreement and collect the first payment.</p>
      <YourNote text={p.notes.close}/>
      <HumanButton p={p}/>
    </Panel>);
}
/** End-of-demo recap of the visitor's real call: qualification, key details and the full transcript. */
function CallRecap({ live }) {
    const q = live.qualification;
    const yn = (v) => (v === null || v === undefined ? "Not mentioned" : v ? "Yes" : "No");
    const rows = [
        ["Business", q?.business ?? "Not mentioned"],
        ["Monthly leads", q?.monthlyLeads ?? "Not mentioned"],
        ["Conversion", q?.conversion ?? "Not mentioned"],
        ["Interested", yn(q?.interested)],
        ["Meeting booked", q?.meetingBooked ? q.meetingTime ?? "Yes" : "No"],
    ];
    return (<Panel title="Your real call with Rova" badge={<Chip color={q?.meetingBooked ? "#47C78A" : "#F4B44D"}>{q?.meetingBooked ? "Qualified" : "Not qualified yet"}</Chip>}>
      <dl className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {rows.map(([k, v]) => (<div key={k} className="rounded-[10px] border border-site-line bg-site-bg2 px-3 py-2">
            <dt className="text-[11px] font-semibold tracking-[0.06em] text-site-sub">{k.toUpperCase()}</dt>
            <dd className="break-words text-sm">{v}</dd>
          </div>))}
      </dl>
      {q?.summary && <><p className="mb-1 text-sm font-semibold">Key details discussed</p><p className="mb-4 text-sm leading-[21px] text-site-sub">{q.summary}</p></>}
      {live.lines.length > 0 && (<details className="rounded-[12px] border border-site-line bg-site-bg2 px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold">Full transcript ({live.lines.length} lines)</summary>
          <ol className="mt-3 flex max-h-[360px] flex-col gap-2 overflow-y-auto pr-1 text-sm leading-5">
            {live.lines.map((l, i) => <li key={i}><b className={l.who === "you" ? "text-site-sub" : "text-site-amber"}>{l.who === "you" ? "You" : "Rova"}:</b> {l.text}</li>)}
          </ol>
        </details>)}
    </Panel>);
}
function DoneScene(p) {
    const ai = p.steps.filter((s) => s.kind === "ai").length;
    const stats = [["36 s", "from enquiry to first call"], [String(ai), "actions taken by the AI"], ["3", "decisions made by you"]];
    return (<>
    <div className="rise rounded-[24px] border border-site-ok bg-[radial-gradient(ellipse_70%_120%_at_0%_100%,rgba(71,199,138,0.2),rgba(29,20,17,1)_70%)] p-7">
      <p className="mb-1 text-xs font-semibold tracking-[0.1em] text-site-ok">DEAL WON</p>
      <p className="mb-6 max-w-[560px] text-2xl font-bold leading-8">From enquiry to closed deal: the AI did the chasing, you made 3 decisions.</p>
      <div className="mb-7 grid gap-3 sm:grid-cols-3">
        {stats.map(([n, l]) => <div key={l} className="rounded-[14px] border border-site-line bg-site-surface p-4"><p className="text-3xl font-extrabold">{n}</p><p className="text-sm text-site-sub">{l}</p></div>)}
      </div>
      {Object.values(p.notes).length > 0 && (<div className="mb-7"><p className="mb-2 text-sm font-semibold">What you told the AI</p>
          <ul className="flex flex-col gap-1.5 text-sm text-site-sub">{Object.values(p.notes).map((n) => <li key={n}>“{n}”</li>)}</ul>
        </div>)}
      <div className="flex flex-wrap gap-2.5">
        <a href="/register?plan=free" className="btn-pri h-12 px-[22px] text-[15px]">Start free: 5 AI calls</a>
        <Link href="/#pricing" className="btn-sec h-12 px-[22px] text-[15px]">See Growth Pro</Link>
      </div>
    </div>
    {p.live && <div className="mt-4"><CallRecap live={p.live}/></div>}
    </>);
}
export const SCENES = {
    lead: LeadScene, ring: RingScene, call: CallScene, insights: InsightsScene, booked: BookedScene, brief: BriefScene,
    proposal: ProposalScene, approve: ApproveScene, signals: SignalsScene, followup: FollowupScene, close: CloseScene, done: DoneScene,
};
