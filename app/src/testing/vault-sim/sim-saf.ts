import { createFakeSaf, type FakeSaf } from "@/testing/fake-saf";

export type GateStep =
  | "read"
  | "list"
  | "makeFolder"
  | "create"
  | "truncate"
  | "bytes"
  | "delete";

export type Gate = (step: GateStep) => Promise<void>;

const ROOT_PREFIX = "primary:vault/";

export function pathOf(uri: string): string {
  const marker = "/document/";
  const at = uri.indexOf(marker);
  if (at === -1) {
    return "";
  }
  const id = decodeURIComponent(uri.slice(at + marker.length));
  return id.startsWith(ROOT_PREFIX) ? id.slice(ROOT_PREFIX.length) : "";
}

export function createSimSaf() {
  const saf: FakeSaf = createFakeSaf();
  const open: Gate = async () => undefined;
  let gate: Gate = open;
  const inner = saf.module;
  const innerFiles = saf.fileModule;
  const isApp = (uri: string) => uri.startsWith("file://");

  const legacy = {
    ...inner,
    StorageAccessFramework: {
      ...inner.StorageAccessFramework,
      async readDirectoryAsync(uri: string) {
        await gate("list");
        return inner.StorageAccessFramework.readDirectoryAsync(uri);
      },
      async makeDirectoryAsync(parentUri: string, name: string) {
        await gate("makeFolder");
        return inner.StorageAccessFramework.makeDirectoryAsync(parentUri, name);
      },
      async createFileAsync(parentUri: string, name: string, mime: string) {
        await gate("create");
        return inner.StorageAccessFramework.createFileAsync(
          parentUri,
          name,
          mime,
        );
      },
    },
    async readAsStringAsync(uri: string) {
      if (!isApp(uri)) {
        await gate("read");
      }
      return inner.readAsStringAsync(uri);
    },
    async deleteAsync(uri: string, options: { idempotent?: boolean } = {}) {
      if (!isApp(uri)) {
        await gate("delete");
      }
      return inner.deleteAsync(uri, options);
    },
  };

  const files = {
    FileMode: innerFiles.FileMode,
    File: class {
      private readonly real: InstanceType<typeof innerFiles.File>;

      constructor(private readonly uri: string) {
        this.real = new innerFiles.File(uri);
      }

      async text(): Promise<string> {
        await gate("read");
        return this.real.text();
      }

      open(mode: string) {
        const uri = this.uri;
        const real = this.real;
        const truncating = mode === innerFiles.FileMode.Truncate;
        return {
          async writeBytes(bytes: Uint8Array): Promise<void> {
            if (truncating) {
              await gate("truncate");
              saf.truncate(uri);
            }
            await gate("bytes");
            await real.open(innerFiles.FileMode.WriteOnly).writeBytes(bytes);
          },
          close(): void {},
        };
      }
    },
  };

  return {
    saf,
    legacy,
    files,
    setGate(next: Gate | null): void {
      gate = next ?? open;
    },
    reset(): void {
      saf.reset();
      gate = open;
    },
  };
}

export type SimSaf = ReturnType<typeof createSimSaf>;

export const sharedSimSaf = createSimSaf();
