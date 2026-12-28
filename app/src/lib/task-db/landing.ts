import {
  applyPull,
  Clock,
  type Db,
  type PullResponse,
} from "@mzt-tang-athena/schemas";

export type Landing = { reply: PullResponse; node: string; now: number };

export function land(db: Db, { reply, node, now }: Landing): void {
  applyPull(db, new Clock(db, node, { now: () => now }), reply);
}
