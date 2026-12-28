import * as React from "react";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBarSpace } from "@/components/bottom-bar/bar-space";
import { useSheetOpen } from "@/components/ui/overlay-host";
import { Toast, ToastFloor } from "@/components/ui/toast";
import { motion } from "@/lib/motion/tokens";
import { NOTHING_UNSAVED, lastToFail, report, type UnsavedEntry } from "@/lib/unsaved/queue";
import { UnsavedContext, type ReportUnsaved } from "@/lib/unsaved/use-report-unsaved";
import { bottomBar, spacing } from "@/theme/tokens";

export function UnsavedProvider({ children }: { children: React.ReactNode }) {
  const [queue, setQueue] = React.useState(NOTHING_UNSAVED);
  const [height, setHeight] = React.useState(0);
  const insets = useSafeAreaInsets();
  const bar = useBarSpace()?.height || insets.bottom + bottomBar.row;
  const keyboard = useKeyboardState((state) => state.height);
  const sheetOpen = useSheetOpen();
  const add = React.useCallback<ReportUnsaved>(
    (owner, entries) => setQueue((held) => report(held, owner, entries)),
    [],
  );

  const shown = sheetOpen ? null : lastToFail(queue);
  const bottom = Math.max(bar, keyboard) + spacing.s;

  return (
    <UnsavedContext.Provider value={add}>
      <ToastFloor.Provider value={shown == null ? 0 : bottom + height + spacing.s}>
        {children}
      </ToastFloor.Provider>
      {shown == null ? null : (
        <UnsavedToast key={shown.entry.key} {...shown} bottom={bottom} onHeight={setHeight} />
      )}
    </UnsavedContext.Provider>
  );
}

function UnsavedToast({
  entry,
  others,
  bottom,
  onHeight,
}: {
  entry: UnsavedEntry;
  others: number;
  bottom: number;
  onHeight: (height: number) => void;
}) {
  const [takesPresses, setTakesPresses] = React.useState(false);
  React.useEffect(() => {
    const timer = setTimeout(() => setTakesPresses(true), motion.ms.secondTap);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Toast
      message={entry.message}
      quote={entry.quote}
      tone={entry.tone}
      details={[
        ...(entry.reason == null ? [] : [entry.reason]),
        ...(others === 0 ? [] : [`${others} more not saved.`]),
      ]}
      actions={entry.actions}
      takesPresses={takesPresses}
      bottom={bottom}
      onHeight={onHeight}
    />
  );
}
