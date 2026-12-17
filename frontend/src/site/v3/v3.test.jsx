import React, { act } from "react";
import { createRoot } from "react-dom/client";
import V3Home from "./V3Home";

jest.mock("react-router-dom", () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useLocation: () => ({ pathname: "/preview/v3", hash: "", key: "k" }),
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

test("/preview/v3 renders every section in the home page order, one heading style, noindex", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => root.render(<V3Home />));
  const ids = [...el.querySelectorAll("section")].map((s) => s.id || s.getAttribute("aria-labelledby"));
  expect(ids).toEqual(["hero", "watch", "super", "problem", "calculator", "how-it-works", "live-demo", "crew", "industries", "feat", "pricing", "faq", "final"]);
  const h = [...el.querySelectorAll("h1, h2")].map(text);
  expect(h[0]).toBe("Qualify every lead in 5 minutes, while you focus on strategy.");
  expect(h).toEqual(expect.arrayContaining(["Be the lead. Watch SalesMars close you.", "Questions, answered.", "Start free. Grow when it works."]));
  // No uppercase kicker labels above headings.
  expect(el.querySelector("main .eyebrow")).toBeNull();
  // All four industries stay in the page (one tab shown at a time), and the live demo form keeps its real fields.
  expect([...el.querySelectorAll("#industries h3")].map(text)).toEqual(["For Consultants", "For Agencies", "For AI-native startups", "For Real estate"]);
  expect(el.querySelectorAll("#industries [role=tab]").length).toBe(4);
  ["d-phone", "d-email", "d-req"].forEach((id) => expect(el.querySelector(`#${id}`)).not.toBeNull());
  expect(document.head.querySelector('meta[name="robots"]').getAttribute("content")).toBe("noindex");
  act(() => root.unmount());
  el.remove();
});

test("on / the v3 page is indexable", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => root.render(<V3Home live />));
  expect(document.head.querySelector('meta[name="robots"]').getAttribute("content")).toMatch(/^index/);
  expect(document.head.querySelector('link[rel="canonical"]').getAttribute("href")).toMatch(/salesmars\.si\/$/);
  act(() => root.unmount());
  el.remove();
});

test("audience pages: own h1, India page priced in rupees with a +91 demo, links to the other pages", async () => {
  // eslint-disable-next-line global-require
  const { default: AudiencePage, PricingPage } = require("./AudiencePage");
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => root.render(<AudiencePage slug="india" />));
  expect(text(el.querySelector("h1"))).toBe("Every lead called in 5 minutes, priced in rupees for Indian businesses.");
  expect(el.querySelector('select[aria-label="Country code"]').value).toBe("IN");
  expect(el.textContent).toContain("₹5,000");
  expect([...el.querySelectorAll('nav[aria-label="SalesMars for other teams"] a')].map((a) => a.getAttribute("href"))).toEqual(["/agencies", "/real-estate", "/consultants", "/startups", "/pricing", "/about"]);
  expect(document.head.querySelector('link[rel="canonical"]').getAttribute("href")).toMatch(/\/india$/);
  await act(async () => root.render(<AudiencePage slug="agencies" />));
  expect(text(el.querySelector("h1"))).toMatch(/^You’re on client calls all day\./);
  await act(async () => root.render(<PricingPage />));
  expect(text(el.querySelector("h1"))).toBe("Start free. Grow when it works.");
  expect(text(el.querySelector("#costh"))).toBe("What a call costs at the voice providers.");
  expect(el.textContent).toContain("₹0.38 a minute");
  expect(el.querySelector('a[href="https://www.sarvam.ai/products/voice-agents/pricing"]')).not.toBeNull();
  act(() => root.unmount());
  el.remove();
});

test("/about names the company, office and SalesMars support", async () => {
  // eslint-disable-next-line global-require
  const { AboutPage } = require("./AudiencePage");
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => root.render(<AboutPage />));
  expect(text(el.querySelector("h1"))).toBe("About SalesMars. An AI sales team, built in India.");
  expect(el.textContent).toContain("Shakyawar Mediatech LLP");
  expect(el.querySelector('a[href="mailto:support@arevei.com"]')).not.toBeNull();
  expect(document.head.querySelector('link[rel="canonical"]').getAttribute("href")).toMatch(/\/about$/);
  act(() => root.unmount());
  el.remove();
});

test("audit copy fixes on the home page", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => root.render(<V3Home />));
  expect(el.textContent).not.toMatch(/student/i);
  expect(el.textContent).not.toContain("Get Early Access");
  expect(el.textContent).toContain("Get a demo call now");
  act(() => root.unmount());
  el.remove();
});
