/**
 * A stand-in for the `File`/`Paths` API of `expo-file-system`, for the
 * app-private files in a unit test. It keeps files by uri in memory
 * and records every write and move.
 *
 * `moveSync` follows expo-file-system 58 on Android app storage: with
 * `overwrite`, it deletes the target, then renames the source onto it
 * (`CopyMoveStrategy.LocalFile.prepareAsDestination`, then
 * `tryNativeMove`). The two steps are what a kill can land between.
 */
export function createFakeAppFiles() {
  const files = new Map<string, string>();
  const modified = new Map<string, number>();
  let clock = 0;
  let clockStep = 1;
  const writes: string[] = [];
  const moves: string[] = [];
  let writeFailure = false;
  let tearWrite = false;
  let moveKill: "before" | "during" | null = null;
  let listFailure = false;
  let readFailure = false;
  const document = { uri: "file:///documents" };

  class File {
    readonly uri: string;

    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts
        .map((part) => (typeof part === "string" ? part : part.uri))
        .join("/");
    }

    get exists(): boolean {
      return files.has(this.uri);
    }

    get name(): string {
      return this.uri.split("/").pop() ?? "";
    }

    get lastModified(): number | null {
      return modified.get(this.uri) ?? null;
    }

    get size(): number {
      return new TextEncoder().encode(files.get(this.uri) ?? "").length;
    }

    textSync(): string {
      if (readFailure) {
        readFailure = false;
        throw new Error(`the read failed: ${this.uri}`);
      }
      const text = files.get(this.uri);
      if (text == null) {
        throw new Error(`no such file: ${this.uri}`);
      }
      return text;
    }

    writeSync(text: string, options?: { append?: boolean }): void {
      if (writeFailure) {
        throw new Error("disk full");
      }
      writes.push(this.uri);
      clock += clockStep;
      modified.set(this.uri, clock);
      const previous = options?.append ? (files.get(this.uri) ?? "") : "";
      if (tearWrite) {
        tearWrite = false;
        files.set(this.uri, text.slice(0, Math.floor(text.length / 2)));
        throw new Error(`killed mid-write: ${this.uri}`);
      }
      files.set(this.uri, previous + text);
    }

    moveSync(destination: File, options?: { overwrite?: boolean }): void {
      const kill = moveKill;
      moveKill = null;
      if (kill === "before") {
        throw new Error(`killed before move: ${this.uri}`);
      }
      const text = files.get(this.uri);
      if (text == null) {
        throw new Error(`no such file: ${this.uri}`);
      }
      if (files.has(destination.uri)) {
        if (!options?.overwrite) {
          throw new Error(`destination exists: ${destination.uri}`);
        }
        files.delete(destination.uri);
      }
      if (kill === "during") {
        throw new Error(`killed during move: ${this.uri}`);
      }
      moves.push(this.uri);
      files.set(destination.uri, text);
      files.delete(this.uri);
      modified.set(destination.uri, modified.get(this.uri) ?? 0);
      modified.delete(this.uri);
    }

    delete(): void {
      files.delete(this.uri);
    }
  }

  class Directory {
    readonly uri: string;

    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts
        .map((part) => (typeof part === "string" ? part : part.uri))
        .join("/");
    }

    get exists(): boolean {
      return true;
    }

    get name(): string {
      return this.uri.split("/").pop() ?? "";
    }

    create(): void {}

    list(): File[] {
      if (listFailure) {
        listFailure = false;
        throw new Error("the folder would not list");
      }
      const prefix = `${this.uri}/`;
      return [...files.keys()]
        .filter(
          (uri) =>
            uri.startsWith(prefix) &&
            !uri.slice(prefix.length).includes("/"),
        )
        .map((uri) => new File(uri));
    }
  }

  return {
    File,
    Directory,
    document,
    files,
    writes,
    moves,
    tearNextWrite(): void {
      tearWrite = true;
    },
    killBeforeMove(): void {
      moveKill = "before";
    },
    killDuringMove(): void {
      moveKill = "during";
    },
    /** Fail every write until the next reset, as a full disk does. */
    failWrites(): void {
      writeFailure = true;
    },
    failNextList(): void {
      listFailure = true;
    },
    failNextRead(): void {
      readFailure = true;
    },
    holdClock(): void {
      clock += 1;
      clockStep = 0;
    },
    releaseClock(): void {
      clockStep = 1;
    },
    reset(): void {
      files.clear();
      modified.clear();
      clockStep = 1;
      writes.length = 0;
      moves.length = 0;
      writeFailure = false;
      tearWrite = false;
      moveKill = null;
      listFailure = false;
      readFailure = false;
    },
  };
}

/** One instance per test file. Its `vi.mock` factory returns it. */
export const sharedFakeAppFiles = createFakeAppFiles();
