import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LostText } from "@/components/ui/lost-text";
import { Toast } from "@/components/ui/toast";
import { fieldText } from "@/lib/inbox-notes/body-text";
import { noteRoute, toInboxNote } from "@/lib/inbox-notes/model";
import { isGone, useInboxNotes } from "@/stores/inbox-notes/use-inbox-notes";
import { bottomBar, spacing } from "@/theme/tokens";
import type { NoteEdit } from "../lib/note-edits";

export function NoteEditToast({
  edits,
  shown,
  onEnd,
}: {
  edits: NoteEdit[];
  shown: string[];
  onEnd: (id: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const inbox = useInboxNotes();
  const settled = edits.filter(({ save }) => save.kind !== "saving");
  const lost = settled.find(({ draft }) => isGone(inbox, draft.fields));
  if (lost != null) {
    const { id, fields } = lost.draft;
    return <LostText item="note" text={fieldText(fields.text)} onDone={() => onEnd(id)} />;
  }
  const unsaved = settled.find(
    ({ draft, save }) => save.kind !== "idle" && !shown.includes(draft.fields.uri),
  );
  if (unsaved == null) {
    return null;
  }
  const { fields } = unsaved.draft;
  return (
    <Toast
      message={`“${toInboxNote(fields, "").title}” did not save. Your text is still here.`}
      bottom={insets.bottom + bottomBar.row + spacing.s * 2}
      actions={[
        {
          label: "Open",
          accessibilityLabel: "open the unsaved note",
          onPress: () => router.navigate(noteRoute(fields.uri)),
        },
      ]}
    />
  );
}
