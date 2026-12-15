import type { SyncConfig } from "./engine";
import { readSavedConfig, writeSavedConfig } from "./saved-config";

// A page served over https blocks calls to http, so a bare address in a
// browser takes the page's own scheme. A phone has no page.
function pageScheme(): "http" | "https" {
  return typeof location !== "undefined" && location.protocol === "https:"
    ? "https"
    : "http";
}

// The tasks server also serves the web build, so a page's own origin is
// the likeliest server address. A phone has no page.
export function suggestedServerUrl(): string {
  return typeof location !== "undefined" && /^https?:$/.test(location.protocol)
    ? location.origin
    : "";
}

export function normalizeServerUrl(
  input: string,
  scheme: "http" | "https" = pageScheme(),
): string | null {
  const text = input.trim();
  if (text === "") {
    return null;
  }
  const withScheme = /^https?:\/\//i.test(text) ? text : `${scheme}://${text}`;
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
    const saved = readSavedConfig();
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
  writeSavedConfig(config === null ? "" : JSON.stringify(config));
}
