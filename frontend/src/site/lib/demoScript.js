// Script for the /demo/[id] live demo. Timings are in ms at 1x speed.
import { maskPhone } from "./phone";
export const LINE_GAP = 1700;
export const DEMO_KEY = "salesmars-demo";
export function callLines(req, email) {
    return [
        { who: "rova", text: `Hi, this is Rova from SalesMars. You just tried our live demo and asked about “${req}”. Do you have two minutes?` },
        { who: "you", text: "Sure, go ahead." },
        { who: "rova", text: "Great. What does your business do, and who are your customers?" },
        { who: "you", text: "We’re a small agency. We build websites for local businesses.", tick: "Business" },
        { who: "rova", text: "Nice. Roughly how many new leads do you get each month?" },
        { who: "you", text: "Around 80, mostly from ads and our website.", tick: "Monthly leads" },
        { who: "rova", text: "And about how many of those turn into paying clients?" },
        { who: "you", text: "Maybe 6 or 7. We’re often slow to call them back.", tick: "Conversion" },
        { who: "rova", text: "That’s exactly what SalesMars fixes. Every new lead gets a call within minutes, day or night, and the hot ones go straight to you." },
        { who: "rova", text: "Shall we book a 20-minute strategy call with our team to map it out for your business?" },
        { who: "you", text: "Yes, tomorrow at 11 works.", tick: "Strategy call" },
        { who: "rova", text: `Done. The invite is on its way to ${email}.` },
    ];
}
export function followupLines() {
    return [
        { who: "rova", text: "Hi, Ping here from SalesMars. I saw you opened the proposal. Any questions?" },
        { who: "you", text: "No, it looks good. When could we start?" },
        { who: "rova", text: "As early as Monday. I’ll tell the team you’re ready to sign." },
    ];
}
export function buildSteps(d) {
    const req = d.req || "General enquiry";
    const call = callLines(req, d.email).length * LINE_GAP + 2500;
    const follow = followupLines().length * LINE_GAP + 2000;
    return [
        { scene: "lead", kind: "ai", agent: "Lead Context Agent", color: "#64A9FF", stage: 0, nav: "Leads", ms: 5500, simMin: 0, title: "New lead captured", detail: `From the live demo form. Context built: ${req}.` },
        { scene: "ring", kind: "ai", agent: "Rova", color: "#FF5A1F", stage: 0, nav: "AI crew", ms: 4500, simMin: 0.6, title: "Rova is calling you now", detail: `Calling ${maskPhone(d.phone)} within a minute of your enquiry.` },
        { scene: "call", kind: "ai", agent: "Rova", color: "#FF5A1F", stage: 1, nav: "AI crew", ms: call, simMin: 1, title: "Lead qualified", detail: "Business, monthly leads and conversion captured. Strategy call agreed." },
        { scene: "insights", kind: "ai", agent: "Pulse · AI Insights", color: "#47C78A", stage: 1, nav: "Reports", ms: 6000, simMin: 4, title: "High intent detected", detail: "80 leads a month, slow follow-up. Best next step: the strategy call." },
        { scene: "booked", kind: "ai", agent: "Ping", color: "#F5F0E8", stage: 2, nav: "Follow-ups", ms: 8000, simMin: 5, title: "Strategy call booked", detail: `Invite sent to ${d.email} on email and WhatsApp.` },
        { scene: "brief", kind: "human", agent: "Human handoff", color: "#F4B44D", stage: 2, nav: "AI Manager", ms: 3000, simMin: 1440 + 55, title: "Your turn: take the strategy call", detail: "The AI Manager prepared your brief: needs, likely objections and what to offer.", action: "I took the meeting", ask: { q: "Take this strategy call?", body: "Rova booked a 20-minute strategy call with this lead, and the AI Manager prepared your brief.", placeholder: "e.g. Move it to 3 pm, or ask which CRM they use today" } },
        { scene: "proposal", kind: "ai", agent: "AI Manager · Conversion assistance", color: "#FF9A30", stage: 3, nav: "AI Manager", ms: 7000, simMin: 1440 + 95, title: "Proposal drafted", detail: "Written from your meeting notes, with pricing matched to the budget you heard." },
        { scene: "approve", kind: "human", agent: "Human handoff", color: "#F4B44D", stage: 3, nav: "AI Manager", ms: 1500, simMin: 1440 + 100, title: "Your turn: approve the proposal", detail: "Check the price and terms. Nothing is sent without you.", action: "Approve and send", ask: { q: "Send this proposal?", body: "Nothing goes to the lead until you approve it.", placeholder: "e.g. Make it $2,000 a month, or add a free first month" } },
        { scene: "signals", kind: "ai", agent: "Pulse · AI Insights", color: "#47C78A", stage: 3, nav: "Reports", ms: 6500, simMin: 1440 + 260, title: "Proposal opened 3 times", detail: "Buying signal. Ping schedules a follow-up call for tomorrow morning." },
        { scene: "followup", kind: "ai", agent: "Ping", color: "#F5F0E8", stage: 3, nav: "Follow-ups", ms: follow, simMin: 2880 + 30, title: "Follow-up call done", detail: "The lead is ready to sign and asked for a start date." },
        { scene: "close", kind: "human", agent: "Human handoff", color: "#F4B44D", stage: 3, nav: "AI Manager", ms: 2000, simMin: 2880 + 40, title: "Your turn: close the deal", detail: "Send the agreement and collect the first payment.", action: "Mark as won", ask: { q: "Mark this deal as won?", body: "The lead is ready to sign. Approve to send the agreement and the first invoice.", placeholder: "e.g. Start on the 15th, or give a 10% discount" } },
        { scene: "done", kind: "done", agent: "AI Manager", color: "#47C78A", stage: 4, nav: "AI Manager", ms: 2500, simMin: 2880 + 45, title: "Deal won", detail: "Moved to Won. The AI Manager adds what it learned to your sales brain." },
    ];
}
