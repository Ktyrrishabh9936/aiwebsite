# SalesMars: Google, Bing और AI search setup

18 दिसंबर 2026 की स्थिति: site crawl होने के लिए तैयार है, पर Google/Bing में अभी दर्ज नहीं है।
Bing पर "salesmars.si" खोजने पर कुछ नहीं आता। ChatGPT search और Copilot, Bing से ही जवाब लेते हैं,
Gemini और Google AI Overviews Google से, Perplexity अपने crawler और Bing से। इसलिए पहला काम: दोनों search engines में site दर्ज कराना।

---

## 0. पहले से तैयार (code में)

| चीज़ | कहाँ | क्या करती है |
|---|---|---|
| robots.txt | salesmars.si/robots.txt | सारे search और AI crawlers (ChatGPT, Claude, Perplexity, Gemini, Bing) को अनुमति |
| sitemap.xml | salesmars.si/sitemap.xml | सारे public pages की list |
| हर page का अपना title, description, canonical | हर page | Google को सही title/snippet |
| हर page का text HTML में | हर page | जो crawler JavaScript नहीं चलाते (ज़्यादातर AI crawlers) वो भी पूरा text पढ़ लें |
| Structured data (Organization, WebSite, SoftwareApplication, FAQ) | home | Google और AI समझें कि SalesMars क्या है, किसका है, क्या कीमत है |
| WebPage + Breadcrumb structured data | बाकी हर page | **नया** (इस बार जोड़ा) |
| Arevei को parent company बताया | structured data | **नया** |
| llms.txt | salesmars.si/llms.txt | AI के लिए site का सार |
| llms-full.txt | salesmars.si/llms-full.txt | **नया**: हर page का पूरा text, plan prices के साथ, एक file में |
| Pricing page पर असली कीमतें text में | /pricing | **नया**: $169 / ₹5,000 Growth, $499 / ₹15,000 Growth Pro। AI तुलना तभी करता है जब कीमत लिखी हो |
| IndexNow | `npm run indexnow` | **नया**: Bing (= ChatGPT, Copilot), Yandex, Seznam, Naver को तुरंत बताता है कि pages बदले हैं |
| Official profiles की जगह | `frontend/src/site/lib/company.js` → `profiles` | **नया**: LinkedIn, G2 आदि के links यहाँ आएँगे (नीचे section 5) |

ये सब local commit में है, अभी live नहीं।

---

## 1. Live करने के बाद (मैं कर दूँगा, आपके "live" कहने पर)

1. Deploy.
2. जाँच: `https://salesmars.si/86a66fb61d6d4d17591b23f92cbd366f.txt` और `https://salesmars.si/llms-full.txt` खुलने चाहिए।
3. `cd frontend && npm run indexnow` → "IndexNow: 200" या "202" आना चाहिए।
4. आगे हर बड़े website बदलाव के deploy के बाद यही command दोबारा।

---

## 2. Google Search Console (आपको करना है, ~15 मिनट)

**https://search.google.com/search-console** — उस Google account से जिससे company की चीज़ें चलती हैं (marketing account, personal नहीं)।

### 2.1 Site जोड़ना (Domain property — सबसे अच्छा)
1. **Add property** → बाईं तरफ़ **Domain** चुनें → `salesmars.si` लिखें (https या www नहीं) → **Continue**।
2. Google एक TXT record देगा, जैसे `google-site-verification=abc123...`। Copy करें।
3. जहाँ salesmars.si का DNS है (Vercel → Domains → salesmars.si → DNS Records, या domain जहाँ से खरीदा) वहाँ नया record:
   - Type: `TXT`
   - Name / Host: `@` (या खाली)
   - Value: Google वाला पूरा text
4. Search Console में **Verify**। DNS में 5 मिनट से कुछ घंटे लग सकते हैं; fail हो तो 30 मिनट बाद फिर।

> DNS नहीं बदल सकते? तो **URL prefix** → `https://salesmars.si/` → **HTML tag** → `content="..."` के अंदर वाला code मुझे भेजें।
> मैं Vercel में `REACT_APP_GOOGLE_SITE_VERIFICATION` लगा दूँगा, code पहले से तैयार है।

### 2.2 Sitemap
बाईं menu → **Sitemaps** → `sitemap.xml` लिखें → **Submit**। Status "Success" आना चाहिए।

### 2.3 ज़रूरी pages तुरंत भेजना
ऊपर search bar (**URL inspection**) में एक-एक करके डालें, फिर **Request indexing**:
```
https://salesmars.si/
https://salesmars.si/pricing
https://salesmars.si/about
https://salesmars.si/india
https://salesmars.si/agencies
https://salesmars.si/real-estate
https://salesmars.si/consultants
https://salesmars.si/startups
```
(दिन में लगभग 10 की सीमा है, बाकी sitemap से अपने आप आ जाएँगे।)

