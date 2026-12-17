// Audience and topic pages (site audit, fixes 2 and 4). Plain data only: the React pages and the build step
// (scripts/seo-pages.js, which pre-renders each page's text for crawlers) both read this file. No imports here.
export const AUDIENCE_PAGES = [
  {
    slug: "agencies",
    nav: "Agencies",
    image: "agencies",
    imageAlt: "An agency founder in a helmet at a conference table with the team working around them",
    title: "AI lead qualification for agency founders · SalesMars",
    description: "You’re on client calls all day. SalesMars calls every new enquiry from your site and ads within 5 minutes, qualifies it and books discovery calls only with prospects who fit.",
    h1: ["You’re on client calls all day.", "SalesMars answers your enquiries in 5 minutes."],
    lead: "An AI sales team for agency founders. It calls every new enquiry from your website and ads, asks your qualifying questions, and books discovery calls only with prospects who have the budget and the need.",
    points: [
      ["Qualified before your calendar", "Every enquiry from your site and ads is called and qualified before it reaches your calendar."],
      ["One pipeline", "Leads, discovery calls, proposals and projects in one place, moved forward by chat."],
      ["Follow-ups sent for you", "No prospect goes quiet while you deliver client work. You approve anything important first."],
    ],
  },
  {
    slug: "real-estate",
    nav: "Real estate",
    image: "real-estate",
    imageAlt: "A real estate agent in a helmet standing with arms crossed in front of a tower project model",
    title: "AI lead qualification for real estate teams · SalesMars",
    description: "Reach buyers while they’re still deciding. SalesMars calls every portal and ad enquiry within 5 minutes, qualifies it on budget, location and timeline, and books site visits.",
    h1: ["Reach buyers while they’re still deciding.", "Every enquiry called in 5 minutes."],
    lead: "Portal and ad enquiries go cold in minutes. SalesMars calls each one, asks about budget, location and timeline, and books site visits straight into your team’s calendar.",
    points: [
      ["Qualified on what matters", "Portal and ad enquiries qualified on budget, location and timeline."],
      ["Site visits booked", "Visits go straight into your team’s calendar, with a short brief on the buyer."],
      ["Deals tracked end to end", "Listings, showings, offers and closing tracked in one pipeline."],
    ],
  },
  {
    slug: "consultants",
    nav: "Consultants",
    image: "consultants",
    imageAlt: "A consultant in a red jacket and helmet at a table, checking a qualified lead on a phone",
    title: "AI lead qualification for consultants · SalesMars",
    description: "Spend your time with clients, not chasing enquiries. SalesMars calls every enquiry within 5 minutes and books discovery calls only with prospects who have the budget and the need.",
    h1: ["Spend your time with clients,", "not chasing enquiries."],
    lead: "SalesMars calls every new enquiry within minutes, even while you’re with a client, asks your questions and books discovery calls only with prospects who fit.",
    points: [
      ["Only the right calls", "Discovery calls booked only with prospects who have the budget and the need."],
      ["Called back in minutes", "Every enquiry called back within minutes, even while you’re with a client."],
      ["A brief before each call", "Their goals, budget and timeline, ready before you speak."],
    ],
  },
  {
    slug: "startups",
    nav: "AI-native startups",
    image: "ai-native",
    imageAlt: "A founder in a helmet at a desk with several monitors and laptops",
    title: "AI sales team for startups · SalesMars",
    description: "Sell like a full sales team before you hire one. SalesMars calls demo requests within minutes, scores leads on fit and intent, and shows calls, meetings and conversion in one view.",
    h1: ["Sell like a full sales team", "before you hire one."],
    lead: "SalesMars calls every demo request within minutes, scores each lead on fit and intent, and gives founders the daily numbers in one view, so you only take the right calls.",
    points: [
      ["Demo requests called in minutes", "Not tomorrow. Day or night, in your startup’s name."],
      ["Scored on fit and intent", "Founders only take the calls worth taking."],
      ["Daily numbers in one view", "Calls, meetings and conversion, with a short morning brief."],
    ],
  },
  {
    slug: "india",
    nav: "India",
    country: "IN",
    image: "consultants",
    imageAlt: "A consultant in a red jacket and helmet at a table, checking a qualified lead on a phone",
    title: "AI lead qualification for Indian founders and SMBs · SalesMars",
    description: "SalesMars calls every new lead within 5 minutes, qualifies it and books meetings, day and night. Plans in rupees with GST, from ₹0. Live demo on your +91 number.",
    h1: ["Every lead called in 5 minutes,", "priced in rupees for Indian businesses."],
    lead: "For founders and SMBs across India: SalesMars calls every new lead from your ads, website or sheet within minutes, asks your questions and books meetings, day and night.",
    points: [
      ["Plans in INR", "Start free. Growth is ₹5,000 a month and Growth Pro ₹15,000 a month, plus 18% GST."],
      ["Set up for India", "The calculator shows rupees and the live demo calls your +91 number."],
      ["Built for Indian teams", "Agencies, real estate teams, consultants and startups."],
    ],
  },
];

