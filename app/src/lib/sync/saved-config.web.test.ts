import { beforeEach, describe, expect, it, vi } from "vitest";
import { readSavedConfig, writeSavedConfig } from "./saved-config.web";

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
});

describe("the browser's saved config", () => {
  it("is none until something is saved", () => {
    expect(readSavedConfig()).toBeNull();
  });

  it("keeps the text in local storage", () => {
    writeSavedConfig('{"url":"https://athena","token":"t"}');
    expect(readSavedConfig()).toBe('{"url":"https://athena","token":"t"}');
  });

  it("removes the key on an empty text, so nothing blank stays behind", () => {
    writeSavedConfig("x");
    writeSavedConfig("");
    expect(readSavedConfig()).toBeNull();
    expect(store.size).toBe(0);
  });
});
