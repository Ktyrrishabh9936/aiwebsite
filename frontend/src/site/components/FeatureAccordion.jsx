import { useState } from "react";
const I = (d) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
// Card rows are example activity, shown as a product preview.
const FEATURES = [
    { name: "AI Voice Agents", text: "Qualify leads automatically. Ask your qualification questions, capture budgets and timelines, and give your team a useful briefing before the first conversation.", tags: ["Lead calls", "Qualification", "Call briefings"], card: "Qualification Call",
        icon: I(<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/>),
        rows: [["Calling new lead", "Priya S. · Website form", "Running"], ["Budget captured", "$2,000 a month", "1m ago"], ["Timeline confirmed", "Start within 30 days", "2m ago"], ["Briefing sent to you", "Strategy call · Tue 11:00", "3m ago"]] },
    { name: "Chat-Driven CRM", text: "No more data entry. Just chat: “Move Sarah to Closed-Won” or “Schedule a meeting for Tuesday.” Keep your records and next actions together.", tags: ["Chat commands", "Auto updates", "No data entry"], card: "Chat Commands",
        icon: I(<path d="M4 5h16v11H9l-5 4zM8 10h8M8 13h5"/>),
        rows: [["“Move Sarah to Closed-Won”", "Pipeline updated", "Running"], ["“Schedule a meeting for Tuesday”", "Invite sent · Tue 3:00 pm", "1m ago"], ["“Who needs a follow-up?”", "4 leads found", "5m ago"], ["“Add a note to Arjun”", "Note saved", "9m ago"]] },
    { name: "Industry Workflows", text: "Built for your industry. Real estate: listings, showings, offers, closing. Agencies: leads, discovery, proposals, projects. Work the way your business works.", tags: ["Real estate", "Agencies", "Custom stages"], card: "Agency Pipeline",
        icon: I(<path d="M4 6h6v4H4zM14 6h6v4h-6zM14 14h6v4h-6zM7 10v4a2 2 0 0 0 2 2h5"/>),
        rows: [["Discovery call", "Northwind Studio", "Running"], ["Proposal sent", "Bluepeak Dental", "1h ago"], ["Project started", "Aster Realty", "Today"], ["Lead captured", "Orbit Fitness", "Today"]] },
    { name: "Pipeline Intelligence", text: "Know what to do next. See suggested next actions, follow-up opportunities, and lead context so you can focus on the conversations that matter.", tags: ["Next actions", "Follow-ups", "Lead context"], card: "Today’s Next Actions",
        icon: I(<path d="M3 12h4l3-7 4 14 3-7h4"/>),
        rows: [["Call Meera before noon", "Opened proposal 3 times", "Running"], ["Send case study to Leo", "Asked about results", "High"], ["Re-engage Sana", "Quiet for 6 days", "Medium"], ["Confirm Arjun’s meeting", "Tomorrow 10:00", "Low"]] },
    { name: "On the Go", text: "Stay connected, stay closing. Access your workspace from your mobile browser to review qualified leads, meeting details, and follow-up plans wherever you work.", tags: ["Mobile web", "Meeting details", "Follow-up plans"], card: "On Your Phone",
        icon: I(<path d="M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2"/>),
        rows: [["New qualified lead", "Rahul K. · Hot", "Running"], ["Meeting in 30 minutes", "Strategy call · Zoom", "Now"], ["Follow-up plan ready", "3 leads to call today", "8m ago"], ["Proposal approved", "Sent to Aster Realty", "1h ago"]] },
    { name: "Integrations", text: "Works where you work. Bring connected lead sources and configured voice providers into your workflow. Keep your customer context in one place.", tags: ["Lead sources", "Voice providers", "One place"], card: "Connected Sources",
        icon: I(<path d="M9 3v4M15 3v4M7 7h10v4a5 5 0 0 1-10 0zM12 16v5"/>),
        rows: [["Website form", "12 leads this week", "Running"], ["Meta lead ads", "Synced", "4m ago"], ["Voice provider", "Connected", "Today"], ["Google Sheets import", "86 leads", "Yesterday"]] },
    { name: "Qualification Rules", text: "Screen leads your way. Set budget thresholds, buying timelines, ideal customer criteria, and custom questions for your AI qualification flow.", tags: ["Budget", "Timeline", "Custom questions"], card: "Qualification Rules",
        icon: I(<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4v4M10 10v4M18 16v4"/>),
        rows: [["Budget at least $1,000", "Applied to all calls", "Running"], ["Buying within 60 days", "Required", "Active"], ["Decision maker on call", "Preferred", "Active"], ["“Which CRM do you use?”", "Custom question", "Active"]] },
    { name: "Analytics Dashboard", text: "Know your numbers. Track lead sources, conversion rates, call outcomes, and sales activity. Make your next decision with a clearer picture.", tags: ["Lead sources", "Conversion", "Call outcomes"], card: "This Week", view: "dashboard",
        icon: I(<path d="M4 20h16M7 16v-4M12 16V8M17 16v-7"/>),
        rows: [["Leads called", "Within 5 minutes", "Running"], ["Qualified", "38% of calls", "+6%"], ["Meetings booked", "14 this week", "+3"], ["Top source", "Website form", "52%"]] },
];
// Example numbers for the analytics preview.
const DAYS = [["Mon", 18, 3], ["Tue", 24, 4], ["Wed", 21, 2], ["Thu", 30, 5], ["Fri", 27, 4], ["Sat", 12, 1], ["Sun", 9, 1]];
const SOURCES = [["Website form", 52], ["Meta lead ads", 28], ["Referrals", 12], ["Imports", 8]];
function Dashboard() {
    const max = Math.max(...DAYS.map((d) => d[1]));
    return (<div className="rise pt-4">
      <div className="grid grid-cols-3 gap-2.5">
        {[["141", "Leads called", "+18%"], ["38%", "Qualified", "+6%"], ["14", "Meetings", "+3"]].map(([n, l, d]) => (<div key={l} className="rounded-[12px] border border-site-line bg-site-surface p-3">
            <p className="text-[22px] font-bold leading-7">{n}</p>
            <p className="text-[12px] text-site-sub">{l}</p>
            <p className="mt-1 text-[12px] font-semibold text-site-ok">{d}</p>
          </div>))}
      </div>
      <div className="mt-4 rounded-[12px] border border-site-line bg-site-surface p-3">
        <div className="mb-2 flex items-center justify-between text-[12px] text-site-sub">
          <span>Leads and meetings, last 7 days</span>
          <span className="flex gap-3"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-site-mars"/>Leads</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-site-ok"/>Meetings</span></span>
        </div>
        <div className="flex h-[110px] items-end gap-2">
          {DAYS.map(([d, l, m]) => (<div key={d} className="flex flex-1 flex-col items-center gap-1">
              <div className="flex h-[92px] w-full items-end justify-center gap-[3px]">
                <span className="w-[45%] rounded-t-[3px] bg-site-mars" style={{ height: `${(l / max) * 100}%` }}/>
                <span className="w-[30%] rounded-t-[3px] bg-site-ok" style={{ height: `${(m / max) * 100 * 3}%` }}/>
              </div>
              <span className="text-[11px] text-site-sub">{d}</span>
            </div>))}
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2">
        {SOURCES.map(([s, v]) => (<div key={s} className="flex items-center gap-3 text-[13px]">
            <span className="w-[110px] flex-none text-site-sub">{s}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-site-hover"><span className="block h-full rounded-full bg-gradient-to-r from-site-mars to-site-amber" style={{ width: `${v}%` }}/></span>
            <span className="w-9 text-right font-medium">{v}%</span>
          </div>))}
      </div>
    </div>);
}
function Card({ f }) {
    return (<div className="rounded-[22px] border border-site-line bg-site-bg2 p-5 shadow-[0_30px_80px_rgba(0,0,0,0.5)] sm:p-6">
      <div className="flex items-center justify-between gap-3 border-b border-site-line pb-4">
        <p className="flex items-center gap-3 text-lg font-semibold"><span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-site-elevated text-site-amber">{f.icon}</span>{f.card}</p>
        <span aria-hidden="true" className="relative h-6 w-11 flex-none rounded-full bg-site-mars"><span className="absolute right-0.5 top-0.5 h-5 w-5 rounded-full bg-site-ivory"/></span>
      </div>
      {f.view === "dashboard" ? <Dashboard /> : <ul>
        {f.rows.map(([t, s, m], i) => (<li key={t} className="rise flex items-center gap-3 border-b border-site-line py-3.5 last:border-0" style={{ opacity: 1 - i * 0.2, animationDelay: `${i * 80}ms` }}>
            <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-site-ok text-site-space">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>
            </span>
            <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{t}</span><span className="block truncate text-[13px] text-site-sub">{s}</span></span>
            {i === 0 ? <span className="rounded-full bg-site-mars/15 px-2.5 py-1 text-[12px] font-semibold text-site-amber">{m}</span> : <span className="text-[13px] text-site-sub">{m}</span>}
          </li>))}
      </ul>}
    </div>);
}
/** Accordion list of features with a live-looking product card for the open one. */
export function FeatureAccordion() {
    const [open, setOpen] = useState(0);
    return (<div className="grid gap-10 lg:grid-cols-[1fr_1fr] lg:gap-14">
      <div className="border-t border-site-line">
        {FEATURES.map((f, i) => {
            const on = i === open;
            return (<div key={f.name} className="border-b border-site-line">
              <h3>
                <button type="button" id={`fa-${i}`} aria-expanded={on} aria-controls={`fp-${i}`} onClick={() => setOpen(i)} className={`flex w-full items-center justify-between gap-4 py-4 text-left text-lg font-semibold transition-colors md:text-xl ${on ? "text-site-ivory" : "text-site-sub hover:text-site-ivory"}`}>
                  <span className="flex items-center gap-3"><span className={on ? "text-site-amber" : ""}>{f.icon}</span>{f.name}</span>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={`flex-none transition-transform ${on ? "rotate-180" : ""}`}><path d="M6 9l6 6 6-6"/></svg>
                </button>
              </h3>
              {on && (<div id={`fp-${i}`} role="region" aria-labelledby={`fa-${i}`} className="rise pb-5">
                  <p className="text-[15px] leading-6 text-site-sub">{f.text}</p>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {f.tags.map((t) => <li key={t} className="rounded-[6px] border border-site-line bg-site-surface px-2.5 py-1 text-[12px] font-medium text-site-sub">{t}</li>)}
                  </ul>
                  <div className="mt-5 lg:hidden"><Card f={f}/></div>
                </div>)}
            </div>);
        })}
      </div>
      <div className="hidden lg:block">
        <div className="sticky top-28 flex min-h-[480px] items-center justify-center rounded-[24px] border border-site-hover bg-[radial-gradient(ellipse_70%_60%_at_50%_40%,rgba(255,90,31,0.16),rgba(16,8,6,0)_70%)] bg-site-surface p-10">
          <div key={open} className="rise w-full max-w-[420px]"><Card f={FEATURES[open]}/></div>
        </div>
      </div>
    </div>);
}
