import * as Clipboard from "expo-clipboard";
import type { UnsavedEntry } from "./queue";

export function lostText({
  item,
  text,
  onDone,
  ...entry
}: Pick<UnsavedEntry, "key" | "failedAt"> & {
  item: "task" | "note";
  text: string;
  onDone: () => void;
}): UnsavedEntry {
  return {
    ...entry,
    message: `The app cannot find the ${item} you were editing. ${text}`,
    quote: text,
    tone: "info",
    actions: [
      {
        label: "Copy text",
        accessibilityLabel: "copy the unsaved text",
        onPress: () => void Clipboard.setStringAsync(text).then(onDone, () => undefined),
      },
      { label: "Discard", accessibilityLabel: "discard the unsaved text", onPress: onDone },
    ],
  };
}
