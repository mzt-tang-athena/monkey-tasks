import { router } from "expo-router";

/**
 * Open a task the way its row does, from one encoded uri segment. With
 * `picker`, the editor opens on that picker.
 */
export function openTask(uri: string, options?: { picker?: "due" }): void {
  const path = `/task/${encodeURIComponent(uri)}`;
  router.push(options?.picker == null ? path : `${path}?picker=${options.picker}`);
}
