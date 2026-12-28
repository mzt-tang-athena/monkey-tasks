import * as React from "react";
import { targetLabel } from "@/features/capture/lib/chip-labels";
import { parseCapture } from "@/features/capture/parse";
import type { CaptureFields, CaptureKind } from "@/lib/drafts/draft-file";
import { useDraft, type DraftSession } from "@/lib/drafts/use-draft";
import type { CaptureTarget, ParsedCapture } from "@/types/task";
import { todayIso } from "@/utils/dates";

const BLANK: CaptureFields = { text: "", references: [], target: null, day: null };

function isSame(a: CaptureTarget, b: CaptureTarget | null): boolean {
  return b != null && a.kind === b.kind && targetLabel(a) === targetLabel(b);
}

export type CaptureDraft = Pick<
  DraftSession<CaptureKind>,
  "returned" | "canSend" | "sending" | "putAway"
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
  const screenList = targets[defaultTargetIndex] ?? targets[0];
  const draft = useDraft(kind, BLANK, async (fields) => {
    const sentAt = fields.sentAt == null ? new Date() : new Date(fields.sentAt);
    const sent = parseCapture(fields.text, sentAt);
    const to = fields.target ?? screenList;
    const due = to.kind === "today" ? todayIso(sentAt) : fields.day ?? undefined;
    if (sent != null) {
      await onSend(sent, to, due, fields.references);
    }
  });
  const { text, references } = draft.fields;
  const [lastScreenList, setLastScreenList] = React.useState(screenList);
  const [pick, setPick] = React.useState(draft.fields.target);
  if (!isSame(screenList, lastScreenList)) {
    setLastScreenList(screenList);
    setPick(null);
  }
  const target =
    targets.find((each) => isSame(each, draft.fields.target)) ??
    targets.find((each) => isSame(each, pick)) ??
    screenList;

  // The chips follow the text; parsing is the one expensive step in
  // this sheet, so it is memoized.
  const parsed = React.useMemo(
    () => (text.trim() ? parseCapture(text) : null),
    [text],
  );
  const day = dueDay ?? null;

  const change = (edit: (held: CaptureFields) => Partial<CaptureFields>) =>
    draft.change((held) => ({
      target: held.target ?? target,
      day,
      sentAt: undefined,
      ...edit(held),
    }));

  const send = () => {
    // The latch only stops a second tap on the same draft.
    if (draft.canSend && parsed != null) {
      draft.send(() => ({ target, day, sentAt: Date.now() }));
    }
  };

  const addReference = (name: string) =>
    change((held) => ({ references: [...new Set([...held.references, name])] }));

  const removeReference = (name: string) =>
    change((held) => ({ references: held.references.filter((each) => each !== name) }));

  const cycleTarget = () => {
    const next = targets[(targets.indexOf(target) + 1) % targets.length];
    setPick(next);
    change(() => ({ target: next }));
  };

  return {
    returned: draft.returned,
    canSend: draft.canSend,
    sending: draft.sending,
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
    open: () => draft.open(() => ({ day })),
  };
}
