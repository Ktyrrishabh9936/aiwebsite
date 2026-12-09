import { useEffect } from "react";
import { DESCRIPTION, TITLE } from "./content";

export const SITE_URL = (process.env.REACT_APP_SITE_URL || "https://ainativemanager.vercel.app").replace(/\/+$/, "");

function setTag(selector, attr, key, value) {
  let tag = document.head.querySelector(selector);
  if (!tag) { tag = document.createElement(selector.startsWith("link") ? "link" : "meta"); tag.setAttribute(attr, key); document.head.appendChild(tag); }
  tag.setAttribute(selector.startsWith("link") ? "href" : "content", value);
}

/** Title, description, canonical and robots for a site page (what Next's `metadata` did). */
export function useMeta({ title = TITLE, description = DESCRIPTION, path = "/", index = true } = {}) {
  useEffect(() => {
    const before = document.title;
    document.title = title;
    setTag('meta[name="description"]', "name", "description", description);
    setTag('meta[property="og:title"]', "property", "og:title", title);
    setTag('meta[property="og:description"]', "property", "og:description", description);
    setTag('meta[property="og:url"]', "property", "og:url", `${SITE_URL}${path}`);
    setTag('meta[name="twitter:title"]', "name", "twitter:title", title);
    setTag('meta[name="twitter:description"]', "name", "twitter:description", description);
    setTag('meta[name="robots"]', "name", "robots", index ? "index, follow, max-image-preview:large" : "noindex");
    setTag('link[rel="canonical"]', "rel", "canonical", `${SITE_URL}${path}`);
    return () => { document.title = before; };
  }, [title, description, path, index]);
}
