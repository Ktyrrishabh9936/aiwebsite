import React, { act } from "react";
import { createRoot } from "react-dom/client";
import ThemePicker from "./ThemePicker";

let root, container, value, onChange;
const render = () => act(() => { root.render(<ThemePicker kind="booking" value={value} onChange={onChange} />); });
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  value = { mode: "auto", accent: "#FF5A1F", radius: "rounded", font: "inherit" };
  onChange = jest.fn((patch) => { value = { ...value, ...patch }; });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

test("modes are cards and custom shows background and text pickers", async () => {
  await render();
  expect(container.querySelectorAll('[role="radio"][aria-checked="true"]')[0].textContent).toContain("Auto");
  expect(container.textContent).not.toContain("Background");
  const custom = [...container.querySelectorAll(".tp-mode")].find((node) => node.textContent.includes("Custom"));
  await act(async () => custom.click());
  expect(onChange).toHaveBeenCalledWith({ mode: "custom" });
  await render();
  expect(container.textContent).toContain("Background");
  expect(container.textContent).toContain("Text");
});

test("colour codes stay hidden until the colour panel opens", async () => {
  await render();
  expect(container.querySelector("input.cp-code")).toBeNull();
  await act(async () => container.querySelector(".cp-btn").click());
  expect(container.querySelector("input.cp-code").value).toBe("#FF5A1F");
  const swatch = container.querySelector('.cp-swatch[aria-label="#2563EB"]');
  await act(async () => swatch.click());
  expect(onChange).toHaveBeenCalledWith({ accent: "#2563EB" });
  expect(container.querySelector(".cp-pop")).toBeNull();
});

test("a hard-to-read custom combination offers a fix", async () => {
  value = { mode: "custom", accent: "#FFFF66", background: "#FFFFFF", text: "#EEEEEE", radius: "rounded", font: "inherit" };
  await render();
  const fix = [...container.querySelectorAll("button")].find((node) => node.textContent === "Fix it");
  expect(fix).toBeTruthy();
  await act(async () => fix.click());
  expect(onChange.mock.calls[0][0].text).not.toBe("#EEEEEE");
});

test("corners change the preview", async () => {
  await render();
  await act(async () => container.querySelector('[aria-label="Round"]').click());
  expect(onChange).toHaveBeenCalledWith({ radius: "pill" });
});
