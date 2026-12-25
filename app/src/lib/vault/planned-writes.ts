import { Directory, File, Paths } from "expo-file-system";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import { canonicalDocumentUri } from "@/lib/vault/document-uri";
import { fingerprint } from "@/utils/fingerprint";
import type { VaultWriter } from "./adapter";
import { fileNameOf, writeNoteIfUnchanged } from "./notes";

type PlannedWrite = { uri: string; text: string };

const PREFIX = "monkey-tasks-planned-write-";
const TEMP = ".tmp";

function plannedFile(uri: string): File {
  const note = canonicalDocumentUri(uri);
  return new File(Paths.document, `${PREFIX}${fingerprint(note)}.json`);
}

export function keepPlannedWrite(uri: string, text: string): void {
  const target = plannedFile(uri);
  const temp = new File(Paths.document, target.name + TEMP);
  const planned: PlannedWrite = { uri, text };
  temp.writeSync(JSON.stringify(planned));
  temp.moveSync(target, { overwrite: true });
}

function deletePlan(file: File, uri: string): void {
  try {
    if (file.exists) {
      file.delete();
    }
  } catch {
    recordBreadcrumb("write", `planned text stays ${fileNameOf(uri)}`);
  }
}

export function dropPlannedWrite(uri: string): void {
  deletePlan(plannedFile(uri), uri);
}

function isSuperseded(file: File, uri: string): boolean {
  const current = plannedFile(uri);
  return file.name !== current.name && current.exists;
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

async function heal(
  writer: VaultWriter,
  file: File,
  planned: PlannedWrite,
): Promise<void> {
  if (isSuperseded(file, planned.uri)) {
    deletePlan(file, planned.uri);
    return;
  }
  let current: string;
  try {
    current = await writer.read(planned.uri);
  } catch (error) {
    if (await noteIsGone(writer, planned.uri)) {
      deletePlan(file, planned.uri);
      return;
    }
    throw error;
  }
  if (!isTornCopyOf(current, planned.text)) {
    deletePlan(file, planned.uri);
    return;
  }
  recordBreadcrumb("write", `heal ${fileNameOf(planned.uri)}`);
  await writeNoteIfUnchanged(writer, planned.uri, current, planned.text);
  deletePlan(file, planned.uri);
}

export async function healTornNotes(writer: VaultWriter): Promise<void> {
  let files: File[];
  try {
    files = plannedFiles();
  } catch {
    recordBreadcrumb("write", "planned texts would not list");
    return;
  }
  for (const file of files) {
    try {
      const planned = file.name.endsWith(TEMP) ? null : readPlannedWrite(file);
      if (planned == null) {
        file.delete();
      } else {
        await heal(writer, file, planned);
      }
    } catch {
      recordBreadcrumb("write", `heal failed ${file.name}`);
    }
  }
}
