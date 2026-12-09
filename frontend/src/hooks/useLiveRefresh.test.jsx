import React, { act } from "react";
import { createRoot } from "react-dom/client";
import useLiveRefresh from "./useLiveRefresh";

function Harness({ load, options }) { useLiveRefresh(load, options); return null; }
let root, container;
const setHidden = (value) => Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); setHidden(false); container = document.createElement("div"); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); jest.useRealTimers(); setHidden(false); });
const wait = (ms) => act(async () => { jest.advanceTimersByTime(ms); await Promise.resolve(); });

test("while busy it backs off: 3s, 5s, 10s, 30s, then each minute", async () => {
  const load = jest.fn().mockResolvedValue();
  await act(async () => root.render(<Harness load={load} options={{ busy: true }} />));
  expect(load).not.toHaveBeenCalled();
  await wait(3000); expect(load).toHaveBeenCalledTimes(1);
  await wait(5000); expect(load).toHaveBeenCalledTimes(2);
  await wait(10000); expect(load).toHaveBeenCalledTimes(3);
  await wait(30000); expect(load).toHaveBeenCalledTimes(4);
  await wait(60000); expect(load).toHaveBeenCalledTimes(5);
  await wait(60000); expect(load).toHaveBeenCalledTimes(6);
});

test("idle pages wait for idleMs, react to events, and stop while the tab is hidden", async () => {
  const load = jest.fn().mockResolvedValue();
  await act(async () => root.render(<Harness load={load} options={{ idleMs: 300000, events: ["arevei:follow-up-changed"] }} />));
  await wait(299000); expect(load).not.toHaveBeenCalled();
  await wait(1000); expect(load).toHaveBeenCalledTimes(1);
  await act(async () => { window.dispatchEvent(new Event("arevei:follow-up-changed")); await Promise.resolve(); });
  expect(load).toHaveBeenCalledTimes(2);
  setHidden(true); await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  await wait(3600000); expect(load).toHaveBeenCalledTimes(2);
  // Back after an hour: stale, so one refresh at once.
  setHidden(false); await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await Promise.resolve(); });
  expect(load).toHaveBeenCalledTimes(3);
});

test("no timer at all when not busy and no idleMs, or when disabled", async () => {
  const load = jest.fn().mockResolvedValue();
  await act(async () => root.render(<Harness load={load} options={{}} />));
  await wait(3600000);
  await act(async () => root.render(<Harness load={load} options={{ busy: true, enabled: false }} />));
  await wait(3600000);
  expect(load).not.toHaveBeenCalled();
});
