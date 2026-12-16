import { describe, expect, it, vi } from "vitest";

const notifications = vi.hoisted(() => ({
  presented: [] as unknown[],
}));

vi.mock("expo-notifications", () => ({
  DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
  SchedulableTriggerInputTypes: { DATE: "date" },
  AndroidImportance: { MAX: 5, DEFAULT: 3 },
  AndroidAudioUsage: { ALARM: 4 },
  AndroidAudioContentType: { SONIFICATION: 4 },
  setNotificationHandler: () => undefined,
  getPresentedNotificationsAsync: async () => notifications.presented,
}));

import {
  isButtonPayload,
  listDeliveredDetailed,
  readTaskResponse,
} from "./notifications";

const DEFAULT = "expo.modules.notifications.actions.DEFAULT";
const URI = "content://vault/Tasks/Call%20Mum.md";

function payload(content: Record<string, unknown>, actionIdentifier: string) {
  return {
    actionIdentifier,
    notification: {
      date: 1,
      request: { identifier: "alert:abc:0", content: { title: "Call Mum", ...content } },
    },
  };
}

describe("readTaskResponse", () => {
  it("reads the data a background task gets as JSON text", () => {
    const dataString = JSON.stringify({ taskId: URI, base: 5, weight: "harsh" });

    expect(readTaskResponse(payload({ dataString }, "done"))).toEqual({
      taskId: URI,
      base: 5,
      name: "Call Mum",
      button: "done",
    });
  });

  it("reads data that is already an object", () => {
    expect(
      readTaskResponse(payload({ data: { taskId: URI } }, "done")),
    ).toMatchObject({ taskId: URI, button: "done" });
  });

  it("reads a ring scheduled before the rename, by uri", () => {
    const dataString = JSON.stringify({ uri: URI, base: 5, weight: "quiet" });

    expect(readTaskResponse(payload({ dataString }, "done"))).toEqual({
      taskId: URI,
      base: 5,
      name: "Call Mum",
      button: "done",
    });
  });

  it("reads a tap on the notification as no button", () => {
    const response = readTaskResponse(
      payload({ dataString: JSON.stringify({ taskId: URI }) }, DEFAULT),
    );

    expect(response).not.toBeNull();
    expect(response?.button).toBeUndefined();
  });

  it("reads nothing from data that is not a task's", () => {
    expect(readTaskResponse(payload({ dataString: "not json" }, "done"))).toBeNull();
    expect(readTaskResponse(payload({ dataString: "{}" }, "done"))).toBeNull();
    expect(readTaskResponse({ remote: true })).toBeNull();
    expect(readTaskResponse(null)).toBeNull();
  });
});

describe("isButtonPayload", () => {
  it("is true for a button and false for a tap or other data", () => {
    expect(isButtonPayload(payload({}, "done"))).toBe(true);
    expect(isButtonPayload(payload({}, DEFAULT))).toBe(false);
    expect(isButtonPayload({ remote: true })).toBe(false);
  });
});

describe("listDeliveredDetailed", () => {
  it("reads an old delivered ring's uri as its task id", async () => {
    notifications.presented = [
      {
        request: {
          identifier: "alert:old:5",
          content: {
            data: { uri: URI, base: 5, weight: "quiet", buttons: "full" },
          },
        },
      },
    ];

    await expect(listDeliveredDetailed()).resolves.toEqual([
      {
        id: "alert:old:5",
        data: { taskId: URI, base: 5, weight: "quiet", buttons: "full" },
      },
    ]);
  });
});
