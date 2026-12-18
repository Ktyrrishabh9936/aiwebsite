// Guides: articles that answer the questions buyers ask search engines and AI assistants. Plain data only (no imports):
// the React pages (src/site/v3/GuidePage.jsx) and the build step (scripts/seo-pages.js) both read this file.
// Rules: every number has a source in `sources`, checked on GUIDES_CHECKED; product claims match backend/product_docs.md.
// Section shape: [heading, [paragraphs], optional [list items]].

export const GUIDES_CHECKED = "18 December 2026";

export const GUIDES_PAGE = {
  title: "Guides: lead response, qualification and follow-up · SalesMars",
  description: "Practical guides for founders and sales teams: why speed to lead matters, how to qualify leads with an AI voice agent, follow-up cadences, and what an AI SDR costs in India.",
  h1: ["Guides.", "Answer every lead faster, and better."],
  lead: "Practical guides on lead response, qualification and follow-up, written by the SalesMars team. Every figure links to its source.",
};

export const GUIDES = [
  {
    slug: "speed-to-lead",
    nav: "Speed to lead",
    title: "Speed to lead: why the first 5 minutes decide the sale · SalesMars",
    description: "What the research says about lead response time, why most businesses reply too late, and how to reach every new lead within 5 minutes, day and night.",
    h1: ["Speed to lead.", "Why the first 5 minutes decide the sale."],
    lead: "A new enquiry is the moment a buyer is most interested. Every minute after that, they compare, get distracted or talk to someone else. Here is what the research says, and how to answer every lead in 5 minutes.",
    minutes: 5,
    sections: [
      ["What speed to lead means", [
        "Speed to lead is the time between a lead reaching you (a form, an ad, a call-back request) and the first real conversation with them. Not an auto-reply email: a person, or an AI voice agent, actually speaking to the lead.",
        "It matters because interest is highest at the moment someone fills in your form. They have the problem on their mind, they are near their phone, and they have not yet spoken to your competitors.",
      ]],
      ["What the research says", [
        "Harvard Business Review published an audit of 2,241 US companies in 2011 (“The Short Life of Online Sales Leads”). Firms that contacted a lead within an hour were about seven times as likely to qualify it as firms that waited even one hour longer. The same audit found the average first response took 42 hours, and 23% of companies never responded at all.",
        "An earlier study, the Lead Response Management study led by James Oldroyd (2007, data from more than 15,000 leads), looked at minutes rather than hours. Its summary: the odds of contacting a lead drop 100 times when you call at 30 minutes instead of 5, and the odds of qualifying the lead drop 21 times.",
        "Both studies are older and based on US data, and the second was run with a sales software company rather than peer-reviewed. Treat the exact multipliers with care. The direction is consistent, though: the sooner you call, the more leads you reach and qualify.",
      ]],
      ["Why most businesses are slow", [
        "It is rarely laziness. Leads arrive when nobody is free:",
      ], [
        "The founder is in a client meeting or on a call.",
        "Leads come in at night and at weekends, when ads keep running but the team is offline.",
        "Leads sit in a spreadsheet, an inbox or a portal dashboard that nobody checks until the evening.",
        "The team calls the newest leads first and older ones go cold.",
      ]],
      ["How to reach every lead within 5 minutes", [
        "You need three things: the lead must arrive somewhere instantly, something must call it immediately, and the result must be recorded where your team works.",
      ], [
        "Send every source to one place: website forms, ad leads and sheets should all land in one CRM, not in five inboxes.",
        "Call automatically: a person cannot be on standby 24 hours a day; an AI voice agent can call the moment the lead arrives.",
        "Ask the same qualifying questions every time, so you can compare leads (budget, timeline, need, decision-maker).",
        "Hand over the hot leads with a summary, so a person picks up the conversation with context.",
        "Retry the ones who did not answer, at a different time of day.",
      ]],
      ["How SalesMars does it", [
        "SalesMars calls every new lead from your ads, website forms and Google Sheets within minutes, in your business’s name, day or night. The AI voice agent asks your qualifying questions and records a summary, transcript, score and category (hot, warm, cold or junk) on the lead. Hot leads land in your pipeline with the call summary, and follow-ups are planned for the rest.",
        "You can measure what slow replies cost you with the lead loss calculator, or be the lead yourself with a live demo call.",
      ]],
    ],
    faqs: [
      ["What is a good lead response time?", "Within 5 minutes for inbound leads that asked to be contacted. The Lead Response Management study found contact and qualification rates fall sharply between 5 and 30 minutes."],
      ["Does an auto-reply email count?", "No. An auto-reply confirms you received the form but does not start a conversation or qualify the lead. Speed to lead is about the first real conversation."],
      ["How can a small team answer leads at night?", "With an AI voice agent that calls each new lead as it arrives and records the result, so your team starts the day with qualified leads instead of a list to call."],
    ],
    sources: [
      ["Oldroyd, McElheran and Elkington, “The Short Life of Online Sales Leads”, Harvard Business Review, March 2011", "https://hbr.org/2011/03/the-short-life-of-online-sales-leads"],
      ["Oldroyd, Lead Response Management Study (2007), summary PDF", "https://www.mortech.com/hs-fs/hub/25649/file-13535879-pdf/docs/mit_study.pdf"],
    ],
    related: ["ai-lead-qualification", "ways-to-answer-new-leads"],
  },
  {
    slug: "ai-lead-qualification",
    nav: "AI lead qualification",
    title: "How to qualify leads with an AI voice agent · SalesMars",
    description: "A step-by-step guide to AI lead qualification: which questions to ask, how to write the call, how to score leads hot, warm, cold or junk, and what to check before going live.",
    h1: ["How to qualify leads", "with an AI voice agent."],
    lead: "An AI voice agent can call every new lead, ask your qualifying questions and sort the hot ones from the rest, so your team only talks to buyers. This guide shows how to set it up well.",
    minutes: 6,
    sections: [
      ["What AI lead qualification is", [
        "AI lead qualification means an AI voice agent phones each new lead, holds a short, natural conversation, asks the questions you would ask, and records the answers. The result is a score and a category on each lead, plus a summary your team can read in seconds.",
        "It does not replace your salespeople. It does the first call, every time and immediately, so people spend their time on leads that are ready to buy.",
      ]],
      ["Step 1: choose 4 to 6 questions", [
        "Short calls get finished. Pick the few answers that decide whether a lead is worth your team’s time. A common starting point is BANT:",
      ], [
        "Need: what problem are they trying to solve, and why now?",
        "Budget: have they set aside money for it, roughly how much?",
        "Timeline: when do they want to start or buy?",
        "Authority: are they the person who decides, or who else is involved?",
        "One question specific to your business, such as location for real estate or lead volume for an agency client.",
      ]],
      ["Step 2: write the call like a person would", [
        "The agent should introduce itself in your business’s name, say why it is calling (“you asked about … on our website”), and ask permission to ask a few quick questions. Keep each question to one sentence, and let the lead talk.",
        "Give the agent facts about your business (what you sell, prices if you share them, locations, what happens next) so it can answer simple questions instead of dodging them. In SalesMars this lives in the Business Brain, which the agent reads before each call.",
      ]],
      ["Step 3: define hot, warm, cold and junk", [
        "Write down what each category means for you before the first call, for example:",
      ], [
        "Hot: has the need, the budget and wants to start within a month. Hand to a person today.",
        "Warm: real interest but a later timeline or an unclear budget. Follow up on a schedule.",
        "Cold: no current need or no budget. Keep in the CRM for later campaigns.",
        "Junk: wrong number, spam or someone who never made the enquiry.",
      ]],
      ["Step 4: decide what happens after the call", [
        "Qualification is only useful if something happens next. Decide who gets hot leads and how fast, whether the agent should offer a meeting slot, and how warm leads are followed up. SalesMars can book a meeting when a lead asks for one on the call, and plans follow-ups for the rest in the daily plan, which you approve.",
      ]],
      ["Step 5: test before going live", [
        "Call yourself and a few colleagues first. Listen to the recordings and read the summaries. Check that the agent says your business name correctly, handles “call me later”, and stops politely when someone is not interested. Then switch on calls for new leads only, and review the first week of summaries.",
      ]],
      ["Calling rules", [
        "Only call people who asked to be contacted, such as leads who filled in your form or ad, and say who you are at the start. In India, commercial calls are covered by TRAI’s commercial communication rules (TCCCPR), which set number series and Do Not Disturb preferences for promotional calls. Ask your phone provider which rules apply to the calls you make.",
      ]],
    ],
    faqs: [
      ["How long should an AI qualification call be?", "Usually 2 to 3 minutes. Four to six short questions are enough to sort hot, warm, cold and junk leads."],
      ["Will leads know they are talking to an AI?", "Be open about it if asked. Most leads care that someone called quickly and answered their questions."],
      ["What does an AI qualification call cost in India?", "With SalesMars on Sarvam and Plivo, a 2-minute call costs about ₹6.76 to ₹7.76 at the providers’ list prices, before GST. See the pricing page for details."],
    ],
    sources: [
      ["TRAI press release on the 2025 amendment to the commercial communication rules (TCCCPR)", "https://cms.trai.gov.in/sites/default/files/2025-02/PR_No.11of2025.pdf"],
      ["SalesMars pricing: what a call costs at the voice providers", "https://salesmars.si/pricing"],
    ],
    related: ["speed-to-lead", "real-estate-lead-qualification"],
  },
  {
    slug: "ai-sdr-vs-sales-rep-india",
    nav: "AI SDR vs sales rep (India)",
    title: "AI SDR vs hiring a sales rep in India: cost and what each does · SalesMars",
    description: "What an inside sales executive costs in India, what an AI SDR costs per lead, and which work each does best. A plain comparison with sources.",
    h1: ["AI SDR vs hiring a sales rep in India.", "What each costs, and what each does best."],
    lead: "Founders often ask whether to hire an inside sales executive or use an AI SDR to call new leads. The honest answer is that they do different jobs. Here are the costs and where each fits.",
    minutes: 5,
    sections: [
      ["What an inside sales executive costs", [
        "Salary sites put inside sales executive pay in India at roughly ₹1.8 lakh to ₹7.2 lakh a year (AmbitionBox), with Payscale reporting an average base of about ₹4 lakh a year for inside sales account executives. That is roughly ₹15,000 to ₹60,000 a month before incentives, and pay varies a lot by city and company.",
        "On top of salary come hiring time, training, a phone and CRM seat, a manager’s time, and the cost of the role sitting empty when someone leaves.",
        "One person also works one shift. Leads that arrive at 9 pm or on a Sunday wait until the next working morning.",
      ]],
      ["What an AI SDR costs", [
        "An AI SDR is an AI voice agent that makes the first call to every lead. With SalesMars, the Growth plan is ₹5,000 a month (plus 18% GST) for up to 500 leads a month, and the calls are billed by the voice providers at their list prices: about ₹6.76 to ₹7.76 for a 2-minute call in India.",
        "Example: 500 leads a month with one 2-minute call each is about ₹3,400 to ₹3,900 in call charges, so roughly ₹8,400 to ₹8,900 a month in total before GST. Unanswered and busy calls are not charged by Sarvam.",
      ]],
      ["What each does best", [
        "An AI SDR is best at:",
      ], [
        "Calling every lead within minutes, at any hour, including weekends.",
        "Asking the same questions every time and recording the answers.",
        "Handling volume spikes after a campaign launch without hiring.",
      ]],
      ["", [
        "A person is best at:",
      ], [
        "Closing: negotiating, handling objections, building trust over several calls.",
        "Complex or high-value deals where the buyer expects a relationship.",
        "Judgement calls that are not in any script.",
      ]],
      ["The setup that works for most small teams", [
        "Let the AI make the first call to every lead and qualify it, and have your salesperson (or you) spend their day only on hot leads. One person can then handle far more qualified conversations, and no lead waits until morning.",
        "If you have no salesperson yet, start with the AI first call and handle hot leads yourself. Hire when the number of hot leads is more than you can call back the same day.",
      ]],
    ],
    faqs: [
      ["Can an AI SDR replace a sales team?", "No. It replaces the first call and the qualification, not closing. Most teams use it so their people only speak to qualified leads."],
      ["How much does an AI SDR cost in India?", "With SalesMars: ₹5,000 a month plus GST on the Growth plan, plus about ₹3.4 to ₹3.9 per minute in voice charges at the providers’ list prices."],
      ["Does it work for leads at night and on weekends?", "Yes. The AI calls as soon as a lead arrives, whatever the time."],
    ],
    sources: [
      ["AmbitionBox: Inside Sales Executive salary in India", "https://www.ambitionbox.com/profile/inside-sales-executive-salary"],
      ["Payscale: Account Executive, Inside Sales salary in India", "https://www.payscale.com/research/IN/Job=Account_Executive%2C_Inside_Sales/Salary"],
      ["Sarvam voice agent pricing", "https://www.sarvam.ai/products/voice-agents/pricing"],
      ["Plivo voice pricing, India", "https://www.plivo.com/voice/pricing/in/"],
      ["SalesMars pricing", "https://salesmars.si/pricing"],
    ],
    related: ["speed-to-lead", "ways-to-answer-new-leads"],
  },
  {
    slug: "real-estate-lead-qualification",
    nav: "Real estate leads",
    title: "How to qualify real estate leads from portals and ads · SalesMars",
    description: "Questions to ask property buyers, how fast to call portal and ad enquiries, how to book site visits, and how to stop leads going cold. A guide for real estate teams in India.",
    h1: ["How to qualify real estate leads", "from portals and ads."],
    lead: "Property enquiries from portals and ads go cold fast, because the same buyer often enquires with several brokers and builders in the same hour. The team that calls first, asks the right questions and books a site visit usually wins.",
    minutes: 5,
    sections: [
      ["Why real estate leads go cold so fast", [
        "A buyer browsing property listings enquires on several projects at once. The first caller gets their attention; the fifth caller gets “I’ve already spoken to someone”. Many enquiries also come in during the evening and at weekends, when site teams are busy or offline.",
      ]],
      ["The questions that matter", [
        "Keep the first call short. These answers tell you whether to push for a site visit:",
      ], [
        "Budget range, and whether they need a home loan.",
        "Preferred location or micro-market.",
        "Configuration: 1, 2, 3 BHK, plot or commercial.",
        "Timeline: ready to move, or happy with under-construction?",
        "Purpose: to live in or as an investment.",
        "Who else decides (spouse, family).",
      ]],
      ["What to do with each answer", [
        "If budget, location and timeline fit a project you have, offer a site visit on the call and book a slot. If one of them does not fit, note it and suggest an alternative project instead of dropping the lead. If they are only browsing, move them to a slower follow-up and send project details on WhatsApp.",
      ]],
      ["Getting portal and ad leads in quickly", [
        "Leads only get called fast if they reach your CRM fast. Facebook and Instagram lead ads can flow into SalesMars through a Google Sheet within seconds, and website and landing page forms post straight in. For portal leads, use whatever export or forwarding your portal offers into a sheet, or add them to the CRM; check what your portal’s plan includes.",
      ]],
      ["After the call", [
        "Send a short WhatsApp with the project name, location pin and visit time right after booking. SalesMars opens WhatsApp with the lead’s number and your message ready to send. Remind the buyer the day before the visit, and record the visit outcome so follow-ups are planned for buyers who need a second visit or a family visit.",
      ]],
      ["How SalesMars helps real estate teams", [
        "SalesMars calls every new enquiry within minutes, asks about budget, location and timeline, records a summary and category on the lead, and books site visits into your team’s calendar. Listings, visits, offers and closing are tracked in one pipeline.",
      ]],
    ],
    faqs: [
      ["How fast should I call a property enquiry?", "Within minutes. Buyers usually enquire on several projects at once, and the first team to call has the best chance of a site visit."],
      ["What should I ask a property buyer on the first call?", "Budget and home loan need, location, configuration, timeline, purpose (live or invest) and who else decides."],
      ["Does SalesMars connect directly to property portals?", "Not directly. Lead ads come in through Google Sheets and website forms post straight in; portal leads can come in through a sheet or be added to the CRM."],
    ],
    sources: [["SalesMars for real estate teams", "https://salesmars.si/real-estate"]],
    related: ["ai-lead-qualification", "lead-follow-up-agencies-consultants"],
  },
  {
    slug: "lead-follow-up-agencies-consultants",
    nav: "Follow-up for agencies",
    title: "Lead follow-up for agencies and consultants: a cadence and templates · SalesMars",
    description: "A simple follow-up cadence for agency and consulting enquiries, with call, email and WhatsApp templates you can copy, and how to keep it going while you deliver client work.",
    h1: ["Lead follow-up for agencies and consultants.", "A cadence and templates you can copy."],
    lead: "Agency founders and consultants lose most enquiries not to competitors but to silence: a busy week of client work, and the prospect goes quiet. A written cadence and a few templates fix most of it.",
    minutes: 6,
    sections: [
      ["Why follow-up slips", [
        "Client work always feels more urgent than a prospect who has not replied. Follow-ups live in your head, in WhatsApp and in notes, and nobody sees which prospect has been waiting for a week.",
      ]],
      ["A simple cadence", [
        "Adjust the days to your sales cycle, but write it down so it happens every time:",
      ], [
        "Within 5 minutes: call. Ask about the project, budget and timeline; offer a discovery call.",
        "Same day: email a short recap and your booking link.",
        "Day 2: if no answer, call again at a different time of day, then send a WhatsApp.",
        "Day 5: email something useful, such as a relevant case study or a short idea for their project.",
        "Day 10: a direct question: “Should I keep this open, or is now not the right time?”",
        "Day 30: check in once more, then move them to a quarterly newsletter or campaign list.",
      ]],
      ["Templates", [
        "Recap email after the first call: “Hi {name}, thanks for the quick chat about {project}. As I understood it, you want {goal} by {timeline}, with a budget around {budget}. Here is a 30-minute slot to go through how we would approach it: {booking link}.”",
        "WhatsApp when they did not answer: “Hi {name}, this is {you} from {agency}. You asked about {service} on our website. Is now a good time for a 5-minute call, or shall I call later today?”",
        "Day 10 email: “Hi {name}, I don’t want to fill your inbox. Should I keep your {project} enquiry open, or is now not the right time? Either answer is fine.”",
      ]],
      ["Qualify before you send a proposal", [
        "Proposals take hours. Before writing one, make sure you know the budget range, the decision-maker and the deadline. If any of the three is missing, ask on a call first. It is fine to say no to projects that do not fit.",
      ]],
      ["Keeping it going while you deliver client work", [
        "SalesMars calls every new enquiry within minutes, qualifies it, and builds a daily plan of follow-ups (calls and emails) for every lead at every stage. Important emails wait for your one-tap approval, and WhatsApp messages open ready to send from the lead’s record. When a lead asks for a meeting on a call, it books a free slot in your calendar.",
      ]],
    ],
    faqs: [
      ["How many times should I follow up with a prospect?", "Five or six touches over about a month, across call, email and WhatsApp, then move them to a slower list. Always end with a clear yes-or-no question."],
      ["Should I follow up on WhatsApp?", "Yes, especially in India and the Middle East, where many prospects prefer it. Keep messages short and say who you are."],
      ["When should I stop following up?", "When they say no, or after the last touch in your cadence with no reply. Keep them in your CRM for future campaigns."],
    ],
    sources: [["SalesMars for agencies", "https://salesmars.si/agencies"], ["SalesMars for consultants", "https://salesmars.si/consultants"]],
    related: ["speed-to-lead", "ways-to-answer-new-leads"],
  },
  {
    slug: "ways-to-answer-new-leads",
    nav: "Ways to answer leads",
    title: "5 ways to answer new leads fast, compared · SalesMars",
    description: "Founder calls, a sales hire, auto-replies, an outsourced call centre or an AI voice agent: how each handles speed, cost, nights and weekends, and qualification.",
    h1: ["5 ways to answer new leads fast,", "compared honestly."],
    lead: "Every business with inbound leads has to decide who makes the first call, and how quickly. Here are the five common options, with what each is good and bad at.",
    minutes: 5,
    sections: [
      ["1. The founder calls every lead", [
        "Good: the person who knows the business best speaks to every lead, and it costs nothing extra.",
        "Bad: leads wait whenever you are in a meeting, travelling or asleep. It stops scaling the moment a campaign works.",
      ]],
      ["2. Hire an inside sales executive", [
        "Good: a person who can qualify and also close, and who builds relationships over time.",
        "Bad: one shift a day, a monthly salary whatever the lead volume, hiring and training time, and a gap when they leave. See the AI SDR vs sales rep guide for the costs in India.",
      ]],
      ["3. Auto-reply email or WhatsApp", [
        "Good: instant, cheap and easy to set up.",
        "Bad: it is not a conversation. The lead is acknowledged but not qualified, and you still have to call later.",
      ]],
      ["4. An outsourced call centre", [
        "Good: longer hours and capacity for volume.",
        "Bad: callers do not know your business, scripts are rigid, and leads are usually called in batches rather than within minutes. You pay per seat or per hour.",
      ]],
      ["5. An AI voice agent", [
        "Good: calls every lead within minutes, any hour, asks the same questions every time, records a summary and score, and costs per minute of calling.",
        "Bad: it does not close complex deals, it needs good business information to answer questions well, and some leads prefer a person. Hand hot leads to a human quickly.",
      ]],
      ["Which to choose", [
        "Most small teams get the best result from a mix: an AI voice agent for the first call and qualification of every lead, and a person (founder or salesperson) for hot leads and closing. Auto-replies are a useful extra, not a replacement for a call.",
        "SalesMars works this way: it calls and qualifies every new lead within minutes, follows up on a plan you approve, and hands your team the hot leads with a call summary.",
      ]],
    ],
    faqs: [
      ["What is the cheapest way to respond to leads fast?", "An auto-reply is cheapest but does not qualify. An AI voice agent is usually the cheapest way to actually speak to every lead within minutes."],
      ["Is an AI voice agent better than a call centre?", "For speed and consistency, usually yes: it calls each lead the moment it arrives and asks the same questions every time. A call centre can handle broader conversations."],
      ["Do I still need salespeople with an AI voice agent?", "Yes, for closing. The AI makes the first call so your salespeople spend their time on qualified leads."],
    ],
    sources: [["Speed to lead research (HBR 2011, Lead Response Management 2007)", "https://salesmars.si/guides/speed-to-lead"]],
    related: ["ai-sdr-vs-sales-rep-india", "ai-lead-qualification"],
  },
];
