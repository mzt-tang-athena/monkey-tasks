import * as React from "react";
import type { BarState } from "@/components/bottom-bar/bottom-bar";
import { useOpenUnderAdd } from "@/lib/drafts/open-under-add";
import { useDraft } from "@/lib/drafts/use-draft";
import { useProgress, type Progress } from "@/lib/motion/progress";
import { motion } from "@/lib/motion/tokens";

const BLANK = { title: "", body: "" };

export type NoteSheetState = {
  /** The user's intent: the sheet shows. */
  open: boolean;
  /** The sheet is in the tree. It stays there while its exit plays. */
  mounted: boolean;
  title: string;
  body: string;
  /** The optional title field is revealed. */
  titleOpen: boolean;
  setTitle: (title: string) => void;
  setBody: (body: string) => void;
  revealTitle: () => void;
  canSend: boolean;
  sending: boolean;
  /** 0 closed to 1 open. The sheet, its scrim and the bar share it. */
  progress: Progress;
  /** The Add button: opens the sheet, or closes it when it is open. */
  toggle: () => void;
  close: () => void;
  send: () => void;
};

/**
 * The note sheet's state: open and mounted, the one clock and the draft.
 *
 * The body takes the focus and the title stays behind a quiet reveal,
 * so the fast path is a body and no title. Send leaves in one motion:
 * the sheet closes on the same frame the keyboard drops, and the file
 * is written behind it. A failed write raises the toast and keeps the
 * exact draft for Retry.
 */
export function useNoteSheet({
  bar,
  focused,
}: {
  bar: BarState;
  /** The tab shows. The sheet belongs to its tab. */
  focused: boolean;
}): NoteSheetState {
  const draft = useDraft("new-note", BLANK);
  const { title, body } = draft.fields;
  const [titleOpen, setTitleOpen] = React.useState(false);

  const [open, setOpenState] = React.useState(draft.returned);
  const [mounted, setMounted] = React.useState(draft.returned);
  const progress = useProgress(open, {
    ms: motion.ms.sheet,
    onSettled: (at) => at === 0 && setMounted(false),
  });

  // The bar slides away on the sheet's clock, on the UI thread.
  const { setHide } = bar;
  React.useLayoutEffect(() => setHide(progress), [setHide, progress]);

  // The sheet draws above every screen, so it must not outlive its tab.
  if (!focused && mounted) {
    setOpenState(false);
    setMounted(false);
  }

  const close = () => {
    draft.putAway();
    setOpenState(false);
  };

  const send = () => {
    if (!draft.canSend) {
      return;
    }
    setOpenState(false);
    draft.send();
  };

  const showSheet = () => {
    setTitleOpen(false);
    setMounted(true);
    setOpenState(true);
  };
  const openSheet = () => {
    draft.open();
    showSheet();
  };
  useOpenUnderAdd("new-note", focused, (kept) => {
    draft.take(kept);
    showSheet();
  });

  return {
    open,
    mounted,
    title,
    body,
    titleOpen: titleOpen || title !== "",
    setTitle: (next) => {
      setTitleOpen(true);
      draft.change(() => ({ title: next }));
    },
    setBody: (next) => draft.change(() => ({ body: next })),
    revealTitle: () => setTitleOpen(true),
    canSend: draft.canSend,
    sending: draft.sending,
    progress,
    toggle: () => (open ? close() : openSheet()),
    close,
    send,
  };
}
