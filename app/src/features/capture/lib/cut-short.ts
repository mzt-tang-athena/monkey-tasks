import type { CaptureFields, NoteFields } from "@/lib/drafts/draft-file";
import type { SentDraft } from "@/lib/drafts/sends";
import { inboxFileName, toInboxNote, type InboxNote } from "@/lib/inbox-notes/model";
import type { InboxView } from "@/stores/inbox-notes/use-inbox-notes";
import type { StoreMeta } from "@/stores/tasks/task-state";
import type { TaskItem } from "@/types/task";
import { stampToTheSecond } from "@/utils/dates";
import { parseCapture } from "../parse";

type Vault = { tasks: TaskItem[]; store: StoreMeta; inbox: InboxView };
export type Outcome = "reading" | "landed" | "not added" | "unknown";

const withoutCopyNumber = (stem: string) => stem.replace(/ \(\d+\)$/, "");

function noteOf({ title, body }: NoteFields, at: Date): (note: InboxNote) => boolean {
  const sent = toInboxNote({ uri: "", fileName: inboxFileName(at, title) }, body);
  return ({ stem, text }) => withoutCopyNumber(stem) === sent.stem && text === sent.text;
}

function taskOf({ text }: CaptureFields, at: Date): (task: TaskItem) => boolean {
  const created = stampToTheSecond(at);
  const sentName = parseCapture(text, at)?.name;
  return ({ data, name }) => data?.created === created && name === sentName;
}

function readOfTasks({ status, stale, readError, rootUri }: StoreMeta): "reading" | "unknown" | "read" {
  if (readError != null || (status === "ready" && rootUri == null)) {
    return "unknown";
  }
  return status === "ready" && !stale ? "read" : "reading";
}

function readOfInbox({ status }: InboxView): "reading" | "unknown" | "read" {
  return status === "ready" ? "read" : status === "loading" ? "reading" : "unknown";
}

export function outcomeOf({ fields }: SentDraft, { tasks, store, inbox }: Vault): Outcome {
  const isNote = "body" in fields;
  const read = isNote ? readOfInbox(inbox) : readOfTasks(store);
  if (read !== "read") {
    return read;
  }
  if (fields.sentAt == null) {
    return "not added";
  }
  const at = new Date(fields.sentAt);
  const landed = isNote ? inbox.notes.some(noteOf(fields, at)) : tasks.some(taskOf(fields, at));
  return landed ? "landed" : "not added";
}
