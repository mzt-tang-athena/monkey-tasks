const KEY = "monkey-tasks.sync";

// The browser has no keystore. The token sits in this origin's local
// storage, which only this app's pages can read.
export function readSavedConfig(): string | null {
  return globalThis.localStorage.getItem(KEY);
}

export function writeSavedConfig(text: string): void {
  if (text === "") {
    globalThis.localStorage.removeItem(KEY);
    return;
  }
  globalThis.localStorage.setItem(KEY, text);
}
