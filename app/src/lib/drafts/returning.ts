import { noteRoute } from "@/lib/inbox-notes/model";
import { TODAY_LIST, tabOf } from "@/lib/list-tabs";
import { keepDraft, keptDrafts, type Draft, type DraftKind } from "./draft-file";

export const RETURN_SETTLED_MS = 1000;

const sending = new Set<number>();
let returning: number | null = null;

export function isSending({ id }: Draft): boolean {
  return sending.has(id);
}

export function markSending({ id }: Draft): () => void {
  sending.add(id);
  return () => sending.delete(id);
}

export function waitingDraft<K extends DraftKind>(kind: K): Draft<K> | undefined {
  return waitingDrafts().find((draft): draft is Draft<K> => draft.kind === kind);
}

export function waitingDrafts(): Draft[] {
  return keptDrafts().filter((draft) => !isSending(draft));
}

export function failedDrafts<K extends DraftKind>(...kinds: K[]): Draft<K>[] {
  return waitingDrafts().filter(
    (draft): draft is Draft<K> =>
      draft.failure != null && (kinds as DraftKind[]).includes(draft.kind),
  );
}

export function startReturn(): Draft | null {
  const draft = waitingDrafts().find(({ open }) => open);
  const returns = draft != null && keepDraft({ ...draft, open: false });
  returning = returns ? draft.id : null;
  return returns ? draft : null;
}

export function returnedDraft<K extends DraftKind>(kind: K): Draft<K> | null {
  const draft = waitingDrafts().find(
    (each): each is Draft<K> => each.kind === kind && each.id === returning,
  );
  return draft == null ? null : { ...draft, open: true };
}

export function endReturn(): void {
  returning = null;
}

export function putDraftsAway(): void {
  endReturn();
  waitingDrafts()
    .filter(({ open }) => open)
    .forEach((draft) => keepDraft({ ...draft, open: false }));
}

export function listOf({ kind, fields }: Draft): string | null {
  if (kind !== "capture-lists" || !("target" in fields)) {
    return null;
  }
  if (fields.day != null) {
    return TODAY_LIST;
  }
  return fields.target == null ? null : tabOf(fields.target);
}

export function routesOf({ kind, fields }: Draft): string[] {
  if (kind === "capture-planner") {
    return ["day" in fields && fields.day != null ? `/planner?day=${fields.day}` : "/planner"];
  }
  if (kind === "inbox-note" && "uri" in fields) {
    return ["/inbox", noteRoute(fields.uri)];
  }
  return kind === "new-note" ? ["/inbox"] : [];
}
