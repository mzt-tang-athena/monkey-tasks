import * as React from "react";
import { useIsFocused } from "expo-router";
import { useBar } from "@/components/bottom-bar/bottom-bar";
import type { CaptureSlot } from "@/components/bottom-bar/dock-slot";
import {
  AddButton,
  type AddButtonRef,
} from "@/components/bottom-bar/add-button";
import { Sheet } from "@/components/ui/sheet";

import { useCaptureRequest } from "@/lib/capture-request";
import type { CaptureKind } from "@/lib/drafts/draft-file";

import { useCaptureSheet } from "@/features/capture/hooks/use-capture-sheet";

import { CaptureForm } from "./capture-form";

/**
 * The capture dock: the bar's Add button and the sheet it opens. The
 * sheet draws in the overlay host, above every screen. The screen tells the dock its
 * targets, its default target and its default due day, and the dock
 * sends through the capture mutation.
 */
export function CaptureDock({ kind, ...slot }: CaptureSlot & { kind: CaptureKind }) {
  const bar = useBar();
  const focused = useIsFocused();

  const sheet = useCaptureSheet({ kind, ...slot, bar, focused });
  // The command pane's Add task reaches the dock on the focused tab.
  useCaptureRequest(() => {
    if (focused) {
      sheet.show();
    }
  });
  const addRef = React.useRef<AddButtonRef | null>(null);
  // The sheet's overlay outlives its `open` prop by the exit, and the
  // page stays inert until it goes. The button takes focus back only
  // once the sheet has left the tree.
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
      <AddButton ref={addRef} label="add task" onPress={sheet.toggle} />

      {sheet.mounted ? (
        <Sheet
          open={sheet.open}
          progress={sheet.progress}
          onDismiss={sheet.dismiss}
          rideKeyboard
          scrim
          covered={sheet.referenceOpen}
          label="Add a task"
          closeLabel="close capture"
        >
          <CaptureForm
            draft={sheet.draft}
            onClose={sheet.close}
            referenceOpen={sheet.referenceOpen}
            onOpenReferences={sheet.openReferences}
            onCloseReferences={sheet.closeReferences}
          />
        </Sheet>
      ) : null}

    </>
  );
}
