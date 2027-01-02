import * as React from "react";
import { router } from "expo-router";
import { selectList } from "@/lib/selected-list";
import type { Draft } from "./draft-file";
import { listOf, routesOf } from "./returning";
import type { SentDraft, SentKind } from "./sends";

let asked: SentDraft | null = null;
const listeners = new Set<() => void>();

function ask(draft: SentDraft | null): void {
  asked = draft;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function openUnderAdd(draft: SentDraft): void {
  const list = listOf(draft);
  if (list != null) {
    selectList(list);
  }
  const routes = routesOf(draft);
  (routes.length === 0 ? ["/"] : routes).forEach((route) => router.navigate(route));
  ask(draft);
}

export function useOpenUnderAdd<K extends SentKind>(
  kind: K,
  focused: boolean,
  show: (draft: Draft<K>) => void,
): void {
  const draft = React.useSyncExternalStore(subscribe, () => asked, () => asked);
  const showIt = React.useEffectEvent(show);
  React.useEffect(() => {
    if (focused && draft?.kind === kind) {
      ask(null);
      showIt(draft as Draft<K>);
    }
  }, [draft, focused, kind]);
}
