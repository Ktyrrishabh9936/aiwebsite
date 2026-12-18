/**
 * After the build: one HTML file per public site page, with that page's own title, description,
 * canonical address and share tags. Crawlers that do not run JavaScript (social previews, AI
 * assistants) read these; the React app then loads as usual. Texts match useMeta in src/site.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SITE = (process.env.REACT_APP_SITE_URL || "https://salesmars.si").replace(/\/+$/, "");
const BUILD = path.join(__dirname, "..", "build");
const PAGES = [
  ["calculator", "Lead loss calculator · SalesMars", "See how much revenue you lose each month when leads wait more than 5 minutes for a reply."],
  ["privacy", "Privacy policy · SalesMars", "How SalesMars collects, uses and protects personal data on this website and in the live demo."],
  ["terms", "Terms of service · SalesMars", "The terms for using the SalesMars website, free trial and paid plans."],
  ["data-policy", "Data policy · SalesMars", "How SalesMars handles lead data, call recordings and AI processing for customers."],
];

const escape = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function pageHtml(base, route, title, description) {
  const url = `${SITE}/${route}`;
  const set = (html, pattern, value) => {
    if (!pattern.test(html)) throw new Error(`seo-pages: ${pattern} not found in index.html`);
    return html.replace(pattern, value);
  };
  let html = base;
  html = set(html, /<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`);
  html = set(html, /(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${escape(description)}$2`);
  html = set(html, /(<meta property="og:title" content=")[^"]*(")/, `$1${escape(title)}$2`);
  html = set(html, /(<meta\s+property="og:description"\s+content=")[^"]*(")/, `$1${escape(description)}$2`);
  html = set(html, /(<meta property="og:url" content=")[^"]*(")/, `$1${url}$2`);
  html = set(html, /(<meta name="twitter:title" content=")[^"]*(")/, `$1${escape(title)}$2`);
  html = set(html, /(<meta\s+name="twitter:description"\s+content=")[^"]*(")/, `$1${escape(description)}$2`);
  html = set(html, /(<link rel="canonical" href=")[^"]*(")/, `$1${url}$2`);
  return html;
}

/** Load one of the site's plain data modules (content, pricing, company) without a bundler: same texts the page shows. */
function siteData(file) {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "site", "lib", file), "utf8")
    .replace(/^import .*$/gm, "").replace(/^export (const|function) /gm, "$1 ");
  const names = [...src.matchAll(/^(?:const|function) (\w+)/gm)].map((m) => m[1]);
  const box = {};
  vm.runInNewContext(`${src}\n;__out = { ${names.join(", ")} };`, box);
  return box.__out;
}

