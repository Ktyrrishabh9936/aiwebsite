// Tells Bing (which ChatGPT search and Copilot use), Yandex, Seznam and Naver that the public pages
// changed, so they crawl them now instead of whenever they find the site on their own.
// Run after a deploy is live: npm run indexnow
// The key file public/<KEY>.txt must already be live at https://salesmars.si/<KEY>.txt, or the ping is refused.
const fs = require("fs");
const path = require("path");
const { allPages } = require("./seo-pages");

const SITE = (process.env.REACT_APP_SITE_URL || "https://salesmars.si").replace(/\/+$/, "");
const keyFile = fs.readdirSync(path.join(__dirname, "..", "public")).find((f) => /^[a-f0-9]{32}\.txt$/.test(f));
if (!keyFile) throw new Error("No IndexNow key file (32 hex characters .txt) in public/");
const key = keyFile.replace(".txt", "");

const urls = [`${SITE}/`, ...allPages().map(([route]) => `${SITE}/${route}`), `${SITE}/llms.txt`, `${SITE}/llms-full.txt`];

(async () => {
  const res = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(SITE).host, key, keyLocation: `${SITE}/${keyFile}`, urlList: urls }),
  });
  // 200 or 202 = accepted; 403 = key file not live yet; 422 = URLs not on this host
  console.log(`IndexNow: ${res.status} for ${urls.length} URLs`);
  if (res.status >= 300) process.exit(1);
})();
