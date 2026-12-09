/**
 * After the build: one HTML file per public site page, with that page's own title, description,
 * canonical address and share tags. Crawlers that do not run JavaScript (social previews, AI
 * assistants) read these; the React app then loads as usual. Texts match useMeta in src/site.
 */
const fs = require("fs");
const path = require("path");

const SITE = (process.env.REACT_APP_SITE_URL || "https://ainativemanager.vercel.app").replace(/\/+$/, "");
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

function main() {
  const base = fs.readFileSync(path.join(BUILD, "index.html"), "utf8");
  for (const [route, title, description] of PAGES) {
    fs.mkdirSync(path.join(BUILD, route), { recursive: true });
    fs.writeFileSync(path.join(BUILD, route, "index.html"), pageHtml(base, route, title, description));
  }
  console.log(`seo-pages: wrote ${PAGES.length} pages`);
}

if (require.main === module) main();
module.exports = { pageHtml, PAGES };
