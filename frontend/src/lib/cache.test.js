import api from "./api";
import { cachedGet, peekCached, setCacheEnabled } from "./cache";

jest.mock("./api", () => ({ __esModule: true, default: { get: jest.fn() } }));

beforeEach(() => { api.get.mockReset(); setCacheEnabled(true); localStorage.setItem("arevei_token", "token-one"); });
afterAll(() => setCacheEnabled(false));

test("a second visit shows the last answer at once, then the fresh one", async () => {
  api.get.mockResolvedValueOnce({ data: { total: 1 } }).mockResolvedValueOnce({ data: { total: 2 } });
  const first = jest.fn();
  await cachedGet("/workspaces/w1/crm/leads", { params: { page: 1 } }, first);
  expect(first.mock.calls).toEqual([[{ total: 1 }, false]]);
  const second = jest.fn();
  const pending = cachedGet("/workspaces/w1/crm/leads", { params: { page: 1 } }, second);
  expect(second.mock.calls).toEqual([[{ total: 1 }, true]]);       // shown before the request returns
  await pending;
  expect(second.mock.calls[1]).toEqual([{ total: 2 }, false]);
  expect(peekCached("/workspaces/w1/crm/leads", { params: { page: 2 } })).toBeUndefined();   // other pages are other answers
});

test("any saved change, an AI Manager change, or another account empties what is remembered", async () => {
  api.get.mockResolvedValue({ data: { ok: true } });
  for (const forget of [() => window.dispatchEvent(new CustomEvent("arevei:api-changed")), () => window.dispatchEvent(new Event("arevei:manager-changed")),
    () => localStorage.setItem("arevei_token", "token-two")]) {
    localStorage.setItem("arevei_token", "token-one");
    await cachedGet("/workspaces/w1/setup-status");
    expect(peekCached("/workspaces/w1/setup-status")).toEqual({ ok: true });
    forget();
    expect(peekCached("/workspaces/w1/setup-status")).toBeUndefined();
  }
});

test("an answer asked for before a save is not remembered after it", async () => {
  let release;
  api.get.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
  const pending = cachedGet("/workspaces/w1/crm/settings");
  window.dispatchEvent(new CustomEvent("arevei:api-changed"));
  release({ data: { states: ["old"] } });
  await pending;
  expect(peekCached("/workspaces/w1/crm/settings")).toBeUndefined();
});

test("a failed request rejects and leaves nothing behind", async () => {
  api.get.mockRejectedValueOnce(new Error("down"));
  await expect(cachedGet("/workspaces/w1/ai-agents")).rejects.toThrow("down");
  expect(peekCached("/workspaces/w1/ai-agents")).toBeUndefined();
});
