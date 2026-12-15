import * as SecureStore from "expo-secure-store";
import type { SyncConfig } from "./engine";

const KEY = "monkey-tasks.sync";

export function normalizeServerUrl(input: string): string | null {
  const text = input.trim();
  if (text === "") {
    return null;
  }
  const withScheme = /^https?:\/\//i.test(text) ? text : `http://${text}`;
  try {
    const url = new URL(withScheme);
    if (url.hostname === "") {
      return null;
    }
    return `${url.protocol}//${url.host}${url.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function loadSyncConfig(): SyncConfig | null {
  try {
    const saved = SecureStore.getItem(KEY);
    if (saved === null) {
      return null;
    }
    const parsed = JSON.parse(saved) as Partial<SyncConfig>;
    return typeof parsed.url === "string" &&
      typeof parsed.token === "string" &&
      parsed.url !== "" &&
      parsed.token !== ""
      ? { url: parsed.url, token: parsed.token }
      : null;
  } catch {
    return null;
  }
}

export function saveSyncConfig(config: SyncConfig | null): void {
  SecureStore.setItem(KEY, config === null ? "" : JSON.stringify(config));
}
