/**
 * The one port in front of the vault folder (ADR 0037). Every file call
 * goes through it. Android uses the SAF adapter. The web preview, the
 * component tests and Playwright use the memory adapter. A uri is
 * opaque outside the adapter that made it.
 *
 * The port has two halves (ADR 20261210-how-the-app-writes-the-vault).
 * The app hands out a `VaultReader` and keeps the `VaultWriter` for the
 * lane, so code that holds a reader cannot call `write`: tsc stops it.
 * A lint rule stops any import of the writer outside `lib/vault`.
 */

/**
 * One entry in a folder. On SAF, `isFolder` is a cheap guess from the
 * name: a name with a dot reads as a file. `findFolder` checks.
 */
export type VaultEntry = { uri: string; name: string; isFolder: boolean };

/** What every screen reads. It lists and reads, and changes nothing. */
export interface VaultReader {
  readonly kind: "saf" | "memory";
  /** The root the user granted before, or null. */
  savedRoot(): Promise<string | null>;
  /** Ask for a root. Null when the user cancels. */
  requestRoot(): Promise<string | null>;
  /** The entries in a folder, sorted by name. */
  list(folderUri: string): Promise<VaultEntry[]>;
  /**
   * The folder with this name, or null. A file with the name is not it.
   * SAF probes a name with a dot only, so there a file named "Tasks",
   * with no extension, passes for a folder.
   */
  findFolder(parentUri: string, name: string): Promise<string | null>;
  read(uri: string): Promise<string>;
  parentOf(uri: string): string;
}

/**
 * What only a lane job holds (ADR 20261210-how-the-app-writes-the-vault).
 * It reads too, so a job reads and writes its note in one turn.
 */
export interface VaultWriter extends VaultReader {
  /**
   * The provider may rename a taken name, for example "Journal (1)".
   * Callers go through `ensureFolder`, which checks the name returned.
   */
  makeFolder(
    parentUri: string,
    name: string,
  ): Promise<{ uri: string; name: string }>;
  /** Replace the text of a file that exists. */
  write(uri: string, text: string): Promise<void>;
  /** The provider may rename a taken name, for example "x (1).md". */
  create(
    folderUri: string,
    fileName: string,
    text: string,
  ): Promise<{ uri: string; fileName: string }>;
  /** A file already gone is not an error. */
  remove(uri: string): Promise<void>;
}
