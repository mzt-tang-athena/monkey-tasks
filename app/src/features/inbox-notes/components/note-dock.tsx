import * as React from "react";
import { useIsFocused } from "expo-router";
import { useBar } from "@/components/bottom-bar/bottom-bar";
import {
  AddButton,
  type AddButtonRef,
} from "@/components/bottom-bar/add-button";
import { Sheet } from "@/components/ui/sheet";

import { useNoteSheet } from "../hooks/use-note-sheet";
import { NoteForm } from "./note-form";

/**
 * The Inbox dock: the bar's Add button and the sheet it opens. The
 * sheet draws in the overlay host, above every screen.
 */
export function NoteDock() {
  const bar = useBar();
  const focused = useIsFocused();

  const sheet = useNoteSheet({ bar, focused });

  const addRef = React.useRef<AddButtonRef | null>(null);
  // The overlay outlives `open` by the exit, and the page stays inert
  // until it goes. The button takes focus back only once the sheet
  // has left the tree.
  const wasMounted = React.useRef(false);
  React.useEffect(() => {
    if (sheet.mounted) {
      wasMounted.current = true;
      return;
    }
    if (wasMounted.current) {
      wasMounted.current = false;
      (addRef.current as unknown as HTMLElement | null)?.focus?.();
    }
  }, [sheet.mounted]);

  return (
    <>
      <AddButton ref={addRef} label="add note" onPress={sheet.toggle} />

      {sheet.mounted ? (
        <Sheet
          open={sheet.open}
          progress={sheet.progress}
          onDismiss={sheet.close}
          rideKeyboard
          scrim
          label="New note"
          closeLabel="close note capture"
        >
          <NoteForm sheet={sheet} />
        </Sheet>
      ) : null}

    </>
  );
}

