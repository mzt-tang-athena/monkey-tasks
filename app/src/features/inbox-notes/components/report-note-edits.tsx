import { router } from "expo-router";
import { fieldText } from "@/lib/inbox-notes/body-text";
import { noteRoute, toInboxNote } from "@/lib/inbox-notes/model";
import { lostText } from "@/lib/unsaved/lost-text";
import type { UnsavedEntry } from "@/lib/unsaved/queue";
import { useReportUnsaved } from "@/lib/unsaved/use-report-unsaved";
import { isGone, useInboxNotes } from "@/stores/inbox-notes/use-inbox-notes";
import type { NotePage } from "../hooks/use-note-edits";
import type { NoteEdit } from "../lib/note-edits";

type Props = {
  edits: NoteEdit[];
  pages: NotePage[];
  onEnd: (id: number) => void;
  onDismiss: (id: number) => void;
};

function openPage(uri: string, isOpen: boolean): void {
  if (isOpen) {
    router.dismissTo(noteRoute(uri), { dangerouslySingular: true });
  } else {
    router.navigate(noteRoute(uri));
  }
}

export function ReportNoteEdits({ edits, pages, onEnd, onDismiss }: Props) {
  const inbox = useInboxNotes();
  useReportUnsaved(
    "note-edits",
    edits.flatMap(({ draft: { id, failure, fields }, save }): UnsavedEntry[] => {
      const entry = { key: `note-edit-${id}`, failedAt: failure?.at ?? id };
      if (save.kind === "saving") {
        return [];
      }
      if (isGone(inbox, fields)) {
        const text = fieldText(fields.text);
        return [lostText({ ...entry, item: "note", text, onDone: () => onEnd(id) })];
      }
      if (save.kind === "idle") {
        return [];
      }
      const { title } = toInboxNote(fields, "");
      const held = pages.filter(({ uri }) => uri === fields.uri);
      return [
        {
          ...entry,
          message: `“${title}” did not save. Your text is still here.`,
          quote: `“${title}”`,
          onItsOwnScreen: held.some(({ focused }) => focused),
          actions: [
            {
              label: "Open",
              accessibilityLabel: "open the unsaved note",
              onPress: () => openPage(fields.uri, held.length > 0),
            },
            {
              label: "Dismiss",
              accessibilityLabel: "dismiss the unsaved note",
              onPress: () => onDismiss(id),
            },
          ],
        },
      ];
    }),
  );
  return null;
}
