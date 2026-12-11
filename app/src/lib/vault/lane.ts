import { recordBreadcrumb } from "@/lib/breadcrumbs";
import type { VaultReader, VaultWriter } from "./adapter";
import { writerOf } from "./writer";

/**
 * The one lane for note writes (ADR
 * 20261210-how-the-app-writes-the-vault). Every vault write runs here,
 * one job at a time, in call order, whichever queue asked for it: the
 * vault queue's mutations, the Journal, the Inbox and the reminder
 * presses. It needs no React and no query client, so a press on a
 * killed app writes through the same lane a tap does.
 *
 * The lane never waits for a read or for a listener. A read waits for
 * the lane instead, and the listener only defers a read, so no wait can
 * loop.
 *
 * A job never starts another job: a nested job would wait behind the
 * one that awaits it.
 */

/** What a listener hears. Idle means no job runs and none waits. */
export type LaneEvent =
  | {
      state: "start";
      label: string;
      n: number;
      /** True for a press: the cached task read must be deferred. */
      defersTaskRead: boolean;
    }
  | { state: "idle" };

export type LaneListener = (event: LaneEvent) => void;

/** One queued turn. It settles its own promise, so it never rejects. */
type Job = {
  label: string;
  defersTaskRead: boolean;
  run: () => Promise<void>;
};

/** What a job tells the bridge. Only a press defers the task read. */
export type LaneJobOptions = { defersTaskRead?: boolean };

const listeners = new Set<LaneListener>();
const queue: Job[] = [];
let running = false;
let number = 0;

/** Tell this listener when a job starts and when the lane goes idle. */
export function onLaneEvent(listener: LaneListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True while a job runs or one waits. */
export function laneBusy(): boolean {
  return running || queue.length > 0;
}

function announce(event: LaneEvent): void {
  for (const listener of listeners) {
    try {
      // A listener never holds the lane: it defers a read and returns.
      listener(event);
    } catch {
      // A broken listener cannot take a write down with it.
    }
  }
}

function pump(): void {
  if (running) {
    return;
  }
  const next = queue.shift();
  if (next == null) {
    announce({ state: "idle" });
    return;
  }
  running = true;
  number += 1;
  recordBreadcrumb("lane", `#${number} ${next.label}`);
  announce({
    state: "start",
    label: next.label,
    n: number,
    defersTaskRead: next.defersTaskRead,
  });
  void next.run().then(() => {
    running = false;
    pump();
  });
}

/**
 * Run one note write in the lane. The job gets the writer; nothing
 * outside the lane does. The lane starts the job once every one before
 * it has settled, so two writes never touch the vault at once.
 */
export function runInLane<T>(
  label: string,
  reader: VaultReader,
  job: (writer: VaultWriter) => Promise<T>,
  options: LaneJobOptions = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    queue.push({
      label,
      defersTaskRead: options.defersTaskRead ?? false,
      run: async () => {
        try {
          resolve(await job(writerOf(reader)));
        } catch (error) {
          reject(error);
        }
      },
    });
    pump();
  });
}

/** Drop the queue and its listeners. Tests call this between cases. */
export function resetLane(): void {
  queue.length = 0;
  listeners.clear();
  running = false;
  number = 0;
}
