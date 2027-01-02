import * as React from "react";
import { dropDraft, keepDraft, nextDraftId, type Draft, type DraftFields } from "./draft-file";
import { RETURN_SETTLED_MS, endReturn, returnedDraft, waitingDraft } from "./returning";
import { useSends, wordsOf, type SentKind } from "./sends";

function newDraft<K extends SentKind>(kind: K, fields: DraftFields<K>): Draft<K> {
  return { kind, id: nextDraftId(), place: "closed", fields };
}

function hasText(fields: DraftFields<SentKind>): boolean {
  const typed = "body" in fields ? fields.title + fields.body : fields.text;
  return typed.trim() !== "";
}

type Edit<K extends SentKind> = (fields: DraftFields<K>) => Partial<DraftFields<K>>;

export type DraftSession<K extends SentKind> = {
  fields: DraftFields<K>;
  returned: boolean;
  canSend: boolean;
  sending: boolean;
  open: (edit?: Edit<K>) => void;
  take: (draft: Draft<K>) => void;
  change: (edit: Edit<K>) => void;
  putAway: () => void;
  send: (edit?: Edit<K>) => void;
};

export function useDraft<K extends SentKind>(kind: K, blank: DraftFields<K>): DraftSession<K> {
  const sends = useSends();
  const [returned] = React.useState(() => returnedDraft(kind));
  const [first] = React.useState(() => returned ?? newDraft(kind, blank));
  const [fields, setFields] = React.useState(first.fields);
  const [sending, setSending] = React.useState(false);

  const [session] = React.useState(() => {
    let held = first;
    let copy: Draft<K> | null = null;
    const failedTwin = () =>
      sends
        .failed()
        .find((each) => each.kind === kind && wordsOf(each.fields) === wordsOf(held.fields));
    const save = () => {
      if (hasText(held.fields) && failedTwin() == null) {
        keepDraft(held);
      } else {
        dropDraft(held);
      }
    };
    const show = (draft: Draft<K>) => {
      held = draft;
      setFields(draft.fields);
    };
    const showCopy = () => {
      copy = newDraft(kind, held.fields);
      show(copy);
      return copy;
    };
    const change = (edit: Edit<K>) => {
      const fields = { ...held.fields, ...edit(held.fields), sentAt: undefined };
      show({ ...held, place: "open", fields });
      save();
    };
    const nextUnderAdd = (): Draft<K> => {
      const waiting = waitingDraft(kind);
      return waiting != null && waiting.failure == null
        ? waiting
        : newDraft(kind, waiting?.fields ?? blank);
    };

    return {
      change,
      open: (edit: Edit<K> = () => ({})) => {
        if (held === copy || !hasText(held.fields)) {
          held = nextUnderAdd();
        }
        sends.onScreen(held);
        change(edit);
      },
      take: (draft: Draft<K>) => {
        held = draft;
        sends.onScreen(held);
        change(() => ({}));
      },
      putAway: () => {
        show({ ...held, place: "closed" });
        save();
        if (failedTwin() != null) {
          showCopy();
        }
      },
      saveIfOpen: () => held.place === "open" && save(),
      send: async (edit: Edit<K> = () => ({})) => {
        change(edit);
        const sent = { ...held, id: failedTwin()?.id ?? held.id };
        const shown = showCopy();
        setSending(true);
        const landed = await sends.send(sent);
        setSending(false);
        if (landed && held === shown) {
          show(newDraft(kind, blank));
        }
      },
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
    ...session,
  };
}