/** Structured data for search engines and AI assistants. The FAQ and product entries are for the home page only. */
function jsonLd(home, page) {
  const { FAQS, DESCRIPTION } = siteData("content.js");
  const { COMPANY } = siteData("company.js");
  const { REGIONS } = siteData("pricing.js");
  const org = {
    "@type": "Organization", "@id": `${SITE}/#org`, name: COMPANY.brand, legalName: COMPANY.legalName, url: `${SITE}/`,
    logo: `${SITE}/site/logo.png`, email: COMPANY.email, telephone: COMPANY.phone,
    address: { "@type": "PostalAddress", streetAddress: "7th Avenue, Gaur City 1", addressLocality: "Greater Noida West", addressRegion: "Uttar Pradesh", addressCountry: "IN" },
    parentOrganization: { "@type": "Organization", name: COMPANY.tradeName, legalName: COMPANY.legalName, url: COMPANY.parentUrl },
  };
  // Official profiles (LinkedIn, Product Hunt, G2, Crunchbase...): tells Google and AI assistants these are all the same SalesMars.
  if (COMPANY.profiles.length) org.sameAs = COMPANY.profiles;
  const graph = [org, { "@type": "WebSite", "@id": `${SITE}/#website`, url: `${SITE}/`, name: COMPANY.brand, publisher: { "@id": `${SITE}/#org` }, inLanguage: "en" }];
  if (home) {
    const us = REGIONS.US, num = (v) => v.replace(/[^0-9.]/g, "");
    graph.push({
      "@type": "SoftwareApplication", name: COMPANY.brand, url: `${SITE}/`, description: DESCRIPTION,
      applicationCategory: "BusinessApplication", operatingSystem: "Web, Android, iOS", publisher: { "@id": `${SITE}/#org` },
      offers: [["Free", us.free], ["Growth", us.growth], ["Growth Pro", us.growthPro]].map(([name, price]) => ({ "@type": "Offer", name, price: num(price), priceCurrency: "USD" })),
    });
    graph.push({ "@type": "FAQPage", mainEntity: FAQS.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  }
  if (page) {
    const url = `${SITE}/${page.route}`;
    graph.push({ "@type": "WebPage", "@id": `${url}#page`, url, name: page.title, description: page.description, isPartOf: { "@id": `${SITE}/#website` }, about: { "@id": `${SITE}/#org` }, inLanguage: page.route === "india" ? "en-IN" : "en" });
    const guide = guideFor(page.route);
    const crumbs = [[COMPANY.brand, `${SITE}/`], ...(guide ? [["Guides", `${SITE}/guides`]] : []), [page.title.split(" · ")[0], url]];
    graph.push({ "@type": "BreadcrumbList", itemListElement: crumbs.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });
    if (guide) {
      const { GUIDES_CHECKED } = siteData("guides.js");
      const day = new Date(`${GUIDES_CHECKED} UTC`).toISOString().slice(0, 10);
      graph.push({
        "@type": "Article", "@id": `${url}#article`, headline: guide.h1.join(" "), description: guide.description, url, mainEntityOfPage: { "@id": `${url}#page` },
        datePublished: day, dateModified: day, inLanguage: "en", image: `${SITE}/site/og-image.png`,
        author: { "@type": "Organization", "@id": `${SITE}/#org`, name: `${COMPANY.brand} team` }, publisher: { "@id": `${SITE}/#org` },
        citation: guide.sources.map(([, href]) => href),
      });
      graph.push({ "@type": "FAQPage", mainEntity: guide.faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
    }
  }
  const tag = (g, attr = "") => `<script type="application/ld+json"${attr}>${JSON.stringify({ "@context": "https://schema.org", "@graph": g }).replace(/</g, "\\u003c")}</script>`;
  // Product and FAQ entries carry data-home so the shell can drop them on app routes (login, signup, app).
  return home ? tag(graph.slice(0, 2)) + tag(graph.slice(2), " data-home") : tag(graph);
}

/**
 * The home page's words as plain HTML inside #root, for crawlers that do not run JavaScript (AI assistants, social previews).
 * People never see it: it sits off screen and React replaces it on load. Every line here is on the page itself.
 */
function homeText() {
  const { FAQS, HERO_LINE, DESCRIPTION } = siteData("content.js");
  const e = escape;
  const sections = [
    ["Watch SalesMars work a lead from start to finish.", []],
    ["More deals from the leads you already have, and hours back every week.", ["SalesMars doesn’t just track your leads. It understands your business, builds your sales strategy, drives execution, and keeps your pipeline moving, even when you’re not watching."]],
    ["You don’t have a lead problem. You have a response-time problem.", ["Leads arrive when you’re busy: in a client meeting, on a call, or asleep.", "Follow-ups slip through: WhatsApp messages, spreadsheets and scattered notes.", "You can’t see where deals stall."]],
    ["How much do slow replies cost you?", ["Leads called within 5 minutes are far more likely to qualify. The lead loss calculator shows what waiting costs each month."]],
    ["From new lead to qualified in minutes.", ["A lead comes in from your ads, website form or sheet.", "The AI calls within minutes, in your business’s name, day or night.", "It asks your questions: budget, timeline, need, decision-maker.", "You get the hot ones: qualified leads land in your pipeline with a call summary."]],
    ["Be the lead. Watch SalesMars close you.", ["Enter your details and follow one lead from enquiry to closed deal, live in the SalesMars app."]],
    ["Build a sales team that runs the pipeline.", ["An AI Manager learns your business, builds the strategy, plans every day and asks for your approval before anything important goes out.", "A qualification agent calls and qualifies every new lead. A follow-up agent follows up at every stage. An insights agent spots bottlenecks and reports."]],
    ["Founders whose time is worth more than chasing leads.", ["For consultants, agencies, AI-native startups and real estate teams."]],
    ["Everything you need to close more deals.", ["AI voice agents, chat-driven CRM, industry workflows, pipeline intelligence, mobile access, integrations, qualification rules and an analytics dashboard."]],
    ["Start free. Grow when it works.", ["Free: a free trial with 5 AI calls, then keep your CRM and AI Manager free. Growth and Growth Pro: your own voice agent, more team members and leads. Custom: as many workspaces and leads as you need."]],
  ];
  const body = [
    `<h1>${e(HERO_LINE)}</h1>`, `<p>${e(DESCRIPTION)}</p>`,
    `<p><a href="/register?plan=free">Start free: 5 AI calls included</a> · <a href="#live-demo">Get a demo call now</a></p>`,
    ...sections.map(([h, ps]) => `<section><h2>${e(h)}</h2>${ps.map((p) => `<p>${e(p)}</p>`).join("")}</section>`),
    `<section><h2>Questions, answered.</h2>${FAQS.map(([q, a]) => `<h3>${e(q)}</h3><p>${e(a)}</p>`).join("")}</section>`,
    pageLinks(),
  ].join("");
  return `<div id="seo-home" style="position:absolute;left:-10000px;top:0;width:1px;height:1px;overflow:hidden">${body}</div>`;
}

/** Links every pre-rendered page carries, so crawlers can reach all of them. */
function pageLinks() {
  const { AUDIENCE_PAGES } = siteData("pages.js");
  return `<nav><a href="/">Home</a> · ${AUDIENCE_PAGES.map((p) => `<a href="/${p.slug}">${escape(p.nav)}</a>`).join(" · ")} · <a href="/pricing">Pricing</a> · <a href="/about">About</a> · <a href="/guides">Guides</a> · <a href="/calculator">Lead loss calculator</a></nav>`;
}

/** Pre-rendered text for the other site pages (same words the page shows), placed in #root and replaced by React on load. */
function pageText(route) {
  const { AUDIENCE_PAGES, PRICING_PAGE, ABOUT_PAGE, CALL_COSTS } = siteData("pages.js");
  const { COMPANY } = siteData("company.js");
  const { FAQS } = siteData("content.js");
  const e = escape;
  const faq = `<section><h2>Questions, answered.</h2>${FAQS.map(([q, a]) => `<h3>${e(q)}</h3><p>${e(a)}</p>`).join("")}</section>`;
  const steps = "<section><h2>From new lead to qualified in minutes.</h2><p>A lead comes in from your ads, website form or sheet. The AI calls within minutes. It asks your questions. You get the hot ones, with a call summary.</p></section>";
  let body = "";
  const audience = AUDIENCE_PAGES.find((p) => p.slug === route);
  if (audience) {
    body = `<h1>${e(audience.h1.join(" "))}</h1><p>${e(audience.lead)}</p>${audience.points.map(([t, d]) => `<h2>${e(t)}</h2><p>${e(d)}</p>`).join("")}${steps}${faq}`;
  } else if (route === "pricing") {
    body = `<h1>${e(PRICING_PAGE.h1.join(" "))}</h1><p>${e(PRICING_PAGE.lead)}</p>${planText()}<section><h2>What a call costs at the voice providers.</h2>${CALL_COSTS.rows.map(([n, p, t]) => `<h3>${e(n)}: ${e(p)}</h3><p>${e(t)}</p>`).join("")}<p>${e(CALL_COSTS.example)} Prices checked on ${e(CALL_COSTS.checked)}; GST extra.</p></section>${faq}`;
  } else if (route === "about") {
    body = `<h1>${e(ABOUT_PAGE.h1.join(" "))}</h1><p>${e(ABOUT_PAGE.lead)}</p>${ABOUT_PAGE.points.map(([t, d]) => `<h2>${e(t)}</h2><p>${e(d)}</p>`).join("")}<h2>Talk to the team</h2><p>${e(COMPANY.tradeName)}, a brand of ${e(COMPANY.legalName)}. Office: ${e(COMPANY.operationalAddress)}. SalesMars support: ${e(COMPANY.email)}. Phone: ${e(COMPANY.phone)}.</p>`;
  } else if (route === "guides") {
    const { GUIDES, GUIDES_PAGE } = siteData("guides.js");
    body = `<h1>${e(GUIDES_PAGE.h1.join(" "))}</h1><p>${e(GUIDES_PAGE.lead)}</p><ul>${GUIDES.map((g) => `<li><a href="/guides/${g.slug}">${e(g.h1.join(" "))}</a>: ${e(g.description)}</li>`).join("")}</ul>`;
  } else if (guideFor(route)) {
    const g = guideFor(route);
    const { GUIDES_CHECKED } = siteData("guides.js");
    const sections = g.sections.map(([h, ps, list]) => `<section>${h ? `<h2>${e(h)}</h2>` : ""}${ps.map((p) => `<p>${e(p)}</p>`).join("")}${list ? `<ul>${list.map((li) => `<li>${e(li)}</li>`).join("")}</ul>` : ""}</section>`).join("");
    const faqs = `<section><h2>Questions, answered.</h2>${g.faqs.map(([q, a]) => `<h3>${e(q)}</h3><p>${e(a)}</p>`).join("")}</section>`;
    const sources = `<section><h2>Sources</h2><ol>${g.sources.map(([label, href]) => `<li><a href="${e(href)}">${e(label)}</a></li>`).join("")}</ol><p>Checked on ${e(GUIDES_CHECKED)}.</p></section>`;
    body = `<h1>${e(g.h1.join(" "))}</h1><p>${e(g.lead)}</p><p>By the SalesMars team · Updated ${e(GUIDES_CHECKED)}</p>${sections}${faqs}${sources}`;
  } else if (route === "calculator") {
    body = "<h1>How much do slow replies cost you?</h1><p>Leads called within 5 minutes are far more likely to qualify. Put in your numbers to see what waiting costs each month.</p>";
  } else {
    return "";
  }
  return `<div style="position:absolute;left:-10000px;top:0;width:1px;height:1px;overflow:hidden">${body}${pageLinks()}</div>`;
}

/** The plans with their prices (same data and wording as the pricing section), in US dollars and Indian rupees. */
function planText() {
  const { REGIONS } = siteData("pricing.js");
  const { US, IN } = REGIONS;
  const plans = [
    ["Free", `${US.free}`, "Start with a free trial: 5 AI calls on us. Then keep your CRM and AI Manager free."],
    ["Growth", `${US.growth}/month (India: ${IN.growth}/month ${IN.taxNote})`, "Qualification within 5 minutes, AI chat, your own voice agent, 3 team members, 500 leads a month."],
    ["Growth Pro", `${US.growthPro}/month (India: ${IN.growthPro}/month ${IN.taxNote})`, "Sales Superintelligence Pipelines, an AI Manager that runs your pipeline, custom automations, conversion assistance, 7 members, 900 leads."],
    ["Custom", "quote", "As many workspaces and leads as you need, custom integrations and dedicated support."],
  ];
  return `<section><h2>Plans</h2>${plans.map(([n, p, t]) => `<h3>${escape(n)}: ${escape(p)}</h3><p>${escape(t)}</p>`).join("")}<p>Prices are also shown in pounds and UAE dirhams for those regions.</p></section>`;
}

/** English for everyone at /, English for India at /india. */
function hreflang() {
  return `<link rel="alternate" hreflang="en" href="${SITE}/" /><link rel="alternate" hreflang="en-IN" href="${SITE}/india" /><link rel="alternate" hreflang="x-default" href="${SITE}/" />`;
}

/** Every public page with today's build date. Login, signup and the app are not listed. */
function sitemap(routes) {
  const day = new Date().toISOString().slice(0, 10);
  const pri = { "": "1.0", pricing: "0.9", calculator: "0.7", privacy: "0.3", terms: "0.3", "data-policy": "0.3" };
  const urls = ["", ...routes].map((r) => `  <url><loc>${SITE}/${r}</loc><lastmod>${day}</lastmod><priority>${pri[r] ?? "0.8"}</priority></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** Search Console / Bing Webmaster ownership tags, only when the build sets them (not needed if verified by DNS). */
function verification() {
  const tags = [["google-site-verification", process.env.REACT_APP_GOOGLE_SITE_VERIFICATION], ["msvalidate.01", process.env.REACT_APP_BING_SITE_VERIFICATION]];
  return tags.filter(([, v]) => v).map(([n, v]) => `<meta name="${n}" content="${escape(v.trim())}" />`).join("");
}

/** Home (build/index.html, also the shell for app routes): crawlable text and full structured data. */
function homeHtml(base) {
  if (!base.includes('<div id="root"></div>')) throw new Error("seo-pages: empty #root not found in index.html");
  // Vercel serves this same file for app routes; there the home-only text and entries remove themselves before anything renders.
  const onlyHome = `<script>if(location.pathname!=="/"){var h=document.getElementById("seo-home");if(h)h.remove();document.querySelectorAll("script[data-home]").forEach(function(n){n.remove()})}</script>`;
  return base.replace("</head>", `${verification()}${jsonLd(true)}${hreflang()}</head>`).replace('<div id="root"></div>', `<div id="root">${homeText()}</div>${onlyHome}`);
}

/** HTML from the pre-rendered texts as plain text, one block per page. */
function plain(html) {
  return html.replace(/<nav>.*?<\/nav>/g, "").replace(/<h[1-3]>/g, "\n## ").replace(/<\/(h[1-3]|p|section)>/g, "\n").replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/\n{3,}/g, "\n\n").trim();
}

/** llms.txt (the summary) followed by the full text of every public page, for AI assistants that read one file. */
function llmsFull(pages) {
  const intro = fs.readFileSync(path.join(__dirname, "..", "public", "llms.txt"), "utf8").trim();
  const blocks = [["", "SalesMars home", homeText()], ...pages.map(([r, t]) => [r, t, pageText(r)])].filter(([, , h]) => h)
    .map(([r, t, h]) => `# ${t}\nURL: ${SITE}/${r}\n\n${plain(h)}`);
  return `${intro}\n\n---\n\n${blocks.join("\n\n---\n\n")}\n`;
}

/** /guides and one page per guide. */
function guidePages() {
  const { GUIDES, GUIDES_PAGE } = siteData("guides.js");
  return [["guides", GUIDES_PAGE.title, GUIDES_PAGE.description], ...GUIDES.map((g) => [`guides/${g.slug}`, g.title, g.description])];
}

/** The guide for a route such as "guides/speed-to-lead", or undefined. */
function guideFor(route) {
  if (!route || !route.startsWith("guides/")) return undefined;
  return siteData("guides.js").GUIDES.find((g) => `guides/${g.slug}` === route);
}

/** All pre-rendered routes: the fixed pages above plus the audience pages and /pricing from src/site/lib/pages.js. */
function allPages() {
  const { AUDIENCE_PAGES, PRICING_PAGE, ABOUT_PAGE } = siteData("pages.js");
  return [...AUDIENCE_PAGES.map((p) => [p.slug, p.title, p.description]), ["pricing", PRICING_PAGE.title, PRICING_PAGE.description], ["about", ABOUT_PAGE.title, ABOUT_PAGE.description], ...guidePages(), ...PAGES];
}

function subpageHtml(base, route, title, description) {
  const extra = jsonLd(false, { route, title, description }) + (route === "india" ? hreflang() : "");
  return pageHtml(base, route, title, description).replace("</head>", `${extra}</head>`).replace('<div id="root"></div>', `<div id="root">${pageText(route)}</div>`);
}

function main() {
  const base = fs.readFileSync(path.join(BUILD, "index.html"), "utf8");
  const pages = allPages();
  for (const [route, title, description] of pages) {
    fs.mkdirSync(path.join(BUILD, route), { recursive: true });
    fs.writeFileSync(path.join(BUILD, route, "index.html"), subpageHtml(base, route, title, description));
  }
  fs.writeFileSync(path.join(BUILD, "index.html"), homeHtml(base));
  fs.writeFileSync(path.join(BUILD, "sitemap.xml"), sitemap(pages.map(([r]) => r)));
  fs.writeFileSync(path.join(BUILD, "llms-full.txt"), llmsFull(pages));
  console.log(`seo-pages: wrote ${pages.length} pages, the home page text and the sitemap`);
}

if (require.main === module) main();
module.exports = { pageHtml, homeHtml, subpageHtml, jsonLd, siteData, sitemap, allPages, llmsFull, PAGES };
