import * as React from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Toast } from "@/components/ui/toast";
import { bottomBar, spacing } from "@/theme/tokens";

export function UnsavedTasks({
  name,
  count,
  onOpen,
  onDiscard,
}: {
  name: string;
  count: number;
  onOpen: (() => void) | null;
  onDiscard: () => void;
}) {
  const insets = useSafeAreaInsets();
  const problem = count === 1 ? "is not saved." : `and ${count - 1} more are not saved.`;
  const reason = onOpen == null ? " The app cannot find this task." : "";
  const discard = {
    label: "Discard",
    accessibilityLabel: "discard the unsaved change",
    onPress: onDiscard,
  };
  return (
    <Toast
      message={`${name} ${problem}${reason}`}
      quote={name}
      bottom={insets.bottom + bottomBar.row + spacing.s * 2}
      actions={
        onOpen == null
          ? [discard]
          : [
              { label: "Open", accessibilityLabel: "open the unsaved task", onPress: onOpen },
              discard,
            ]
      }
    />
  );
}
