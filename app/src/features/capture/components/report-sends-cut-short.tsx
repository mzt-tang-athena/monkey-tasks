import * as React from "react";
import { useStableCallback } from "@/hooks/use-stable-callback";
import type { SentDraft } from "@/lib/drafts/sends";
import type { UnsavedEntry } from "@/lib/unsaved/queue";
import { useReportUnsaved } from "@/lib/unsaved/use-report-unsaved";
import { useInboxNotes } from "@/stores/inbox-notes/use-inbox-notes";
import { useStoreMeta, useTaskList } from "@/stores/tasks/task-state";
import { outcomeOf } from "../lib/cut-short";

type Props = {
  sends: SentDraft[];
  entryOf: (draft: SentDraft, says: string) => UnsavedEntry;
  onLanded: (draft: SentDraft) => void;
};

export function ReportSendsCutShort({ sends, entryOf, onLanded }: Props) {
  const tasks = useTaskList();
  const store = useStoreMeta();
  const inbox = useInboxNotes();
  const known = sends.map((draft) => ({
    draft,
    outcome: outcomeOf(draft, { tasks, store, inbox }),
  }));
  const landed = known.filter(({ outcome }) => outcome === "landed");
  const landedIds = landed.map(({ draft }) => draft.id).join();

  const dropLanded = useStableCallback(() => landed.forEach(({ draft }) => onLanded(draft)));
  React.useEffect(() => {
    if (landedIds !== "") {
      dropLanded();
    }
  }, [dropLanded, landedIds]);

  useReportUnsaved(
    "sends-cut-short",
    known.flatMap(({ draft, outcome }) => {
      switch (outcome) {
        case "not added":
          return [entryOf(draft, "is not added yet.")];
        case "unknown":
          return [entryOf(draft, "may not be added yet.")];
        case "reading":
        case "landed":
          return [];
      }
    }),
  );
  return null;
}
