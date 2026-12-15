import * as SecureStore from "expo-secure-store";

const KEY = "monkey-tasks.sync";

export function readSavedConfig(): string | null {
  return SecureStore.getItem(KEY);
}

export function writeSavedConfig(text: string): void {
  SecureStore.setItem(KEY, text);
}
