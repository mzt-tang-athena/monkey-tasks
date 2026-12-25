import { Directory, File, Paths } from "expo-file-system";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import { canonicalDocumentUri } from "@/lib/vault/document-uri";
import { fingerprint } from "@/utils/fingerprint";
import type { VaultWriter } from "./adapter";
import { fileNameOf, writeNoteIfUnchanged } from "./notes";

type PlannedWrite = { uri: string; text: string };
type StoredPlan = { file: File; planned: PlannedWrite };

const PREFIX = "monkey-tasks-planned-write-";
const TEMP = ".tmp";

function planFile(key: string): File {
  return new File(Paths.document, `${PREFIX}${fingerprint(key)}.json`);
}

function plannedFile(uri: string): File {
  return planFile(canonicalDocumentUri(uri));
}

export function keepPlannedWrite(uri: string, text: string): void {
  const target = plannedFile(uri);
  const temp = new File(Paths.document, target.name + TEMP);
  const planned: PlannedWrite = { uri, text };
  temp.writeSync(JSON.stringify(planned));
  temp.moveSync(target, { overwrite: true });
}

export function dropPlannedWrite(uri: string): void {
  try {
    for (const target of [plannedFile(uri), planFile(uri)]) {
      if (target.exists) {
        target.delete();
      }
    }
  } catch {
    recordBreadcrumb("write", `planned text stays ${fileNameOf(uri)}`);
  }
}

function readPlannedWrite(file: File): PlannedWrite | null {
  const kept = file.textSync();
  try {
    const entry = JSON.parse(kept) as Partial<PlannedWrite>;
    return typeof entry.uri === "string" && typeof entry.text === "string"
      ? { uri: entry.uri, text: entry.text }
      : null;
  } catch {
    return null;
  }
}

function plannedFiles(): File[] {
  return new Directory(Paths.document)
    .list()
    .filter(
      (entry): entry is File =>
        entry instanceof File && entry.name.startsWith(PREFIX),
    );
}

function plansByNote(files: File[]): Map<string, StoredPlan[]> {
  const notes = new Map<string, StoredPlan[]>();
  for (const file of files) {
    try {
      const planned = file.name.endsWith(TEMP) ? null : readPlannedWrite(file);
      if (planned == null) {
        file.delete();
        continue;
      }
      const key = plannedFile(planned.uri).name;
      notes.set(key, [...(notes.get(key) ?? []), { file, planned }]);
    } catch {
      recordBreadcrumb("write", `heal failed ${file.name}`);
    }
  }
  return notes;
}

function modifiedAt({ file }: StoredPlan): number {
  return file.lastModified ?? 0;
}

function newestLongestFirst(plans: StoredPlan[]): StoredPlan[] {
  const newest = Math.max(...plans.map(modifiedAt));
  for (const older of plans.filter((plan) => modifiedAt(plan) < newest)) {
    older.file.delete();
  }
  return plans
    .filter((plan) => modifiedAt(plan) === newest)
    .sort((a, b) => b.planned.text.length - a.planned.text.length);
}

function isTornCopyOf(current: string, planned: string): boolean {
  return (
    current !== planned && planned.startsWith(current.replace(/\uFFFD+$/, ""))
  );
}

async function noteIsGone(writer: VaultWriter, uri: string): Promise<boolean> {
  const note = canonicalDocumentUri(uri);
  try {
    const entries = await writer.list(writer.parentOf(uri));
    return !entries.some((entry) => canonicalDocumentUri(entry.uri) === note);
  } catch {
    return false;
  }
}

async function heal(writer: VaultWriter, planned: PlannedWrite): Promise<void> {
  let current: string;
  try {
    current = await writer.read(planned.uri);
  } catch (error) {
    if (await noteIsGone(writer, planned.uri)) {
      dropPlannedWrite(planned.uri);
      return;
    }
    throw error;
  }
  if (!isTornCopyOf(current, planned.text)) {
    dropPlannedWrite(planned.uri);
    return;
  }
  recordBreadcrumb("write", `heal ${fileNameOf(planned.uri)}`);
  await writeNoteIfUnchanged(writer, planned.uri, current, planned.text);
}

async function tornSource(
  writer: VaultWriter,
  tied: StoredPlan[],
): Promise<StoredPlan> {
  const [longest] = tied;
  const { uri } = longest.planned;
  let current: string;
  try {
    current = await writer.read(uri);
  } catch (error) {
    if (await noteIsGone(writer, uri)) {
      return longest;
    }
    throw error;
  }
  return (
    tied.find(({ planned }) => isTornCopyOf(current, planned.text)) ?? longest
  );
}

async function healNote(
  writer: VaultWriter,
  key: string,
  plans: StoredPlan[],
): Promise<void> {
  const newest = newestLongestFirst(plans);
  const chosen =
    newest.length === 1 ? newest[0] : await tornSource(writer, newest);
  for (const plan of newest) {
    if (plan !== chosen) {
      plan.file.delete();
    }
  }
  if (chosen.file.name !== key) {
    chosen.file.moveSync(new File(Paths.document, key), { overwrite: true });
  }
  await heal(writer, chosen.planned);
}

export async function healTornNotes(writer: VaultWriter): Promise<void> {
  let files: File[];
  try {
    files = plannedFiles();
  } catch {
    recordBreadcrumb("write", "planned texts would not list");
    return;
  }
  for (const [key, plans] of plansByNote(files)) {
    try {
      await healNote(writer, key, plans);
    } catch {
      recordBreadcrumb("write", `heal failed ${key}`);
    }
  }
}
