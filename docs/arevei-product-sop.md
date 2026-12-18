# Arevei Product SOP

**What this is:** the checklist every Arevei product follows, from the first commit to launch and after. Use it for big products (like SalesMars) and small ones (a tool, an extension, a landing page). Skip a section only when it truly does not apply, and write "N/A" so it is clear it was considered.

**How to use it:** copy the checklist at the end into the product's repo (`docs/launch-checklist.md`) and tick items as they are done. A product goes live only when every launch blocker (marked **[Blocker]**) is ticked.

Owner for each product: the developer building it. Reviewer: the manager, before launch.

---

## 1. Project setup (day 1)

### 1.1 Repository
- [ ] GitHub repo under the company account, named `product-name`.
- [ ] Two branches: `main` (live) and a working branch. Nothing goes live without an explicit OK (see section 12).
- [ ] `.gitignore` covers `.env`, `node_modules`, build folders and local scratch folders. **Secrets are never committed.** [Blocker]
- [ ] `.env.example` lists every environment variable with a comment, no real values.
- [ ] `README.md`: what the product does, how to run it locally, how to deploy, where secrets live.

### 1.2 Versions and dependencies
- [ ] Runtime versions written in the repo (`.nvmrc` or `engines` in package.json for Node; `runtime.txt` for Python).
- [ ] Lock files committed (`package-lock.json`, `requirements.txt` with pinned versions).
- [ ] Only add a dependency when it saves real work; prefer what the other Arevei products already use.
- [ ] Before launch: `npm audit` / `pip-audit` with no high or critical issues left unexplained.

Default stack (use unless the product needs something else):

| Part | Default |
|---|---|
| Web front end | React (Vite or CRA) or plain HTML for small landing pages, Tailwind CSS |
| Back end | Python FastAPI, or Node |
| Hosting | Vercel (front end), AWS Lambda (back end) |
| Database | MongoDB / Postgres, depending on the product |
| Email | SMTP through the product's own domain (section 7) |
| AI model | Claude (latest Sonnet) as default, with a fallback model |

### 1.3 Environments and data
- [ ] Know which database the local setup talks to. If local uses the live database, background jobs are switched off locally (example: SalesMars `DISABLE_BACKGROUND_JOBS=1`). [Blocker]
- [ ] Test data is clearly marked and deleted after testing.

---

## 2. Domain and DNS

- [ ] Domain bought in the company account, auto-renew on, login details stored in the company password manager.
- [ ] One main address: either `domain.com` or `www.domain.com`; the other permanently redirects (308/301) to it.
- [ ] HTTPS everywhere; HTTP redirects to HTTPS.
- [ ] API on a subdomain (`api.domain.com`), app and site on the main domain, unless the product needs otherwise.
- [ ] Old domains or test addresses redirect to the new one (no duplicate copies of the site).

### DNS records to add (all products)

| Record | Purpose |
|---|---|
| A / CNAME | Site and API |
| TXT `google-site-verification=...` | Google Search Console (section 4) |
| TXT SPF | Allows our mail server to send for the domain (section 7) |
| TXT / CNAME DKIM | Signs our emails |
| TXT `_dmarc` | Tells inboxes what to do with fake mail; start with `p=none`, move to `quarantine` after a month of clean reports |
| CAA (optional) | Limits which certificate authorities can issue certificates |

---

## 3. Brand, icons and sharing previews

### 3.1 Brand basics (decide once, reuse everywhere)
- [ ] Product name written the same way everywhere.
- [ ] Logo as **SVG** (web) and **PNG** (emails, app stores, social images).
- [ ] Colours in one file (background, surface, border, text, muted text, primary, success, warning, danger), used by the site, app and emails.
- [ ] One font (for example Inter) with a system-font fallback.
- [ ] Support email, support page, privacy and terms URLs decided.

### 3.2 Icons [Blocker]
- [ ] `favicon.svg` and `favicon-48.png` (48×48).
- [ ] `apple-touch-icon.png` (180×180).
- [ ] PWA / app icons 192×192 and 512×512, plus a maskable 512×512 if it is an installable app.
- [ ] Browser extension: 16, 32, 48 and 128 px icons.
- [ ] `manifest.json` with name, short name, colours and icons.
- [ ] `<meta name="theme-color">` set.

### 3.3 Social sharing preview (Open Graph) [Blocker]
When a link is shared on WhatsApp, LinkedIn, X or Slack, it must show the right title, text and image.

