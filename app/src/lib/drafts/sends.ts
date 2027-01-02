import * as React from "react";
import type { CaptureKind, Draft, DraftFields } from "./draft-file";

export type SentKind = CaptureKind | "new-note";
export type SentDraft = Draft<SentKind>;

export type Sends = {
  failed: () => SentDraft[];
  onScreen: (draft: Pick<SentDraft, "id">) => void;
  send: (draft: SentDraft) => Promise<boolean>;
};

export const SendsContext = React.createContext<Sends | null>(null);

export function useSends(): Sends {
  const sends = React.useContext(SendsContext);
  if (sends == null) {
    throw new Error("useSends needs a SendsProvider");
  }
  return sends;
}

export function isSentKind(draft: Draft): draft is SentDraft {
  return ["capture-lists", "capture-planner", "new-note"].includes(draft.kind);
}

export function wordsOf(fields: DraftFields<SentKind>): string {
  return "body" in fields
    ? JSON.stringify([fields.title, fields.body])
    : JSON.stringify([fields.text, fields.references]);
}
