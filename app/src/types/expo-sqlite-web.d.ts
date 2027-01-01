declare module "expo-sqlite-web/SyncSerializer" {
  export function serialize(value: unknown): string;
  export function deserialize<T>(json: string): T;
}

declare module "expo-sqlite-web/WorkerChannel" {
  export function invokeWorkerAsync(
    worker: Worker,
    type: string,
    data: unknown,
  ): Promise<unknown>;
  export function workerMessageHandler(event: MessageEvent): void;
  export type WorkerReply = {
    id: number;
    result: unknown;
    error: Error | null;
    syncTrait?: {
      lockBuffer: SharedArrayBuffer;
      resultBuffer: SharedArrayBuffer;
    };
  };
  export function sendWorkerResult(reply: WorkerReply): void;
}

declare module "expo-sqlite-web/wa-sqlite/wa-sqlite" {
  import type { Wasm } from "@/lib/task-db/wasm-handle";
  export default function startSqlite(options: {
    locateFile?: () => string;
    wasmBinary?: Uint8Array;
    instantiateWasm?: unknown;
  }): Promise<Wasm>;
}

declare module "expo-sqlite-web/wa-sqlite/wa-sqlite.wasm" {
  const url: string;
  export default url;
}

declare module "expo-sqlite-web/wa-sqlite/sqlite-api" {
  import type { Wasm } from "@/lib/task-db/wasm-handle";
  export function Factory(wasm: Wasm): {
    vfs_register(files: object, makeDefault: boolean): number;
    open_v2(file: string, flags?: number, files?: string): Promise<number>;
    serialize(db: number, schema: string): Uint8Array;
    deserialize(db: number, schema: string, bytes: Uint8Array): number;
  };
}

declare module "expo-sqlite-web/wa-sqlite/AccessHandlePoolVFS" {
  import type { Wasm } from "@/lib/task-db/wasm-handle";
  export class AccessHandlePoolVFS {
    constructor(folder: string, wasm: Wasm);
    isReady(): Promise<boolean>;
    getCapacity(): number;
    addCapacity(files: number): Promise<number>;
    close(): Promise<void>;
    jDeviceCharacteristics(file: number): number;
    jWrite(file: number, bytes: Uint8Array, at: number): number;
    jTruncate(file: number, size: number): number;
    jSync(file: number, flags: number): number;
    jDelete(path: string, syncFolder: number): number;
    jClose(file: number): number;
  }
}