### 2.4 3–7 दिन बाद देखें
- **Pages** (Indexing) → कितने pages "Indexed" हैं। "Crawled – currently not indexed" या "Duplicate" दिखे तो screenshot मुझे भेजें।
- **URL inspection** → home → **View crawled page** → **Screenshot**: page ठीक दिख रहा हो।
- **Enhancements** → FAQ / Breadcrumbs → errors 0 होने चाहिए।
- **Settings** → **Users and permissions**: manager को भी जोड़ दें।

Google AI Overviews और Gemini के लिए अलग से कुछ submit नहीं होता; वो इसी Google index से चलते हैं।

---

## 3. Bing Webmaster Tools (आपको करना है, ~5 मिनट) — ChatGPT के लिए सबसे ज़रूरी

**https://www.bing.com/webmasters** → Google account से sign in।
1. **Import your sites from Google Search Console** → salesmars.si चुनें → Import। (Search Console पहले verify होना चाहिए; इससे Bing अपने आप verify हो जाता है और sitemap भी आ जाता है।)
   - अगर import न हो: **Add site manually** → `https://salesmars.si/` → **HTML Meta Tag** → `content="..."` वाला code मुझे भेजें (`REACT_APP_BING_SITE_VERIFICATION`), या **DNS (CNAME)** वाला तरीका।
2. **Sitemaps** → `https://salesmars.si/sitemap.xml` दिख रहा हो, नहीं तो **Submit sitemap**।
3. **URL Submission** → ऊपर वाले 8 URLs paste करके Submit।
4. Deploy के बाद `npm run indexnow` चलेगा तो **IndexNow** tab में URLs दिखेंगे।

---

## 4. Google Business Profile (वैकल्पिक, brand के लिए अच्छा)

**https://business.google.com** → Add business → "SalesMars" या "Arevei"
- Category: **Software company**
- Address: 7th Avenue, Gaur City 1, Greater Noida West (वही जो /about पर है)
- Website: `https://salesmars.si`, Phone: +91 120 4534 296
इससे Google को company एक असली entity के रूप में दिखती है, और "AI sales tool Noida" जैसे searches में आती है।
(अगर Arevei का profile पहले से है, तो उसी में salesmars.si जोड़ना काफ़ी है।)

---

## 5. AI "recommend" करे, इसके लिए (सबसे बड़ा हिस्सा, कुछ हफ़्ते का काम)

AI किसी tool को तब सुझाता है जब **दूसरी websites** उसके बारे में लिखती हैं। अपनी site अकेले काफ़ी नहीं।
सिर्फ़ index होने से "SalesMars क्या है?" का जवाब मिलेगा; "best AI tool for lead qualification" में नाम आने के लिए नीचे वाली चीज़ें चाहिए।

### 5.1 Profiles बनाएँ (हर जगह नीचे वाला वही text, ताकि सब जगह एक जैसा दिखे)

प्राथमिकता के क्रम में:
1. **LinkedIn company page** — SalesMars (या Arevei page में "Showcase page")
2. **Product Hunt** — launch करें (एक तय दिन, टीम और customers से upvote/comment)
3. **G2** — free listing (g2.com/products/new)
4. **Capterra** (उसी से GetApp, Software Advice भी) — vendors.capterra.com
5. **Crunchbase** — company profile
6. **YouTube** — landing वाला product video SalesMars channel पर, description में salesmars.si
7. AI tool directories: **There's An AI For That**, **Futurepedia**, **Toolify**, **SaaSHub**, **AlternativeTo**
8. **X (Twitter)** — @salesmars या मिलता-जुलता handle

हर profile का link बनते ही मुझे भेजें → मैं `company.js` के `profiles` में डाल दूँगा → structured data में `sameAs` बन जाएगा। इससे Google और AI समझते हैं कि ये सब एक ही SalesMars है।

### 5.2 Copy-paste text

**नाम:** SalesMars
**Website:** https://salesmars.si
**Company:** Arevei (Shakyawar Mediatech LLP), Greater Noida, India
**Category:** AI Sales Assistant / Lead Management / Sales Automation / AI Voice Agent

**Tagline (60 अक्षर):**
```
AI sales team that qualifies every lead in 5 minutes
```

**Short description (160 अक्षर):**
```
SalesMars calls every new lead within minutes with an AI voice agent, qualifies them, follows up and moves deals through your pipeline, day and night.
```

**Long description:**
```
SalesMars is an AI sales team for busy founders, consultants, agencies, AI-native startups and real estate teams.

When a lead comes in from your ads, website form or Google Sheet, SalesMars calls them within minutes in your business's name, day or night. The AI voice agent asks your qualification questions (budget, timeline, need, decision-maker), and the hot leads land in your pipeline with a call summary.

An AI Manager learns your business, builds the sales strategy, plans each day and asks for your approval before anything important goes out. Specialist agents handle qualification, follow-up at every stage, and pipeline insights.

Also included: a chat-driven CRM, meeting booking pages, a website chat widget, lead forms, analytics, and web and phone apps for your team.

Pricing: start free with 5 AI calls, then keep the CRM and AI Manager free. Growth is $169/month (India ₹5,000 + GST) and Growth Pro is $499/month (India ₹15,000 + GST). Paid plans use your own Sarvam AI voice agent and Plivo phone numbers.
```

