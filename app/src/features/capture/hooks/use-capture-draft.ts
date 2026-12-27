import * as React from "react";
import { targetLabel } from "@/features/capture/lib/chip-labels";
import { parseCapture } from "@/features/capture/parse";
import type { CaptureFields, CaptureKind } from "@/lib/drafts/draft-file";
import { hasText, useDraft, type DraftSession } from "@/lib/drafts/use-draft";
import type { CaptureTarget, ParsedCapture } from "@/types/task";
import { todayIso } from "@/utils/dates";

const BLANK: CaptureFields = { text: "", references: [], target: null, day: null };

function dayNow(kind: CaptureKind, day: string | null): string | null {
  const typedOnToday = kind === "capture-lists" && day != null;
  return typedOnToday ? todayIso() : day;
}

export type CaptureDraft = Pick<
  DraftSession<CaptureKind>,
  "returned" | "canSend" | "sending" | "failure" | "putAway"
> & {
  text: string;
  setText: (next: string) => void;
  parsed: ParsedCapture | null;
  targets: CaptureTarget[];
  target: CaptureTarget;
  cycleTarget: () => void;
  /** The references the task will point at, by note name. */
  references: string[];
  addReference: (name: string) => void;
  removeReference: (name: string) => void;
  send: () => void;
  open: () => void;
};

/**
 * The capture draft and its send lifecycle. The text, the target pill
 * and the write behind a send live here so the sheet only renders
 * them. A send is latched while its write is in flight: the latch
 * stops a second tap on the same draft, it never greys the arrow for
 * the write. A failure keeps the draft and reports it; a successful
 * send clears it.
 */
export function useCaptureDraft({
  kind,
  targets,
  defaultTargetIndex,
  dueDay,
  onSend,
}: {
  kind: CaptureKind;
  targets: CaptureTarget[];
  defaultTargetIndex: number;
  dueDay?: string;
  onSend: (
    parsed: ParsedCapture,
    target: CaptureTarget,
    dueDay: string | undefined,
    references: string[],
  ) => void | Promise<void>;
}): CaptureDraft {
  const draft = useDraft(kind, BLANK);
  const { text, references } = draft.fields;
  const [targetIndex, setTargetIndex] = React.useState(defaultTargetIndex);

  // The target pill follows the screen's list tab. The bar itself
  // never remounts, so switching tabs does not make it jump.
  const [lastDefault, setLastDefault] = React.useState(defaultTargetIndex);
  if (lastDefault !== defaultTargetIndex) {
    setLastDefault(defaultTargetIndex);
    setTargetIndex(defaultTargetIndex);
  }

  // The chips follow the text; parsing is the one expensive step in
  // this sheet, so it is memoized.
  const parsed = React.useMemo(
    () => (text.trim() ? parseCapture(text) : null),
    [text],
  );
  const kept = hasText(draft.fields) ? draft.fields : null;
  const target = kept?.target ?? targets[targetIndex] ?? targets[0];
  const day = kept == null ? (dueDay ?? null) : dayNow(kind, kept.day);

  const change = (edit: (held: CaptureFields) => Partial<CaptureFields>) =>
    draft.change((held) => ({ target, day, ...edit(held) }));

  const send = () => {
    // The latch only stops a second tap on the same draft.
    if (draft.canSend && parsed != null) {
      draft.send(() => onSend(parsed, target, day ?? undefined, references));
    }
  };

  const addReference = (name: string) =>
    change((held) => ({ references: [...new Set([...held.references, name])] }));

  const removeReference = (name: string) =>
    change((held) => ({ references: held.references.filter((each) => each !== name) }));

  const cycleTarget = () => {
    const at = targets.findIndex(
      (each) => each.kind === target.kind && targetLabel(each) === targetLabel(target),
    );
    const next = (at + 1) % targets.length;
    setTargetIndex(next);
    change(() => ({ target: targets[next] }));
  };

  return {
    returned: draft.returned,
    canSend: draft.canSend,
    sending: draft.sending,
    failure: draft.failure,
    putAway: draft.putAway,
    text,
    setText: (next) => change(() => ({ text: next })),
    parsed,
    targets,
    target,
    cycleTarget,
    references,
    addReference,
    removeReference,
    send,
    open: () => draft.open(() => ({ day: dueDay ?? null })),
  };
}
