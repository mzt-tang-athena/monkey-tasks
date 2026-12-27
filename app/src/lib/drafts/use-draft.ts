import * as React from "react";
import {
  dropDraft,
  keepDraft,
  type Draft,
  type DraftFields,
  type DraftKind,
} from "./draft-file";
import { endReturn, isSending, markSending, returnedDraft, waitingDraft } from "./returning";

const RETURN_SETTLED_MS = 1000;

let lastId = 0;

function newDraft<K extends DraftKind>(kind: K, fields: DraftFields<K>): Draft<K> {
  lastId = Math.max(lastId + 1, Date.now());
  return { kind, id: lastId, open: false, fields };
}

export function hasText(fields: DraftFields<DraftKind>): boolean {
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

type Failure = { message: string; retry: () => void; dismiss: () => void };
type Edit<K extends DraftKind> = (fields: DraftFields<K>) => Partial<DraftFields<K>>;

export type DraftSession<K extends DraftKind> = {
  fields: DraftFields<K>;
  returned: boolean;
  canSend: boolean;
  sending: boolean;
  failure: Failure | null;
  open: (edit?: Edit<K>) => void;
  change: (edit: Edit<K>) => void;
  putAway: () => void;
  send: (write: () => unknown) => void;
};

export function useDraft<K extends DraftKind>(kind: K, blank: DraftFields<K>): DraftSession<K> {
  const [returned] = React.useState(() => returnedDraft(kind));
  const [first] = React.useState(() => returned ?? newDraft(kind, blank));
  const [fields, setFields] = React.useState(first.fields);
  const [sending, setSending] = React.useState(false);
  const [failure, setFailure] = React.useState<Failure | null>(null);

  const [session] = React.useState(() => {
    let held = first;
    const hold = (draft: Draft<K>) => {
      held = draft;
      setFields(draft.fields);
      save(draft);
    };
    const change = (edit: Edit<K>) =>
      hold({ ...held, open: true, fields: { ...held.fields, ...edit(held.fields) } });

    const run = async (sent: Draft<K>, write: () => unknown) => {
      const settle = markSending(sent);
      setSending(true);
      try {
        await write();
        dropDraft(sent);
        setFailure(null);
        if (held.id === sent.id) {
          hold(newDraft(kind, blank));
        }
      } catch (error) {
        setFailure({
          message: error instanceof Error ? error.message : String(error),
          retry: () => {
            if (!isSending(sent)) {
              void run(sent, write);
            }
          },
          dismiss: () => {
            setFailure(null);
            save({ ...sent, open: false });
          },
        });
      } finally {
        settle();
        setSending(false);
      }
    };

    return {
      change,
      open: (edit: Edit<K> = () => ({})) => {
        setFailure(null);
        if (!hasText(held.fields) || isSending(held)) {
          held = waitingDraft(kind) ?? newDraft(kind, blank);
        }
        change(edit);
      },
      putAway: () => hold({ ...held, open: false }),
      saveIfOpen: () => held.open && save(held),
      send: (write: () => unknown) => void run(held, write),
    };
  });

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
    failure,
    ...session,
  };
}
