import { clashOf, type Clash } from "@/features/task-editor/lib/clash";
import { step, type Session, type SessionEvent } from "@/features/task-editor/lib/session";
import { draftOf } from "@/lib/task-edit";
import type { VaultWriter } from "@/lib/vault/adapter";
import { NoteChangedError } from "@/lib/vault/notes";
import { FieldsChangedError, saveTaskEdit } from "@/lib/vault/save-task-edit";
import { taskFromText } from "@/stores/tasks/task-notes";
import type { TaskEdit, TaskItem } from "@/types/task";

type TestVault = VaultWriter & {
  hooks: { read: (path: string) => string | null; write: (path: string, text: string) => void };
};
type NewVault = (notes: Record<string, string>) => TestVault;

const PATH = "Tasks/Call.md";
const today = new Date(2026, 9, 26);

export function taskIn(text: string): TaskItem {
  const uri = `memory://vault/${PATH}`;
  return taskFromText({ id: uri, uri, fileName: "Call.md", name: "Call" }, text)!;
}

export type Sheet = {
  note: () => string;
  session: () => Session;
  asks: () => Clash | null;
  isSaved: () => boolean;
  otherDevice: (text: string) => void;
  change: (patch: Partial<TaskEdit>) => Promise<void>;
  keepMine: () => Promise<void>;
  useTheirs: () => Promise<void>;
  copy: () => Sheet;
};

function sheetFrom(newVault: NewVault, seen: TaskItem, disk: string, from: Session): Sheet {
  const vault = newVault({ [PATH]: disk });
  let session = from;
  const tell = async (first: SessionEvent) => {
    for (let event: SessionEvent | null = first; event != null; ) {
      const next = step(session, event);
      session = next.session;
      if (next.job == null) {
        return;
      }
      const { edit, base, expected, taken, shown } = next.job;
      event = await saveTaskEdit(vault, seen, edit, base, expected, taken, shown).then(
        (task) => ({ type: "written" as const, edit, task, expected: {} }),
        (error: unknown) => {
          if (!(error instanceof NoteChangedError)) {
            throw error;
          }
          const { found, note } = error as FieldsChangedError;
          return { type: "failed" as const, reason: "changed" as const, found, note, at: 1 };
        },
      );
    }
  };
  return {
    note: () => vault.hooks.read(PATH)!,
    session: () => session,
    asks: () => clashOf(session, today),
    isSaved: () => session.write.kind === "idle",
    otherDevice: (text) => vault.hooks.write(PATH, text),
    change: (patch) => tell({ type: "change", patch }),
    keepMine: () => tell({ type: "retry" }),
    useTheirs: () => tell({ type: "takeTheirs" }),
    copy: () => sheetFrom(newVault, seen, vault.hooks.read(PATH)!, session),
  };
}

export function sheetOn(newVault: NewVault, text: string): Sheet {
  const task = taskIn(text);
  return sheetFrom(newVault, task, text, {
    draft: draftOf(task),
    base: task,
    expected: {},
    taken: [],
    write: { kind: "idle" },
    queued: false,
  });
}