```html
<title>Product: what it does in one line</title>
<meta name="description" content="150–160 characters, plain words" />
<link rel="canonical" href="https://domain.com/page" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Product" />
<meta property="og:title" content="..." />
<meta property="og:description" content="..." />
<meta property="og:url" content="https://domain.com/page" />
<meta property="og:image" content="https://domain.com/og-image.png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="..." />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="..." />
<meta name="twitter:description" content="..." />
<meta name="twitter:image" content="https://domain.com/og-image.png" />
```

- [ ] OG image 1200×630 PNG, product name and one-line promise readable on a phone.
- [ ] **Every page has its own** title, description, canonical and og:url, not one copy for the whole site.
- [ ] Check before launch:
  - LinkedIn Post Inspector: https://www.linkedin.com/post-inspector/
  - Facebook Sharing Debugger: https://developers.facebook.com/tools/debug/
  - Send the link to yourself on WhatsApp.

---

## 4. SEO (Google and Bing)

### 4.1 On the site (developer)
- [ ] Every page: one `<h1>`, a unique `<title>` (under 60 characters) and meta description (under 160).
- [ ] Clean URLs (`/pricing`, `/real-estate`), no IDs or `#` routes for public pages.
- [ ] `robots.txt`: allow public pages, block `/api/`, `/app/`, admin and private pages, and point to the sitemap.
- [ ] `sitemap.xml` with every public page, generated at build time so it never goes stale.
- [ ] Login, sign-up, app, preview and test pages are `noindex`.
- [ ] A real 404 page (not the home page shown for every wrong address).
- [ ] **Single-page apps (React):** the page text must be in the HTML before JavaScript runs (pre-rendering), otherwise many crawlers and AI tools see an empty page. SalesMars does this in `frontend/scripts/seo-pages.js`.
- [ ] Images: compressed (WebP), with `alt` text, width and height set so nothing jumps.
- [ ] Speed: check with PageSpeed Insights (https://pagespeed.web.dev/). Aim for green Core Web Vitals on mobile.
- [ ] Internal links: every public page reachable from the footer or another page.

### 4.2 Keywords
- [ ] Write 10–20 search phrases real buyers use ("AI lead qualification for real estate", "AI SDR India"). Check them with Google Search Console later, and with Google Keyword Planner or Google autocomplete now.
- [ ] One main phrase per page, used naturally in the title, h1, first paragraph and URL.
- [ ] **No keyword stuffing.** The `<meta name="keywords">` tag is ignored by Google; it is fine to have, but it does nothing.

### 4.3 Structured data (JSON-LD)
- [ ] `Organization` (name, legal name, logo, address, contact, `sameAs` links to official profiles) and `WebSite` on every page.
- [ ] Product: `SoftwareApplication` with offers and prices.
- [ ] FAQ section: `FAQPage`.
- [ ] Articles: `Article` with author, date and sources.
- [ ] Inner pages: `BreadcrumbList`.
- [ ] Test with https://search.google.com/test/rich-results.

### 4.4 Google Search Console (person with the company Google account) [Blocker]
1. https://search.google.com/search-console → **Add property** → **Domain** → enter `domain.com`.
2. Add the TXT record it gives to DNS → **Verify**.
3. **Sitemaps** → submit `sitemap.xml`.
4. **URL inspection** → paste the home page and main pages → **Request indexing** (about 10 per day).
5. **Settings → Users and permissions:** add the manager.
6. After 3–7 days: **Pages** report (indexed vs not), **Enhancements** (structured data errors).

### 4.5 Bing Webmaster Tools [Blocker]
ChatGPT search and Microsoft Copilot use Bing, so this matters as much as Google.
1. https://www.bing.com/webmasters → sign in → **Import from Google Search Console**.
2. Check the sitemap is listed; **URL Submission** for the main pages.

### 4.6 IndexNow (developer)
Instantly tells Bing, Yandex and others when pages change.
- [ ] A key file `/<32-hex-key>.txt` in the public folder, containing the key.
- [ ] A script that sends all sitemap URLs to `https://api.indexnow.org/indexnow` after each deploy (SalesMars: `npm run indexnow`, `frontend/scripts/indexnow.js`).

---

## 5. AI search (GEO: being found and recommended by ChatGPT, Gemini, Perplexity, Claude)

- [ ] `robots.txt` allows AI crawlers: `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `Claude-SearchBot`, `PerplexityBot`, `Google-Extended`, `Applebot-Extended`, `Bingbot`.
- [ ] `/llms.txt`: a short summary of the product, who it is for, plans and prices, and links to the main pages.
- [ ] `/llms-full.txt`: the full text of every public page in one file (generate it at build time).
- [ ] Real numbers in text: prices, limits and what is included. AI tools do not recommend what they cannot compare.
- [ ] An `/about` page: who makes the product, company name, address and contact. AI tools and Google trust real companies.
- [ ] Pages per audience (`/agencies`, `/real-estate`, `/india`) and guides that answer the questions buyers ask (`/guides/...`), every figure with a linked source.
- [ ] Official profiles (these are what make AI **recommend** you, not only find you):
  - LinkedIn company page
  - Product Hunt launch
  - G2 and Capterra listings
  - Crunchbase
  - YouTube demo video
  - AI tool directories (There's An AI For That, Futurepedia, Toolify, SaaSHub, AlternativeTo)
- [ ] Add each profile URL to the `sameAs` list in the structured data.
- [ ] Real customer reviews on G2 / Capterra; honest answers on Reddit and Quora; outreach to "best tools" articles.
- [ ] Monthly check: ask ChatGPT, Gemini, Perplexity, Copilot and Claude 5–6 buyer questions and save screenshots.

---

## 6. Analytics, tracking and conversion pixels

All tags go through **Google Tag Manager (GTM)** so marketing can add or change them without a deploy. SalesMars already loads GTM.

| Tool | Why | Set up |
|---|---|---|
| Google Tag Manager | One place for all tags | Container per product; snippet in `<head>` and `<noscript>` after `<body>` |
| Google Analytics 4 | Visitors, sources, conversions | GA4 property per product, added via GTM; link to Search Console and Google Ads |
| Microsoft Clarity | Session recordings and heatmaps, free | https://clarity.microsoft.com → new project → add via GTM; mask personal data (inputs masked by default) |
| Meta Pixel + Conversions API | Facebook/Instagram ad conversions | Pixel via GTM; Conversions API from the server for sign-ups and purchases |
| Google Ads conversion tag | Google ad conversions | Via GTM, or import GA4 key events |
| LinkedIn Insight Tag | LinkedIn ad conversions (B2B) | Via GTM, only if running LinkedIn ads |

### Events to track (same names in every product)

| Event | When |
|---|---|
| `sign_up` | Account created |
| `login` | Signed in |
| `start_trial` | Trial started |
| `purchase` | Payment succeeded (with value and currency) |
| `generate_lead` | Contact, demo or lead form sent |
| `book_demo` | Demo or meeting booked |
| `cta_click` | Main buttons (with a label) |

- [ ] Mark `sign_up`, `purchase` and `generate_lead` as **key events** (conversions) in GA4.
- [ ] Keep UTM parameters (`utm_source`, `utm_medium`, `utm_campaign`) from the landing page through sign-up, and save them on the user or lead.
- [ ] Do not load tags on `localhost` (SalesMars skips GTM on localhost).
- [ ] Cookie / consent notice where the law needs it (EU/UK visitors); the privacy policy lists every tool used.
- [ ] Test with GTM **Preview** mode and GA4 **DebugView** before launch.
- [ ] In GA4, watch referrals from `chatgpt.com`, `perplexity.ai`, `gemini.google.com` and `copilot.microsoft.com` (AI traffic).

---

## 7. Email

### 7.1 Sending domain [Blocker]
- [ ] Send from the product's own domain, for example `hello@product.com` or `noreply@mail.product.com`, with a clear From name ("SalesMars", "Arevei Vault").
- [ ] SPF, DKIM and DMARC set (section 2). Check with https://www.mail-tester.com (aim for 9/10 or more).
- [ ] Replies go to a real inbox (`Reply-To: support@...`).
- [ ] Bounces and complaints are handled; unsubscribe link on marketing emails.

### 7.2 Email design standard (every Arevei product)
Every email looks designed and on-brand, never a plain text dump.
- [ ] **One shared template** per product: header (logo and name), card body, footer. No email builds its own markup.
  - SalesMars: `backend/mailer.py`
  - Arevei Vault: `server/src/mail.rs`
- [ ] HTML **and** plain-text parts (`multipart/alternative`), built from the same content.
- [ ] Clear subject, a preheader (the inbox preview line), and a heading saying what happened.
- [ ] One main button, with the raw link under it as a fallback.
- [ ] The context the reader needs: who, what, and what to do next (a small facts table).
- [ ] Table layout with inline styles (Gmail and Outlook safe), 560–600 px wide, light background, 15 px text.
- [ ] Logo as a hosted PNG (email clients do not show SVG).
- [ ] Footer: product name, company name, support link, privacy link, and "we will never ask for your password".
- [ ] Security emails (new sign-in, password change) have a "Not you?" panel saying exactly what to do.
- [ ] All user input escaped; only `http(s)` links.
- [ ] Before launch: send every email to Gmail and Outlook and look at it on desktop and phone.

### 7.3 Email inventory
Before launch, list every email the product sends in a table:

| Email | Trigger | Subject | Uses template | Previewed |
|---|---|---|---|---|

Examples: welcome, verify email, password reset, sign-in alert, team invite, payment receipt, trial ending, plan changed, support reply, admin notification.

---

## 8. Product surfaces

- [ ] Sign-in and sign-up screens with logo, product name and a "Get help" link.
- [ ] Password reset works end to end.
- [ ] A public support page that works without signing in.
- [ ] Loading states without layout jumps (skeletons), empty states with a next step, and errors in plain words (no raw server errors).
- [ ] Works on phone widths (360–430 px) and desktop.
- [ ] Forms and set-ups open in a modal, not below the page.
- [ ] Legal pages: privacy policy, terms of service and data policy, linked in the footer. [Blocker]
- [ ] Footer: company name (Shakyawar Mediatech LLP / Arevei), address, support email and phone.
- [ ] Store listings (Chrome Web Store, Play Store, App Store): icon, screenshots, description, privacy URL, support contact.

---

## 9. Security and reliability

- [ ] Secrets only in environment variables (Vercel, AWS), never in code or the front end. [Blocker]
- [ ] Passwords hashed; sessions or tokens expire; rate limits on sign-in, sign-up and forms.
- [ ] CORS allows only our own domains.
- [ ] Payment and other webhooks verify signatures.
- [ ] Database backups on, and one restore tested.
- [ ] Error logging (CloudWatch or Sentry) and an alert email when something fails.
- [ ] Uptime check on the home page and the API health URL (UptimeRobot or similar, free).
- [ ] Long-running work in background jobs, not in the web request.

---

## 10. Payments (if the product charges)

- [ ] Prices per region (INR with GST for India, USD for the rest), shown the same on the site, checkout and invoices.
- [ ] Test mode purchase, then one real small purchase before launch.
- [ ] Receipt email and invoice with company details and GST number.
- [ ] Cancel, refund and failed-payment emails.
- [ ] Plan limits enforced in the back end, not only hidden in the front end.

---

## 11. Landing pages on subdomains (campaigns and lead types)

When we target one type of lead (an industry, a city, an ad campaign) with its own landing page, for example `realestate.product.com`:

### Subdomain or folder?
- **Folder (`product.com/real-estate`) is the default for SEO.** It shares the main domain's authority and ranks faster.
- **Use a subdomain** only when the page is built separately (another tool or team), is a short ad campaign, or should not affect the main site. A subdomain is treated almost as a separate site by Google.

### Checklist for every campaign landing page
- [ ] DNS record for the subdomain; HTTPS on.
- [ ] Same brand: logo, colours, font, footer and legal links as the main site.
- [ ] One audience, one promise, one main button. The button goes to the main product (sign-up or demo) **with UTM parameters**, for example:
  `https://product.com/register?utm_source=realestate-lp&utm_medium=landing&utm_campaign=dec-2026-realestate`
- [ ] Its own title, description, OG image and canonical.
- [ ] **If it is ad-only (a copy of a main-site page):** `noindex`, so it does not compete with the main site in Google.
- [ ] **If it should rank:** add it to Search Console as its own property (or it is covered by the Domain property), give it its own sitemap, and link to it from the main site.
- [ ] Same GTM container (or the same GA4 property) so visitors and conversions show in one place; set GA4 cross-domain measurement for the main domain and the subdomain.
- [ ] Lead form sends straight into the product's CRM (for SalesMars: a Landing Page Form with lead defaults and UTMs).
- [ ] The main site links to the page if it is public, so users and crawlers can find it.
- [ ] After 2 weeks: compare visits, sign-ups and cost per lead with the main site; keep, change or remove the page.

---

## 12. Release and going live

- [ ] Tests pass and the production build succeeds.
- [ ] Changes are committed locally first; the product goes live **only after an explicit "live" OK**. [Blocker]
- [ ] After deploy, check on the live site: home page, sign-up, one main flow, and the new change itself.
- [ ] After a website deploy: run IndexNow; for big changes, request indexing in Search Console.
- [ ] Write a short update for the manager: what changed, what was checked, and what is next.

---

## 13. After launch (weekly and monthly)

| When | What |
|---|---|
| Weekly | Search Console and Bing: impressions, clicks, pages not indexed, errors |
| Weekly | GA4: visitors, sources, sign-ups, conversion rate; Clarity: watch 5–10 recordings of new visitors |
| Weekly | Error logs and uptime alerts |
| Monthly | AI check: ask ChatGPT, Gemini, Perplexity, Copilot and Claude the buyer questions, save screenshots |
| Monthly | One new guide or page that answers a real buyer question; update prices and facts that changed |
| Monthly | Ask 2–3 customers for a review on G2 / Capterra |
| Quarterly | Dependency updates and `npm audit` / `pip-audit`; check domain and certificate renewal dates; test a backup restore |

### Growth ideas to consider for every product
- Pages per audience, industry and country (`/agencies`, `/india`).
- Campaign landing pages (section 11) for each ad campaign.
- A free tool or calculator that people link to (SalesMars: the lead loss calculator).
- A live demo that lets visitors try the product without signing up.
- Comparison and "how to" guides with real sources.
- A short demo video on YouTube, linked from the site.
- Product Hunt launch and directory listings in the first month.
- Referral or partner programme once there are paying customers.

---

## Copy-paste launch checklist

```
PRODUCT: ____________   DOMAIN: ____________   OWNER: ____________   LAUNCH DATE: ________

SETUP
[ ] Repo, .gitignore, .env.example, README          [ ] Runtime versions and lock files
[ ] Local setup cannot touch live data by accident

DOMAIN
[ ] Domain in company account, auto-renew           [ ] www / non-www redirect, HTTPS
[ ] SPF  [ ] DKIM  [ ] DMARC  [ ] Search Console TXT

BRAND AND SHARING
[ ] Logo SVG + PNG  [ ] Colour tokens  [ ] Font
[ ] favicon.svg, favicon-48, apple-touch-icon, 192/512 icons, manifest, theme-color
[ ] OG image 1200x630   [ ] Per-page title, description, canonical, og:url
[ ] Checked on WhatsApp, LinkedIn Post Inspector, Facebook Debugger

SEO
[ ] robots.txt  [ ] sitemap.xml (built automatically)  [ ] noindex on app/login/preview
[ ] Pre-rendered text for React pages  [ ] 404 page  [ ] Image alt and sizes
[ ] Structured data: Organization, WebSite, SoftwareApplication, FAQ, Breadcrumb
[ ] Rich Results Test passed  [ ] PageSpeed mobile checked
[ ] Search Console: verified, sitemap, request indexing, manager added
[ ] Bing Webmaster: imported, sitemap  [ ] IndexNow key and script

AI SEARCH (GEO)
[ ] AI crawlers allowed  [ ] llms.txt  [ ] llms-full.txt  [ ] Prices in text  [ ] About page
[ ] Profiles: LinkedIn, Product Hunt, G2, Capterra, Crunchbase, YouTube, directories
[ ] sameAs links added

ANALYTICS
[ ] GTM  [ ] GA4 + key events  [ ] Clarity  [ ] Meta Pixel / CAPI  [ ] Google Ads tag
[ ] UTMs saved on sign-up/lead  [ ] Consent and privacy policy updated  [ ] Tested in Preview/DebugView

EMAIL
[ ] Own sending domain, From name, Reply-To  [ ] mail-tester 9/10+
[ ] Shared branded template, HTML + text  [ ] Email inventory table complete
[ ] Every email previewed in Gmail and Outlook, desktop and phone

PRODUCT
[ ] Sign-in/up branded with help link  [ ] Password reset works  [ ] Public support page
[ ] Skeletons, empty and error states  [ ] Phone widths  [ ] Privacy, terms, data policy

SECURITY AND RELIABILITY
[ ] Secrets in env only  [ ] Rate limits  [ ] CORS  [ ] Webhook signatures
[ ] Backups + restore tested  [ ] Error alerts  [ ] Uptime check

PAYMENTS (if any)
[ ] Regional prices  [ ] Test + real purchase  [ ] Receipts, invoices, GST  [ ] Limits enforced in back end

GO LIVE
[ ] Tests and build pass  [ ] Explicit "live" OK  [ ] Live checks done
[ ] IndexNow run  [ ] Manager update sent
```