**Features list:**
```
- AI voice agent calls every new lead within 5 minutes
- Lead qualification on your own questions, with call summaries
- AI Manager: daily sales plan with one-tap approvals
- Follow-up and insights agents
- Chat-driven CRM and pipeline
- Meeting booking page and calendar sync
- Website chat widget and lead forms
- Google Sheets, ads and website form lead capture
- Analytics dashboard
- Web, Android and iOS apps
```

**Pricing model:** Freemium · Free trial: हाँ (5 AI calls) · Credit card ज़रूरी नहीं (अगर signup पर card नहीं माँगते — आप पुष्टि करें)

> Founded year, founders के नाम, team size, logo files: ये आप भरें।
> Logo: `frontend/public/site/logo.png`, share image: `frontend/public/site/og-image.png`।

### 5.3 Reviews और mentions
- **5–10 असली customers** से G2 या Capterra पर review माँगें (दोनों sites review के लिए gift card देने की अनुमति देती हैं; अपनी तरफ़ से नकली review कभी नहीं)।
- **Reddit / Quora:** r/sales, r/realestate, r/agency, r/IndianStartups जैसी जगहों पर जब कोई "leads को जल्दी call कैसे करें" पूछे, तब ईमानदार जवाब, साफ़ लिखें कि आप SalesMars से हैं। Spam नहीं।
- **"Best AI sales tools" वाले articles:** Google में "best AI SDR tools", "AI lead qualification tools India" खोजें, जिन blogs की lists आती हैं उनके लेखकों को email करें कि SalesMars को जोड़ें।
- **Indian startup media:** YourStory, Inc42 जैसी sites पर launch story या founder interview।
- **arevei.com** के home और footer से salesmars.si का link।
- **LinkedIn** पर हफ़्ते में 2–3 posts: असली नतीजे, demo clips।

### 5.4 Content (मैं लिख सकता हूँ, आप topics मंज़ूर करें)
AI सवालों के जवाब ऐसे pages से उठाता है जो सीधे उसी सवाल का जवाब देते हैं। सुझाए pages:
1. **Speed to lead:** नया lead 5 मिनट में call क्यों होना चाहिए (सिर्फ़ असली, link वाले स्रोत)
2. **How to qualify leads with an AI voice agent:** questions, script, step-by-step
3. **AI SDR vs hiring a sales rep in India:** लागत और काम की तुलना
4. **Real estate lead qualification:** portal leads (99acres, MagicBricks, Housing) को कैसे qualify करें
5. **Lead follow-up templates for agencies and consultants**
6. **SalesMars vs alternatives:** सिर्फ़ उन्हीं tools के साथ जिनकी जानकारी उनकी public sites से जाँची जा सके

हर page पर FAQ, structured data, sitemap में जुड़ेगा, IndexNow से भेजा जाएगा।

---

## 6. नापना: काम कर रहा है या नहीं

**हर हफ़्ते:**
- Search Console → **Performance**: impressions, clicks, कौन-से searches
- Bing Webmaster → **Search Performance**

**हर महीने, ये सवाल ChatGPT, Perplexity, Gemini, Copilot और Claude से पूछें** (logged-out या नई chat में), जवाब का screenshot रखें:
```
What is SalesMars?
What is salesmars.si?
Best AI tool to call and qualify new leads within 5 minutes
AI voice agent for real estate lead qualification in India
AI SDR for agencies and consultants
Alternatives to hiring a sales rep for lead follow-up
```

**Google Analytics** (GTM पहले से लगा है) → Reports → Acquisition → Traffic acquisition → Session source में `chatgpt.com`, `perplexity.ai`, `gemini.google.com`, `copilot.microsoft.com` देखें। AI से आने वाले visitors यहीं दिखेंगे।

---

## 7. कितना समय लगेगा

| क्या | कब |
|---|---|
| Google/Bing में site दिखना ("salesmars.si" खोजने पर) | Search Console/Bing + IndexNow के बाद 2–7 दिन |
| ChatGPT/Perplexity नाम से पूछने पर SalesMars ढूँढ लें | Bing index के बाद कुछ दिन |
| "SalesMars" नाम पर Google में पहला नतीजा | 1–4 हफ़्ते (profiles और links से तेज़) |
| AI बिना नाम लिए सुझाए ("best AI lead qualification tool") | 1–3 महीने, reviews, mentions और content पर निर्भर |
| AI models की अपनी याद (बिना search) में आना | अगले model updates में, कई महीने |

---

## 8. क्या नहीं करना

- नकली reviews, ख़रीदे हुए links, link farms: Google penalty और AI भरोसा खोता है।
- Keywords भरना, एक जैसे पतले pages: पहले से कम ही रखा है।
- एक ही text कई domains पर (जैसे पुराना domain भी चालू रहे): पुराने domains salesmars.si पर redirect हों।
- Pages का title/URL बार-बार बदलना।
