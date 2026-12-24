import { Directory, File, Paths } from "expo-file-system";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import { fingerprint } from "@/utils/fingerprint";
import type { VaultWriter } from "./adapter";
import { fileNameOf, writeNoteIfUnchanged } from "./notes";

type PlannedWrite = { uri: string; text: string };

const PREFIX = "monkey-tasks-planned-write-";
const TEMP = ".tmp";

function plannedFile(uri: string): File {
  return new File(Paths.document, `${PREFIX}${fingerprint(uri)}.json`);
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

function isTornCopyOf(current: string, planned: string): boolean {
  return (
    current !== planned && planned.startsWith(current.replace(/\uFFFD+$/, ""))
  );
}

function spelledOneWay(uri: string): string {
  const marker = "/document/";
  const at = uri.lastIndexOf(marker);
  if (at === -1) {
    return uri;
  }
  const head = uri.slice(0, at + marker.length);
  try {
    return `${head}${encodeURIComponent(decodeURIComponent(uri.slice(head.length)))}`;
  } catch {
    return uri;
  }
}

async function noteIsGone(writer: VaultWriter, uri: string): Promise<boolean> {
  const note = spelledOneWay(uri);
  try {
    const entries = await writer.list(writer.parentOf(uri));
    return !entries.some((entry) => spelledOneWay(entry.uri) === note);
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
  for (const file of files) {
    try {
      const planned = file.name.endsWith(TEMP) ? null : readPlannedWrite(file);
      if (planned == null) {
        file.delete();
      } else {
        await heal(writer, planned);
      }
    } catch {
      recordBreadcrumb("write", `heal failed ${file.name}`);
    }
  }
}
