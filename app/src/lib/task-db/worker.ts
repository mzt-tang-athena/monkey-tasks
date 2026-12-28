import type { DbValue } from "@mzt-tang-athena/schemas";
import { AccessHandlePoolVFS } from "expo-sqlite-web/wa-sqlite/AccessHandlePoolVFS";
import { Factory } from "expo-sqlite-web/wa-sqlite/sqlite-api";
import startSqlite from "expo-sqlite-web/wa-sqlite/wa-sqlite";
import wasmUrl from "expo-sqlite-web/wa-sqlite/wa-sqlite.wasm";
import { dbFromExpo, type ExpoHandle } from "./driver";
import { land, type Landing } from "./landing";
import { wasmHandle, type Wasm } from "./wasm-handle";
import { sendWorkerResult, type WorkerMessage } from "./worker-channel";

const FOLDER = "expo-sqlite";
const LAST_PAGE_LETS_GO_WITHIN_MS = 2500;

type Sqlite = { wasm: Wasm; api: ReturnType<typeof Factory> };

let sqlite: Sqlite | null = null;
let handle: ExpoHandle | null = null;
let turn: Promise<void> | null = null;

function untilTheLastPageLetsGo(): Promise<void> {
  turn ??= new Promise((goOn) => {
    const holdWhileThisWorkerLives = () => {
      goOn();
      return new Promise(() => undefined);
    };
    const signal = AbortSignal.timeout(LAST_PAGE_LETS_GO_WITHIN_MS);
    navigator.locks
      .request(FOLDER, { signal }, holdWhileThisWorkerLives)
      .catch(() => {
        turn = null;
        goOn();
      });
  });
  return turn;
}

async function start(): Promise<Sqlite> {
  const wasm = await startSqlite({ locateFile: () => wasmUrl });
  const api = Factory(wasm);
  await untilTheLastPageLetsGo();
  api.vfs_register(await AccessHandlePoolVFS.create(FOLDER, wasm), true);
  return { wasm, api };
}

async function open(file: string): Promise<void> {
  sqlite ??= await start();
  handle ??= wasmHandle(
    sqlite.wasm,
    await sqlite.api.open_v2(file, undefined, FOLDER),
  );
}

function opened(): ExpoHandle {
  if (handle === null) {
    throw new Error("The task database is not open");
  }
  return handle;
}

function answer({ type, data }: WorkerMessage): unknown {
  if (type === "land") {
    return land(dbFromExpo(opened()), data as Landing);
  }
  const [source, ...params] = data as [string, ...DbValue[]];
  switch (type) {
    case "execSync":
      return opened().execSync(source);
    case "runSync":
      return opened().runSync(source, ...params);
    case "getFirstSync":
      return opened().getFirstSync(source, ...params);
    case "getAllSync":
      return opened().getAllSync(source, ...params);
    default:
      throw new Error(`The task database does not know "${type}"`);
  }
}

self.onmessage = ({ data: message }: MessageEvent<WorkerMessage>) => {
  const { id, isSync, lockBuffer, resultBuffer } = message;
  const syncTrait = isSync ? { lockBuffer, resultBuffer } : undefined;
  const send = (result: unknown) =>
    sendWorkerResult({ id, result, error: null, syncTrait });
  const fail = (thrown: unknown) => {
    const error = thrown instanceof Error ? thrown : new Error(String(thrown));
    sendWorkerResult({ id, result: null, error, syncTrait });
  };
  if (message.type === "open") {
    open(message.data as string).then(send, fail);
    return;
  }
  try {
    send(answer(message));
  } catch (thrown) {
    fail(thrown);
  }
};
