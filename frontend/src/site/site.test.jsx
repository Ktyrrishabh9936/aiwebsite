import React, { act } from "react";
import { createRoot } from "react-dom/client";
import api from "../lib/api";
import Home from "./pages/Home";
import SiteLayout from "./SiteLayout";
import { DEMO_KEY } from "./lib/demoScript";

const mockNavigate = jest.fn();
let mockPath = "/";
jest.mock("react-router-dom", () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useLocation: () => ({ pathname: mockPath, hash: "", key: "k" }),
  useNavigate: () => mockNavigate,
  Outlet: () => <main data-testid="page" />,
}), { virtual: true });
jest.mock("../lib/api", () => ({ __esModule: true, API: "https://api.test/api", default: { post: jest.fn(), get: jest.fn() } }));

let root, container;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const type = (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

beforeAll(() => {
  global.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  window.scrollTo = jest.fn();
  HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close() { this.removeAttribute("open"); };
});
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockPath = "/";
  sessionStorage.clear();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); window.history.replaceState(null, "", "/"); });

test("the home page shows every section of the SalesMars site", async () => {
  await act(async () => root.render(<Home />));
  const headings = [...container.querySelectorAll("section[aria-labelledby]")].map((section) => section.getAttribute("aria-labelledby"));
  expect(headings).toEqual(expect.arrayContaining(["calc-h", "demo", "price"]));
  expect(container.textContent).toContain("How much do slow replies cost you?");
  expect(container.textContent).toContain("Be the lead. Watch SalesMars close you.");
  expect(container.textContent).toContain("Start free. Grow when it works.");
  expect(document.title).toBe("SalesMars: AI sales team that qualifies every lead in 5 minutes");
  // Site images are served from /site/.
  expect([...container.querySelectorAll("img")].every((img) => img.getAttribute("src").startsWith("/site/"))).toBe(true);
});

test("the live demo form posts to the backend and opens the demo", async () => {
  api.post.mockResolvedValue({ status: 200, data: { ok: true, simulated: true, id: "11111111-2222-3333-4444-555555555555", leadId: "11111111-2222-3333-4444-555555555555" } });
  await act(async () => root.render(<Home />));
  const form = container.querySelector("#live-demo form");
  await act(async () => { form.querySelector("select[aria-label='Country code']").value = "IN"; form.querySelector("select[aria-label='Country code']").dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { type(form.querySelector("#d-phone"), "98765 43210"); type(form.querySelector("#d-email"), "asha@example.com"); type(form.querySelector("#d-req"), "More leads"); });
  await act(async () => form.querySelector("input[type=checkbox]").click());
  await act(async () => form.querySelector("button[type=submit]").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/site/demo/start", {
    phone: "+919876543210", email: "asha@example.com", requirement: "More leads", consent: true, website: "", turnstileToken: "",
    activity: { seconds: expect.any(Number), explored: expect.any(Array) },
  });
  expect(mockNavigate).toHaveBeenCalledWith("/demo/11111111-2222-3333-4444-555555555555");
  expect(JSON.parse(sessionStorage.getItem(DEMO_KEY))).toEqual(expect.objectContaining({ phone: "+919876543210", simulated: true }));
});

test("a refused demo shows the backend's message", async () => {
  api.post.mockRejectedValue({ response: { status: 429, data: { ok: false, error: "This number already had a demo today. Try again tomorrow." } } });
  await act(async () => root.render(<Home />));
  const form = container.querySelector("#live-demo form");
  await act(async () => { type(form.querySelector("#d-phone"), "2025550123"); type(form.querySelector("#d-email"), "leo@example.com"); });
  await act(async () => form.querySelector("input[type=checkbox]").click());
  await act(async () => form.querySelector("button[type=submit]").click());
  await flush();
  expect(form.textContent).toContain("This number already had a demo today. Try again tomorrow.");
  expect(mockNavigate).not.toHaveBeenCalled();
});

