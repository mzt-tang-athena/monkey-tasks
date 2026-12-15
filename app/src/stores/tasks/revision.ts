export { taskRevision } from "@/lib/vault/revision";

let optimistic = 0;

/** A fresh token for an optimistic row, distinct from a stored revision. */
export function optimisticRevision(): string {
  optimistic += 1;
  return `optimistic:${optimistic}`;
}
