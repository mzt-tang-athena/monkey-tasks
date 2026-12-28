import * as React from "react";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { bottomBar, spacing } from "@/theme/tokens";
import { Toast } from "./toast";

export function LostText({
  item,
  text,
  onDone,
}: {
  item: "task" | "note";
  text: string;
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Toast
      message={`The app cannot find the ${item} you were editing. ${text}`}
      quote={text}
      tone="info"
      bottom={insets.bottom + bottomBar.row + spacing.s * 2}
      actions={[
        {
          label: "Copy text",
          accessibilityLabel: "copy the unsaved text",
          onPress: () => void Clipboard.setStringAsync(text).then(onDone, () => undefined),
        },
        {
          label: "Discard",
          accessibilityLabel: "discard the unsaved text",
          onPress: onDone,
        },
      ]}
    />
  );
}
