const KEY = "monkey-tasks.sync";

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
