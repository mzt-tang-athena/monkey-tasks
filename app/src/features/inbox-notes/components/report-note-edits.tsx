import { router } from "expo-router";
import { holdsWhatFailed } from "@/lib/drafts/draft-file";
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


export function ReportNoteEdits({ edits, pages, onEnd, onDismiss }: Props) {
  const inbox = useInboxNotes();
  useReportUnsaved(
    "note-edits",
    edits.flatMap(({ draft, save }): UnsavedEntry[] => {
      const { id, failure, fields } = draft;
      const entry = { key: `note-edit-${id}`, failedAt: failure?.at ?? id };
      if (save.kind === "saving") {
        return [];
      }
      if (isGone(inbox, fields)) {
        const text = fieldText(fields.text);
        return [lostText({ ...entry, item: "note", text, onDone: () => onEnd(id) })];
      }
      if (save.kind === "idle" && draft.place !== "hidden") {
        return [];
      }
      const { title } = toInboxNote(fields, "");
      const page = pages.find(({ uri }) => uri === fields.uri);
      const kept = holdsWhatFailed(draft)
        ? "Your text is still here."
        : "You typed more since, and it is still here.";
      const says: Pick<UnsavedEntry, "message" | "tone"> =
        save.kind === "idle"
          ? { message: `“${title}” has text that is not saved.`, tone: "info" }
          : { message: `“${title}” did not save. ${kept}` };
      return [
        {
          ...entry,
          ...says,
          quote: `“${title}”`,
          onItsOwnScreen: page?.focused,
          actions: [
            {
              label: "Open",
              accessibilityLabel: "open the unsaved note",
              onPress: () =>
                page == null ? router.navigate(noteRoute(fields.uri)) : page.comeBack(),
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
