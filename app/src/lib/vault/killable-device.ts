import type { VaultWriter } from "@/lib/vault/adapter";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
  type VaultSeed,
} from "@/lib/vault/adapters/memory";
import { sharedFakeAppFiles as appFiles } from "@/testing/fake-app-files";

export type Notes = VaultSeed;
export type KillPoint = { op: number; when: "before" | "during" };
type Disk = { notes: VaultSeed; app: Map<string, string> };
type Proto = Record<"writeSync" | "moveSync" | "delete", (...args: unknown[]) => unknown>;

const proto = appFiles.File.prototype as unknown as Proto;
const real = { writeSync: proto.writeSync, moveSync: proto.moveSync, delete: proto.delete };

export const device = {
  vault: null as VaultWriter | null,
  root: MEMORY_ROOT,
  memory: createMemoryVault(),
  ops: [] as string[],
  dead: false,
  killPoint: null as KillPoint | null,
  disk: null as Disk | null,
};

function die(): never {
  device.dead = true;
  device.disk = { notes: device.memory.hooks.files(), app: new Map(appFiles.files) };
  throw new Error("killed");
}

function guarded(label: string, run: () => unknown, during: () => unknown): unknown {
  if (device.dead) {
    throw new Error("the process is gone");
  }
  device.ops.push(label);
  if (device.ops.length !== device.killPoint?.op) {
    return run();
  }
  if (device.killPoint.when === "before") {
    return die();
  }
  try {
    during();
  } catch {
    return die();
  }
  return die();
}

function killableVault(memory: MemoryVault): VaultWriter {
  const changes = (label: string, run: () => Promise<unknown>) => async () => {
    if (device.dead) {
      throw new Error("the process is gone");
    }
    device.ops.push(label);
    const kill = device.ops.length === device.killPoint?.op ? device.killPoint : null;
    if (kill?.when === "before") {
      return die();
    }
    const result = await run();
    if (device.dead) {
      throw new Error("the process is gone");
    }
    return kill == null ? result : die();
  };
  return {
    ...memory,
    write: (uri, text) => changes("note write", () => memory.write(uri, text))() as Promise<void>,
    create: (folder, name, text) =>
      changes("note create", () => memory.create(folder, name, text))() as ReturnType<
        MemoryVault["create"]
      >,
  };
}

export function boot(notes: VaultSeed): void {
  device.memory = createMemoryVault(notes);
  device.vault = killableVault(device.memory);
  device.ops = [];
  device.dead = false;
  device.killPoint = null;
  device.disk = null;
}

export function kill(): void {
  if (!device.dead) {
    try {
      die();
    } catch {
      return;
    }
  }
}

export function bootFromDisk(change: (notes: VaultSeed) => VaultSeed = (notes) => notes): void {
  const { disk } = device;
  if (disk == null) {
    throw new Error("nothing was killed");
  }
  appFiles.files.clear();
  for (const [uri, text] of disk.app) {
    appFiles.files.set(uri, text);
  }
  boot(change(disk.notes));
}

export function installKillableDisk(): void {
  appFiles.reset();
  proto.writeSync = function (this: unknown, ...args: unknown[]) {
    return guarded("line write", () => real.writeSync.apply(this, args), () => {
      appFiles.tearNextWrite();
      real.writeSync.apply(this, args);
    });
  };
  proto.moveSync = function (this: unknown, ...args: unknown[]) {
    return guarded("line move", () => real.moveSync.apply(this, args), () => {
      appFiles.killDuringMove();
      real.moveSync.apply(this, args);
    });
  };
  proto.delete = function (this: unknown, ...args: unknown[]) {
    return guarded("line delete", () => real.delete.apply(this, args), () => {
      real.delete.apply(this, args);
    });
  };
}

export function restoreDisk(): void {
  Object.assign(proto, real);
  appFiles.reset();
}
