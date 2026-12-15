import { defaultAdapter } from "@/lib/vault/default-adapter";
import type { TaskStore } from "./task-store";
import { createVaultTaskStore } from "./vault-store";

let headless: TaskStore | null = null;

/** The store a headless host uses, with no screen and no read. */
export function openTaskStore(): TaskStore {
  headless ??= createVaultTaskStore(defaultAdapter());
  return headless;
}