test("the setup form posts to the backend", async () => {
  api.post.mockResolvedValue({ status: 200, data: { ok: true } });
  await act(async () => root.render(<Home />));
  await act(async () => [...container.querySelectorAll("button")].find((node) => node.textContent === "Get a quote").click());
  const dialog = container.querySelector("dialog");
  expect(dialog.hasAttribute("open")).toBe(true);
  await act(async () => { type(dialog.querySelector("[name=name]"), "Asha"); type(dialog.querySelector("[name=email]"), "asha@example.com"); type(dialog.querySelector("[name=message]"), "Set it up"); });
  await act(async () => dialog.querySelector("button[type=submit]").click());
  await flush();
  expect(api.post).toHaveBeenCalledWith("/site/setup-request", expect.objectContaining({
    name: "Asha", email: "asha@example.com", message: "Set it up", website: "", subject: "Done-for-you setup", activity: expect.any(Object),
  }));
  expect(dialog.textContent).toContain("Thanks, we’ve got it.");
});

test("sign-up links open the app's sign-up with the plan, partner code and UTMs", async () => {
  window.history.replaceState(null, "", "/?ref=partner1&code=SAVE10&utm_source=ads&other=x");
  await act(async () => root.render(<Home />));
  const growthPro = [...container.querySelectorAll("a")].find((node) => node.textContent === "Choose Growth Pro");
  expect(growthPro.getAttribute("href")).toBe("/register?plan=growth_pro");
  const stop = (event) => event.preventDefault();
  document.addEventListener("click", stop);
  await act(async () => growthPro.click());
  document.removeEventListener("click", stop);
  expect(growthPro.getAttribute("href")).toBe("/register?plan=growth_pro&ref=partner1&code=SAVE10&utm_source=ads");
  expect([...container.querySelectorAll("a")].find((node) => node.textContent === "Sign in").getAttribute("href")).toBe("/login");
});

test("the site shell sets the dark page and structured data", async () => {
  await act(async () => root.render(<SiteLayout />));
  expect(document.documentElement.classList.contains("site-html")).toBe(true);
  expect(container.querySelector(".site [data-testid='page']")).not.toBeNull();
  const ld = JSON.parse(container.querySelector("script[type='application/ld+json']").textContent);
  expect(ld.map((item) => item["@type"])).toEqual(["Organization", "WebSite", "SoftwareApplication", "FAQPage"]);
  act(() => root.unmount()); root = createRoot(container);
  expect(document.documentElement.classList.contains("site-html")).toBe(false);
});

test("the build step writes valid structured data and the home page text from the site's own copy", () => {
  // eslint-disable-next-line global-require
  const seo = require("../../scripts/seo-pages.js");
  const html = seo.homeHtml('<html><head></head><body><div id="root"></div></body></html>');
  const blocks = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const types = blocks.flatMap((b) => b["@graph"].map((n) => n["@type"]));
  expect(types).toEqual(["Organization", "WebSite", "SoftwareApplication", "FAQPage"]);
  const { FAQS } = seo.siteData("content.js");
  expect(blocks[1]["@graph"][1].mainEntity.map((q) => q.name)).toEqual(FAQS.map(([q]) => q));
  expect(html).toContain("<h1>Qualify every lead in 5 minutes, while you focus on strategy.</h1>");
  expect(html).toContain('location.pathname!=="/"');
  expect(seo.jsonLd(false)).not.toContain("FAQPage");
});

test("unknown addresses show the 404 page with the Mars runner, not indexed", async () => {
  // eslint-disable-next-line global-require
  const NotFound = require("./pages/NotFound").default;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => root.render(<NotFound />));
  expect(el.querySelector("h1").textContent).toMatch(/off the map/);
  expect(el.querySelectorAll('[aria-label^="Mars runner"]').length).toBe(1); // the page's game; the footer skips its own here
  expect(document.head.querySelector('meta[name="robots"]').getAttribute("content")).toBe("noindex");
  act(() => root.unmount());
  el.remove();
});
