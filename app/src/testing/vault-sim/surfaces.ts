import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import { editNote, readDailyNote } from "@/lib/journal/daily-note";
import { INBOX_FOLDER, splitNote } from "@/lib/inbox-notes/model";
import { loadInbox, saveInboxNote } from "@/lib/inbox-notes/read-inbox";

export type Opened = { text: string; uri: string | null };

export type SaveInput = {
  page: string;
  uri: string | null;
  line: string;
};

export type Surface = {
  name: "journal" | "inbox";
  folder: string;
  stem: string;
  path: string;
  structure: readonly string[];
  defaultText: string;
  render(line: string): string;
  open(adapter: VaultReader, root: string): Promise<Opened>;
  save(
    writer: VaultWriter,
    root: string,
    input: SaveInput,
  ): Promise<{ text: string; written: boolean }>;
};

export const DAY = "2026-12-24";
export const JOURNAL_TIME = "09:00";
const INBOX_NAME = "Idea";

export const journalSurface: Surface = {
  name: "journal",
  folder: "Journal/Daily",
  stem: DAY,
  path: `Journal/Daily/${DAY}.md`,
  structure: [JOURNAL_TIME],
  defaultText: "---\ntags: [daily]\n---\n# Today\nbase line\n",
  render: (line) => `- ${line}`,
  async open(adapter, root) {
    return { text: await readDailyNote(adapter, root, DAY), uri: null };
  },
  async save(writer, root, { page, line }) {
    const result = await editNote(writer, root, {
      day: DAY,
      base: page,
      edit: { kind: "append", time: JOURNAL_TIME, lines: [line] },
    });
    return { text: result.text, written: result.outcome === "written" };
  },
};

export const inboxSurface: Surface = {
  name: "inbox",
  folder: INBOX_FOLDER,
  stem: INBOX_NAME,
  path: `${INBOX_FOLDER}/${INBOX_NAME}.md`,
  structure: [],
  defaultText: "---\ntitle: Idea\n---\nbase line\n",
  render: (line) => line,
  async open(adapter, root) {
    const read = await loadInbox(adapter, root);
    const note = read.notes.find((card) => card.fileName === `${INBOX_NAME}.md`);
    if (note == null) {
      throw new Error("the Inbox holds no such note");
    }
    return { text: await adapter.read(note.uri), uri: note.uri };
  },
  async save(writer, _root, { page, uri, line }) {
    if (uri == null) {
      throw new Error("the editor holds no note");
    }
    const { head, body } = splitNote(page);
    const lead = body === "" || body.endsWith("\n") ? "" : "\n";
    const text = await saveInboxNote(writer, {
      uri,
      head,
      body: `${body}${lead}${line}\n`,
      expected: page,
    });
    return { text, written: true };
  },
};

export const surfaces = {
  journal: journalSurface,
  inbox: inboxSurface,
} as const;
