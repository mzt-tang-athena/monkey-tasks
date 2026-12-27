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
