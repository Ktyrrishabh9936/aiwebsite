import React, { act } from "react";
import { createRoot } from "react-dom/client";
import api from "../lib/api";
import useReminderNotifications, { dayWindow } from "./useReminderNotifications";

jest.mock("../lib/api", () => ({ __esModule: true, default: { get: jest.fn() } }));

function Harness({ navigate }) {
  useReminderNotifications("ws", navigate);
  return null;
}

test("notifies once when a reminder becomes due and opens reminders on click", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  const originalNotification = window.Notification;
  const notification = { close: jest.fn() };
  const MockNotification = jest.fn(() => notification);
  MockNotification.permission = "granted";
  Object.defineProperty(window, "Notification", { configurable: true, value: MockNotification });
  const focus = jest.spyOn(window, "focus").mockImplementation(() => {});
  const dueAt = new Date(Date.now() - 30000).toISOString();
  api.get.mockResolvedValue({ data: { items: [{ id: "reminder-1", title: "Call lead", lead_name: "Asha", scheduled_time: dueAt }], total: 1 } });
  const navigate = jest.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Harness navigate={navigate} />));
    expect(MockNotification).toHaveBeenCalledTimes(1);
    expect(MockNotification.mock.calls[0][0]).toBe("Follow-up: Call lead");
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(MockNotification).toHaveBeenCalledTimes(1);
    notification.onclick();
    expect(navigate).toHaveBeenCalledWith("/app/w/ws/follow-ups");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    focus.mockRestore();
    Object.defineProperty(window, "Notification", { configurable: true, value: originalNotification });
    jest.clearAllMocks();
  }
});

test("reads today's follow-ups once and alerts a later one from a local timer", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  localStorage.clear();
  const originalNotification = window.Notification;
  const MockNotification = jest.fn(() => ({ close: jest.fn() }));
  MockNotification.permission = "granted";
  Object.defineProperty(window, "Notification", { configurable: true, value: MockNotification });
  const later = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  api.get.mockResolvedValue({ data: { items: [{ id: "r2", title: "Send quote", lead_name: "Ravi", scheduled_time: later }], total: 1 } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Harness navigate={jest.fn()} />));
    expect(api.get).toHaveBeenCalledTimes(1);
    const { params } = api.get.mock.calls[0][1];
    expect(params).toEqual(expect.objectContaining({ status: "pending", ...dayWindow() }));
    expect(MockNotification).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(5 * 60 * 1000 + 10); });
    expect(MockNotification).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    jest.useRealTimers();
    Object.defineProperty(window, "Notification", { configurable: true, value: originalNotification });
    jest.clearAllMocks();
  }
});
