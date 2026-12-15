import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());

vi.mock("expo-secure-store", () => ({
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
}));

import { loadSyncConfig, normalizeServerUrl, saveSyncConfig } from "./config";

beforeEach(() => store.clear());

describe("normalizeServerUrl", () => {
  it.each([
    ["100.124.248.125:8790", "http://100.124.248.125:8790"],
    ["http://athena.tail1234.ts.net:8790/", "http://athena.tail1234.ts.net:8790"],
    ["  https://tasks.example.com  ", "https://tasks.example.com"],
    ["10.0.2.2:8791", "http://10.0.2.2:8791"],
  ])("reads %s as %s", (typed, address) => {
    expect(normalizeServerUrl(typed)).toBe(address);
  });

  it.each(["", "   ", "http://", "not a url"])("refuses %j", (typed) => {
    expect(normalizeServerUrl(typed)).toBeNull();
  });
});

describe("the saved config", () => {
  it("is none until both fields are saved", () => {
    expect(loadSyncConfig()).toBeNull();
  });

  it("reads back what was saved, from the secure store", () => {
    saveSyncConfig({ url: "http://athena:8790", token: "secret-token" });
    expect(loadSyncConfig()).toEqual({
      url: "http://athena:8790",
      token: "secret-token",
    });
    expect(store.size).toBe(1);
  });

  it("forgets on null", () => {
    saveSyncConfig({ url: "http://athena:8790", token: "secret-token" });
    saveSyncConfig(null);
    expect(loadSyncConfig()).toBeNull();
  });

  it("treats a damaged value as none", () => {
    store.set("monkey-tasks.sync", "{broken");
    expect(loadSyncConfig()).toBeNull();
    store.set("monkey-tasks.sync", JSON.stringify({ url: "x" }));
    expect(loadSyncConfig()).toBeNull();
  });
});
