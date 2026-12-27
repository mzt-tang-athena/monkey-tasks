declare module "expo-sqlite-web/SyncSerializer" {
  export function deserialize<T>(json: string): T;
}

declare module "expo-sqlite-web/WorkerChannel" {
  export function invokeWorkerAsync(
    worker: Worker,
    type: string,
    data: unknown,
  ): Promise<unknown>;
  export function workerMessageHandler(event: MessageEvent): void;
  export function sendWorkerResult(answer: unknown): void;
}
