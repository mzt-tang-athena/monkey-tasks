/**
 * The last actions the app ran, for the crash report. The ring lives
 * in memory only: a breadcrumb is context for the next crash, not a
 * log of its own. A detail is a task title, a list name or a lane job
 * number, never a note body.
 *
 * Each breadcrumb also goes to the app log, so a crash's context is
 * readable from a release APK. `lane` is one vault write, numbered in
 * order, `press` is who ran a reminder press, `read` says a read
 * waited for a write or ran again after one, and `write` names a note
 * file the app changed. It never names a new note, because the user
 * typed that name.
 */
export type BreadcrumbKind =
  | "tick"
  | "open"
  | "tab"
  | "drag-start"
  | "drag-drop"
  | "lane"
  | "press"
  | "read"
  | "write";

export type Breadcrumb = {
  at: string;
  kind: BreadcrumbKind;
  detail?: string;
};

export const BREADCRUMB_LIMIT = 20;
const DETAIL_LIMIT = 80;

const ring: Breadcrumb[] = [];

function clean(detail: string | undefined): string | undefined {
  if (detail == null) {
    return undefined;
  }
  const text = detail.replace(/\s+/g, " ").trim().slice(0, DETAIL_LIMIT);
  return text === "" ? undefined : text;
}

/** Add one action to the ring, dropping the oldest past the limit. */
export function recordBreadcrumb(
  kind: BreadcrumbKind,
  detail?: string,
  at: Date = new Date(),
): void {
  const text = clean(detail);
  ring.push({ at: at.toISOString(), kind, detail: text });
  // The app log carries the same sequence, so a release APK's log
  // shows the order even when no crash was caught.
  console.log(`breadcrumb ${kind}${text == null ? "" : ` ${text}`}`);
  if (ring.length > BREADCRUMB_LIMIT) {
    ring.shift();
  }
}

/** The ring, oldest first. Callers get a copy. */
export function readBreadcrumbs(): Breadcrumb[] {
  return ring.map((crumb) => ({ ...crumb }));
}

export function resetBreadcrumbs(): void {
  ring.length = 0;
}
