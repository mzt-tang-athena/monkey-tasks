import { vi } from "vitest";

export class FakeBrowserStorage {
  room = Infinity;
  changes = 0;
  fails: (change: number) => boolean = () => false;
  failure = "QuotaExceededError";
  held = new Set<string>();
  private files = new Map<string, Uint8Array>();

  copy(): FakeBrowserStorage {
    const copy = new FakeBrowserStorage();
    this.files.forEach((bytes, name) => copy.files.set(name, bytes.slice()));
    return copy;
  }

  install() {
    vi.stubGlobal("navigator", {
      ...navigator,
      storage: { getDirectory: async () => this.folder() },
    });
  }

  private folder(): object {
    return {
      getDirectoryHandle: async () => this.folder(),
      getFileHandle: async (name: string) => this.file(name),
      [Symbol.asyncIterator]: () => this.entries(),
    };
  }

  private async *entries() {
    for (const name of [...this.files.keys()]) {
      yield [name, this.file(name)];
    }
  }

  private file(name: string) {
    if (!this.files.has(name)) {
      this.files.set(name, new Uint8Array());
    }
    return { kind: "file", createSyncAccessHandle: async () => this.handle(name) };
  }

  private change() {
    this.changes++;
    if (this.fails(this.changes)) {
      throw new DOMException("The browser refused the change", this.failure);
    }
  }

  private resize(name: string, size: number) {
    const bytes = this.files.get(name)!;
    const growth = size - bytes.length;
    if (growth > this.room) {
      throw new DOMException("No space available", "QuotaExceededError");
    }
    this.room -= growth;
    const next = new Uint8Array(size);
    next.set(bytes.subarray(0, size));
    this.files.set(name, next);
  }

  private handle(name: string) {
    if (this.held.has(name)) {
      throw new Error("Access Handles cannot be created");
    }
    this.held.add(name);
    return {
      read: (into: ArrayBufferView, { at }: { at: number }) => {
        const found = this.files.get(name)!.subarray(at, at + into.byteLength);
        new Uint8Array(into.buffer, into.byteOffset, into.byteLength).set(found);
        return found.length;
      },
      write: (from: ArrayBufferView, { at }: { at: number }) => {
        this.change();
        if (at + from.byteLength > this.files.get(name)!.length) {
          this.resize(name, at + from.byteLength);
        }
        const bytes = new Uint8Array(from.buffer, from.byteOffset, from.byteLength);
        this.files.get(name)!.set(bytes, at);
        return bytes.length;
      },
      truncate: (size: number) => {
        this.change();
        this.resize(name, size);
      },
      getSize: () => this.files.get(name)!.length,
      flush: () => this.change(),
      close: () => void this.held.delete(name),
    };
  }
}
