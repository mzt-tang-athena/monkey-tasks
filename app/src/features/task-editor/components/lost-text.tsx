import * as React from "react";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Toast } from "@/components/ui/toast";
import { dropDraft, type Draft, type TaskDraftKind } from "@/lib/drafts/draft-file";
import { bottomBar, spacing } from "@/theme/tokens";

export function LostText({
  draft,
  onDone,
}: {
  draft: Draft<TaskDraftKind>;
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { text } = draft.fields;
  const finish = () => {
    dropDraft(draft);
    onDone();
  };
  return (
    <Toast
      message={`The app cannot find the task you were editing. ${text}`}
      quote={text}
      tone="info"
      bottom={insets.bottom + bottomBar.row + spacing.s * 2}
      actions={[
        {
          label: "Copy text",
          accessibilityLabel: "copy the unsaved text",
          onPress: () => void Clipboard.setStringAsync(text).then(finish, () => undefined),
        },
        {
          label: "Discard",
          accessibilityLabel: "discard the unsaved text",
          onPress: finish,
        },
      ]}
    />
  );
}
