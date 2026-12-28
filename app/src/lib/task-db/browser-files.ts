import { AccessHandlePoolVFS } from "expo-sqlite-web/wa-sqlite/AccessHandlePoolVFS";
import type { Wasm } from "./wasm-handle";

const POOL_FILES = 6;
const NO_PROMISES = 0;
const IO_ERROR = 10;
const FULL = 13;

function outOfRoom(error: unknown): boolean {
  return (error as { name?: unknown }).name === "QuotaExceededError";
}

function answered(work: () => number): number {
  try {
    return work();
  } catch (error) {
    return outOfRoom(error) ? FULL : IO_ERROR;
  }
}

export class BrowserFiles extends AccessHandlePoolVFS {
  static async open(folder: string, wasm: Wasm): Promise<BrowserFiles> {
    const files = new BrowserFiles(folder, wasm);
    try {
      await files.isReady();
      await files.addCapacity(POOL_FILES - files.getCapacity());
      return files;
    } catch (error) {
      await files.close();
      throw outOfRoom(error)
        ? new Error("database or disk is full", { cause: error })
        : error;
    }
  }

  jDeviceCharacteristics(): number {
    return NO_PROMISES;
  }

  jWrite(file: number, bytes: Uint8Array, at: number): number {
    return answered(() => super.jWrite(file, bytes, at));
  }

  jTruncate(file: number, size: number): number {
    return answered(() => super.jTruncate(file, size));
  }

  jSync(file: number, flags: number): number {
    return answered(() => super.jSync(file, flags));
  }

  jDelete(path: string, syncFolder: number): number {
    return answered(() => super.jDelete(path, syncFolder));
  }

  jClose(file: number): number {
    return answered(() => super.jClose(file));
  }
}
