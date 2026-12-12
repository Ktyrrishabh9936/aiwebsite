import asyncio
import re
import logging
from urllib.parse import urljoin, urlparse
import httpx
from bs4 import BeautifulSoup

logger = logging.getLogger("crawler")

# A normal browser string (some sites refuse unknown agents) that still names us.
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 SalesMarsBot/1.0 (+https://salesmars.si)",
           "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "Accept-Language": "en;q=0.9,*;q=0.5"}
FIRST_PAGE_TIMEOUT = httpx.Timeout(10.0, connect=6.0)   # the home page: fail fast with a clear reason
PAGE_TIMEOUT = httpx.Timeout(8.0, connect=5.0)          # the other pages, read at the same time
MIN_TEXT = 60                                           # fewer readable characters than this: nothing to learn from
KEY_WORDS = ("about", "service", "product", "pricing", "price", "contact", "team", "solution", "course", "program", "plan")


class SiteUnreadable(Exception):
    """The website cannot be read; ``str(exc)`` is a plain sentence for the owner."""


def normalise_url(url):
    url = (url or "").strip()
    if url and not re.match(r"^https?://", url, re.I):
        url = "https://" + url
    parsed = urlparse(url)
    if not parsed.netloc or "." not in parsed.netloc or " " in parsed.netloc:
        raise SiteUnreadable("That doesn’t look like a website address. Use something like yourcompany.com.")
    return url


def _clean_text(soup):
    for tag in soup(["script", "style", "noscript", "svg"]):
        tag.decompose()
    text = soup.get_text(separator=" ", strip=True)
    return re.sub(r"\s+", " ", text)


def _page(url, response):
    soup = BeautifulSoup(response.text, "lxml")
    title = ((soup.title.string if soup.title else "") or "").strip()
    meta = soup.find("meta", attrs={"name": "description"})
    description = (meta.get("content") or "").strip() if meta else ""
    links = [urljoin(str(response.url), a["href"]) for a in soup.find_all("a", href=True)]
    text = _clean_text(soup)
    if description and description not in text:
        text = f"{description} {text}"
    return {"url": url, "title": title, "text": text[:6000]}, links


def _reason_for_status(status):
    if status in (401, 403, 429, 503):
        return "This website blocks automated reading, so SalesMars can’t read it. Fill in your business details yourself."
    if status == 404:
        return "That page doesn’t exist (error 404). Check the website address."
    return f"The website answered with an error ({status}). Try again later, or fill in your details yourself."


async def _fetch_first(client, url):
    try:
        response = await client.get(url, timeout=FIRST_PAGE_TIMEOUT)
    except httpx.TimeoutException:
        raise SiteUnreadable("The website took too long to answer. Check it opens in your browser, or fill in your details yourself.") from None
    except (httpx.ConnectError, httpx.UnsupportedProtocol, httpx.InvalidURL):
        raise SiteUnreadable("We couldn’t reach this website. Check the address is right and the site is online.") from None
    except httpx.HTTPError:
        raise SiteUnreadable("We couldn’t open this website. Check the address, or fill in your details yourself.") from None
    if response.status_code >= 400:
        raise SiteUnreadable(_reason_for_status(response.status_code))
    if "html" not in response.headers.get("content-type", ""):
        raise SiteUnreadable("This address isn’t a web page. Enter your website’s home page.")
    page, links = _page(url, response)
    if len(page["text"]) < MIN_TEXT:
        raise SiteUnreadable("This website shows almost no readable text (it may build its pages with JavaScript). Fill in your business details yourself.")
    return response, page, links


async def check_site(url):
    """Open the home page once, quickly. Raises SiteUnreadable with the reason; returns the final URL."""
    url = normalise_url(url)
    async with httpx.AsyncClient(follow_redirects=True, headers=HEADERS) as client:
        response, _, _ = await _fetch_first(client, url)
    return str(response.url)


async def crawl_site(url, max_pages=5):
    """The home page, then up to max_pages-1 linked pages of the same site read at the same time (about 20 s at most)."""
    url = normalise_url(url)
    async with httpx.AsyncClient(follow_redirects=True, headers=HEADERS) as client:
        response, first, links = await _fetch_first(client, url)
        base = urlparse(str(response.url))
        seen, preferred, others = {first["url"], str(response.url)}, [], []
        for href in links:
            href = href.split("#")[0]
            parsed = urlparse(href)
            if parsed.netloc != base.netloc or href in seen or re.search(r"\.(pdf|jpe?g|png|gif|zip|mp4|docx?)$", parsed.path, re.I):
                continue
            seen.add(href)
            (preferred if any(word in href.lower() for word in KEY_WORDS) else others).append(href)
        targets = (preferred + others)[: max_pages - 1]

        async def fetch(target):
            try:
                result = await client.get(target, timeout=PAGE_TIMEOUT)
                if result.status_code >= 400 or "html" not in result.headers.get("content-type", ""):
                    return None
                page, _ = _page(target, result)
                return page if len(page["text"]) >= MIN_TEXT else None
            except Exception as exc:
                logger.warning("crawl failed for %s: %s", target, type(exc).__name__)
                return None

        pages = [first] + [page for page in await asyncio.gather(*(fetch(target) for target in targets)) if page]

    combined = "\n\n".join(f"URL: {p['url']}\nTITLE: {p['title']}\n{p['text']}" for p in pages)
    return {
        "origin": f"{base.scheme}://{base.netloc}",
        "pages": [p["url"] for p in pages],
        "combined_text": combined[:18000],
        "page_count": len(pages),
    }
