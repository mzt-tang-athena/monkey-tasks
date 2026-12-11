import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";

/**
 * One small JSON value kept in the app's own folder, so it outlives the
 * process. The background task and the app read the same files. The web
 * preview keeps the value in local storage instead.
 *
 * A kill can land anywhere in a write, so the value lands in a
 * temporary file first and is moved onto the target after. The move
 * deletes the target before it renames, so a read that finds no target
 * falls back to a whole temporary file. A file that does not parse is
 * dropped, never returned.
 */
const TEMP = ".tmp";

function documentFile(fileName: string): File {
  return new File(Paths.document, fileName);
}

/** The value in one file, or undefined when the file is missing or torn. */
function parseFile(fileName: string): { value: unknown } | undefined {
  try {
    const file = documentFile(fileName);
    return file.exists ? { value: JSON.parse(file.textSync()) } : undefined;
  } catch {
    return undefined;
  }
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
  return parseFile(fileName + TEMP)?.value;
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
