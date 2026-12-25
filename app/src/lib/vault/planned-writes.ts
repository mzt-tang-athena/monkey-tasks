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

export function dropPlannedWrite(uri: string): void {
  try {
    const target = plannedFile(uri);
    if (target.exists) {
      target.delete();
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

function keepNewestUnderNoteKey(file: File, target: File): boolean {
  if (file.name === target.name) {
    return true;
  }
  if (target.exists && (target.lastModified ?? 0) >= (file.lastModified ?? 0)) {
    file.delete();
    return false;
  }
  file.moveSync(target, { overwrite: true });
  return true;
}

function onePlanPerNote(files: File[]): Map<string, PlannedWrite> {
  const plans = new Map<string, PlannedWrite>();
  for (const file of files) {
    try {
      const planned = file.name.endsWith(TEMP) ? null : readPlannedWrite(file);
      if (planned == null) {
        file.delete();
        continue;
      }
      const target = plannedFile(planned.uri);
      if (keepNewestUnderNoteKey(file, target)) {
        plans.set(target.name, planned);
      }
    } catch {
      recordBreadcrumb("write", `heal failed ${file.name}`);
    }
  }
  return plans;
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

export async function healTornNotes(writer: VaultWriter): Promise<void> {
  let files: File[];
  try {
    files = plannedFiles();
  } catch {
    recordBreadcrumb("write", "planned texts would not list");
    return;
  }
  for (const [name, planned] of onePlanPerNote(files)) {
    try {
      await heal(writer, planned);
    } catch {
      recordBreadcrumb("write", `heal failed ${name}`);
    }
  }
}
