import * as React from "react";
import type { UnsavedEntry } from "@/lib/unsaved/queue";
import { UnsavedContext } from "@/lib/unsaved/use-report-unsaved";
import {
  dropDraft,
  failureOf,
  keepDraft,
  nextDraftId,
  type Draft,
  type DraftFields,
  type DraftKind,
  type Failure,
} from "./draft-file";
import {
  RETURN_SETTLED_MS,
  endReturn,
  failedDrafts,
  isSending,
  markSending,
  returnedDraft,
  waitingDraft,
} from "./returning";

function newDraft<K extends DraftKind>(kind: K, fields: DraftFields<K>): Draft<K> {
  return { kind, id: nextDraftId(), open: false, fields };
}

function ownerOf({ kind, id }: Draft): string {
  return `${kind}-${id}`;
}

function hasText(fields: DraftFields<DraftKind>): boolean {
  const typed = "body" in fields ? fields.title + fields.body : fields.text;
  return typed.trim() !== "";
}

function save(draft: Draft): void {
  if (hasText(draft.fields)) {
    keepDraft(draft);
  } else {
    dropDraft(draft);
  }
}

const NAMES: { [K in DraftKind]?: { retry: string; dismiss: string } } = {
  "new-note": { retry: "retry note capture", dismiss: "dismiss note failure" },
};
const CAPTURE_NAMES = { retry: "retry capture", dismiss: "dismiss capture failure" };

function nameOf(fields: DraftFields<DraftKind>): string {
  const typed = "body" in fields ? fields.title.trim() || fields.body : fields.text;
  return typed.trim().split("\n")[0];
}

type Edit<K extends DraftKind> = (fields: DraftFields<K>) => Partial<DraftFields<K>>;

export type DraftSession<K extends DraftKind> = {
  fields: DraftFields<K>;
  returned: boolean;
  canSend: boolean;
  sending: boolean;
  open: (edit?: Edit<K>) => void;
  change: (edit: Edit<K>) => void;
  putAway: () => void;
  send: (edit?: Edit<K>) => void;
};

export function useDraft<K extends DraftKind>(
  kind: K,
  blank: DraftFields<K>,
  write: (fields: DraftFields<K>) => unknown,
): DraftSession<K> {
  const report = React.useContext(UnsavedContext);
  const latestWrite = React.useRef(write);
  React.useLayoutEffect(() => {
    latestWrite.current = write;
  });
  const [returned] = React.useState(() => returnedDraft(kind));
  const [first] = React.useState(() => returned ?? newDraft(kind, blank));
  const [fields, setFields] = React.useState(first.fields);
  const [sending, setSending] = React.useState(false);

  const [session] = React.useState(() => {
    let held = first;
    const put = (draft: Draft<K>) => {
      if (draft.id === held.id) {
        held = draft;
        setFields(draft.fields);
      }
      save(draft);
      tell(draft);
    };
    const hold = (draft: Draft<K>) => {
      held = draft;
      put(draft);
    };
    const tell = (draft: Draft<K>) =>
      report(
        ownerOf(draft),
        draft.failure == null || !hasText(draft.fields) ? [] : [entryOf(draft, draft.failure)],
      );
    const entryOf = (draft: Draft<K>, failure: Failure): UnsavedEntry => {
      const name = nameOf(draft.fields);
      const names = NAMES[kind] ?? CAPTURE_NAMES;
      return {
        key: ownerOf(draft),
        failedAt: failure.at,
        message: `${name} is not saved.`,
        quote: name,
        reason: failure.message,
        actions: [
          { label: "Retry", accessibilityLabel: names.retry, onPress: () => void run(draft) },
          {
            label: "Dismiss",
            accessibilityLabel: names.dismiss,
            onPress: () => put({ ...draft, open: false, failure: undefined }),
          },
        ],
      };
    };
    const change = (edit: Edit<K>) =>
      hold({ ...held, open: true, fields: { ...held.fields, ...edit(held.fields) } });

    const run = async (sent: Draft<K>) => {
      if (isSending(sent)) {
        return;
      }
      const settle = markSending(sent);
      setSending(true);
      report(ownerOf(sent), []);
      try {
        await latestWrite.current(sent.fields);
        dropDraft(sent);
        if (held.id === sent.id) {
          hold(newDraft(kind, blank));
        }
      } catch (error) {
        put({ ...sent, failure: failureOf(error) });
      } finally {
        settle();
        setSending(false);
      }
    };

    return {
      change,
      open: (edit: Edit<K> = () => ({})) => {
        if (!hasText(held.fields) || isSending(held)) {
          held = waitingDraft(kind) ?? newDraft(kind, blank);
        }
        change(edit);
      },
      putAway: () => hold({ ...held, open: false }),
      saveIfOpen: () => held.open && save(held),
      send: (edit: Edit<K> = () => ({})) => {
        change(edit);
        void run(held);
      },
      tellAll: () => failedDrafts(kind).forEach(tell),
    };
  });

  React.useEffect(() => session.tellAll(), [session]);

  React.useEffect(() => {
    if (returned == null) {
      return;
    }
    const timer = setTimeout(() => {
      endReturn();
      session.saveIfOpen();
    }, RETURN_SETTLED_MS);
    return () => clearTimeout(timer);
  }, [returned, session]);

  return {
    fields,
    returned: returned != null,
    canSend: hasText(fields) && !sending,
    sending,
    ...session,
  };
}
