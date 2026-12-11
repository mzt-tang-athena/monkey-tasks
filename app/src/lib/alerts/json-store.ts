import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";

/**
 * One small JSON value kept in the app's own folder, so it outlives the
 * process. The background task and the app read the same files. The web
 * preview keeps the value in local storage instead.
 *
 * A kill can land anywhere in a write, so the value lands in a
 * temporary file first and is moved onto the target after. The move
 * deletes the target before it renames, so a read that finds no target
 * takes a whole temporary file and moves it onto the target, before a
 * later write can empty it. A file that does not parse is dropped,
 * never returned.
 */
const TEMP = ".tmp";

function documentFile(fileName: string): File {
  return new File(Paths.document, fileName);
}

function parseFile(fileName: string): { value: unknown } | undefined {
  try {
    const file = documentFile(fileName);
    return file.exists ? { value: JSON.parse(file.textSync()) } : undefined;
  } catch {
    return undefined;
  }
}

function readTemp(fileName: string): unknown {
  const recovered = parseFile(fileName + TEMP);
  if (!recovered) {
    try {
      const tempFile = documentFile(fileName + TEMP);
      if (tempFile.exists) {
        tempFile.delete();
      }
    } catch {
      // A file that will not delete still reads as nothing.
    }
    return undefined;
  }
  const target = documentFile(fileName);
  if (!target.exists) {
    try {
      documentFile(fileName + TEMP).moveSync(target);
    } catch {
      return recovered.value;
    }
  }
  return recovered.value;
}

export function readJson(fileName: string, webKey: string): unknown {
  if (Platform.OS === "web") {
    try {
      const text = globalThis.localStorage?.getItem(webKey);
      return text == null ? undefined : JSON.parse(text);
    } catch {
      return undefined;
    }
  }
  const target = parseFile(fileName);
  if (target) {
    return target.value;
  }
  return readTemp(fileName);
}

/** False when the value could not be kept. */
export function writeJson(
  fileName: string,
  webKey: string,
  value: unknown,
): boolean {
  try {
    const text = JSON.stringify(value);
    if (Platform.OS === "web") {
      globalThis.localStorage?.setItem(webKey, text);
      return true;
    }
    const temp = documentFile(fileName + TEMP);
    temp.writeSync(text);
    temp.moveSync(documentFile(fileName), { overwrite: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Every value a store wrote under a file-name prefix. A temporary
 * file counts, with or without its target, so a kill before the move
 * still shows the value. One key comes back once.
 */
export function listJson(prefix: string): string[] {
  const names = new Set<string>();
  if (Platform.OS === "web") {
    const store = globalThis.localStorage;
    for (let index = 0; index < (store?.length ?? 0); index += 1) {
      const key = store?.key(index);
      if (key != null && key.startsWith(prefix)) {
        names.add(key);
      }
    }
    return [...names];
  }
  for (const entry of new Directory(Paths.document).list()) {
    if (entry instanceof File && entry.name.startsWith(prefix)) {
      names.add(entry.name.replace(/\.tmp$/, ""));
    }
  }
  return [...names];
}

/** Remove a key's value, target and temporary file alike. */
export function deleteJson(fileName: string, webKey: string): void {
  if (Platform.OS === "web") {
    try {
      globalThis.localStorage?.removeItem(webKey);
    } catch {
      // Nothing kept is the same as nothing removed.
    }
    return;
  }
  for (const name of [fileName, fileName + TEMP]) {
    try {
      const file = documentFile(name);
      if (file.exists) {
        file.delete();
      }
    } catch {
      // A file that will not delete still reads as nothing.
    }
  }
}
