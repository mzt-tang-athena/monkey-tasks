import * as SecureStore from "expo-secure-store";
import type { SyncConfig } from "./engine";

const KEY = "monkey-tasks.sync";

/**
 * Turn what a person typed into a server address: `http://` when no
 * scheme is given, no trailing slash. Null when it is not an address.
 */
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

/** The server and token, or null until both are saved. */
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

/**
 * Keep the config in the device's keystore. Null forgets it. The store
 * has a synchronous write and only an async delete, so forgetting
 * writes an empty value, which `loadSyncConfig` reads as no config.
 */
export function saveSyncConfig(config: SyncConfig | null): void {
  SecureStore.setItem(KEY, config === null ? "" : JSON.stringify(config));
}
