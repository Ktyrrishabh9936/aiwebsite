import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Home from "../pages/Home";
import RefinedHome from "./RefinedHome";

jest.mock("react-router-dom", () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useLocation: () => ({ pathname: "/", hash: "", key: "k" }),
  useNavigate: () => jest.fn(),
  Outlet: () => <main data-testid="page" />,
}), { virtual: true });
jest.mock("../../lib/api", () => ({ __esModule: true, API: "https://api.test/api", default: { post: jest.fn(), get: jest.fn() } }));

beforeAll(() => {
  global.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  window.scrollTo = jest.fn();
  HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close() { this.removeAttribute("open"); };
});

const text = (el) => el.textContent.replace(/\s+/g, " ").trim();

/** Everything a visitor reads or clicks: headings, CTAs, links, form fields, images and section order. */
async function snapshot(Page) {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<Page />));
  const all = (sel) => [...container.querySelectorAll(sel)];
  const out = {
    headings: all("h1, h2, h3").map((h) => `${h.tagName}:${text(h)}`),
    sections: all("section").map((s) => s.id || s.getAttribute("aria-labelledby")),
    buttons: all("button").map(text),
    links: all("a").map((a) => `${text(a)} -> ${a.getAttribute("href")}`),
    fields: all("input, select, textarea").map((f) => f.id || f.name || f.getAttribute("aria-label") || f.type),
    images: all("img").map((i) => i.getAttribute("src")),
    robots: document.head.querySelector('meta[name="robots"]')?.getAttribute("content"),
  };
  act(() => root.unmount());
  container.remove();
  return out;
}

test("/preview/landing keeps every heading, section, CTA, link, field and image of the home page", async () => {
  const live = await snapshot(Home);
  const refined = await snapshot(RefinedHome);
  expect(refined.headings).toEqual(live.headings);
  expect(refined.sections).toEqual(live.sections);
  expect(refined.buttons).toEqual(live.buttons);
  expect(refined.links).toEqual(live.links);
  expect(refined.fields).toEqual(live.fields);
  expect(refined.images).toEqual(live.images);
  expect(live.headings).toEqual(expect.arrayContaining(["H1:Qualify every lead in 5 minutes, while you focus on strategy.", "H2:Questions, answered."]));
  expect(live.robots).toMatch(/^index/);
  expect(refined.robots).toBe("noindex");
});