export const PRICING_PAGE = {
  title: "Pricing · SalesMars",
  description: "Start free with 5 AI calls. Growth and Growth Pro plans for your own voice agent, more team members and leads. Prices shown in your currency.",
  h1: ["Start free.", "Grow when it works."],
  lead: "Start with 5 AI calls on us, then keep your CRM and AI Manager free. Upgrade when you want SalesMars calling every lead.",
};

// What a call costs at the voice providers (site audit, fix 6). Public list prices read from the providers' own
// pricing pages on 17 December 2026; GST extra. The providers bill these directly, SalesMars adds nothing on top.
export const CALL_COSTS = {
  checked: "17 December 2026",
  rows: [
    ["AI voice agent (Sarvam)", "₹3.00 to ₹3.50 a minute", "Speech recognition, the AI model and the voice are all in this rate. Pay as you go is ₹3.50; prepaid plans go down to ₹3.00. Unanswered and busy calls are free.", "https://www.sarvam.ai/products/voice-agents/pricing"],
    ["Phone line in India (Plivo)", "₹0.38 a minute", "Domestic calls, billed in 30-second pulses. An Indian number is ₹200 a month and needs your company’s incorporation certificate and GST.", "https://www.plivo.com/voice/pricing/in/"],
    ["Phone line in the US (Plivo)", "$0.0115 a minute", "Outbound local calls. A US local number is $0.50 a month.", "https://www.plivo.com/voice/pricing/us/"],
  ],
  example: "Example in India: a 2-minute qualification call costs about ₹6.76 to ₹7.76 (voice agent plus phone line), before GST.",
};

// /about: who makes SalesMars (site audit, trust). Facts only, from company.js and the product itself.
export const ABOUT_PAGE = {
  title: "About SalesMars · AI sales team by Arevei",
  description: "SalesMars is an AI sales team that calls and qualifies every new lead within 5 minutes. Built by Arevei (Shakyawar Mediatech LLP) in Greater Noida, India.",
  h1: ["About SalesMars.", "An AI sales team, built in India."],
  lead: "SalesMars calls every new lead within 5 minutes, asks your qualifying questions and hands you the ones ready to buy, with a call summary. It is made by Arevei, a brand of Shakyawar Mediatech LLP.",
  points: [
    ["What it does", "Calls and qualifies leads from your ads, website forms and sheets, keeps a CRM of every lead, and sends follow-ups. You approve anything important first."],
    ["How calls work", "Calls run on Sarvam AI voice agents and Plivo phone numbers. You can start with 5 free AI calls and connect your own voice agent on a paid plan."],
    ["Who it is for", "Agency founders, real estate teams, consultants and coaches, and AI-native startups that get more enquiries than they can call themselves."],
  ],
};
