import type { DbValue } from "@mzt-tang-athena/schemas";
import type { ExpoHandle } from "./driver";

export type Wasm = {
  HEAPU8: Uint8Array;
  UTF8ToString(pointer: number): string;
  getValue(pointer: number, type: "*"): number;
  _getSqliteFree(): number;
  _sqlite3_malloc(bytes: number): number;
  _sqlite3_free(pointer: number): void;
  _sqlite3_errcode(db: number): number;
  _sqlite3_errmsg(db: number): number;
  _sqlite3_exec(db: number, sql: number, callback: 0, context: 0, message: 0): number;
  _sqlite3_prepare_v2(db: number, sql: number, bytes: number, statement: number, tail: 0): number;
  _sqlite3_bind_null(statement: number, at: number): number;
  _sqlite3_bind_int64(statement: number, at: number, low: number, high: number): number;
  _sqlite3_bind_double(statement: number, at: number, value: number): number;
  _sqlite3_bind_text(statement: number, at: number, text: number, bytes: number, free: number): number;
  _sqlite3_step(statement: number): number;
  _sqlite3_reset(statement: number): number;
  _sqlite3_clear_bindings(statement: number): number;
  _sqlite3_column_count(statement: number): number;
  _sqlite3_column_name(statement: number, at: number): number;
  _sqlite3_column_type(statement: number, at: number): number;
  _sqlite3_column_double(statement: number, at: number): number;
  _sqlite3_column_text(statement: number, at: number): number;
  _sqlite3_column_bytes(statement: number, at: number): number;
};

const OK = 0;
const ROW = 100;
const DONE = 101;
const NUMBER_TYPES = [1, 2];
const NULL_TYPE = 5;
const POINTER_BYTES = 4;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

export function wasmHandle(wasm: Wasm, db: number): ExpoHandle {
  const prepared = new Map<string, number>();

  const check = (code: number, expected = [OK]) => {
    if (!expected.includes(code)) {
      const reason = wasm.UTF8ToString(wasm._sqlite3_errmsg(db));
      throw new Error(`Error code ${wasm._sqlite3_errcode(db)}: ${reason}`);
    }
    return code;
  };

  const copyIn = (text: string) => {
    const utf8 = encoder.encode(text);
    const pointer = wasm._sqlite3_malloc(utf8.length + 1);
    wasm.HEAPU8.set(utf8, pointer);
    wasm.HEAPU8[pointer + utf8.length] = 0;
    return { pointer, bytes: utf8.length };
  };

  const prepare = (sql: string) => {
    const known = prepared.get(sql);
    if (known !== undefined) {
      return known;
    }
    const source = copyIn(sql);
    const out = wasm._sqlite3_malloc(POINTER_BYTES);
    try {
      check(wasm._sqlite3_prepare_v2(db, source.pointer, source.bytes, out, 0));
      const statement = wasm.getValue(out, "*");
      prepared.set(sql, statement);
      return statement;
    } finally {
      wasm._sqlite3_free(source.pointer);
      wasm._sqlite3_free(out);
    }
  };

  const bind = (statement: number, at: number, value: DbValue) => {
    if (value === null) {
      return wasm._sqlite3_bind_null(statement, at);
    }
    if (typeof value === "string") {
      const { pointer, bytes } = copyIn(value);
      return wasm._sqlite3_bind_text(statement, at, pointer, bytes, wasm._getSqliteFree());
    }
    if (!Number.isSafeInteger(value)) {
      return wasm._sqlite3_bind_double(statement, at, value);
    }
    const whole = BigInt(value);
    return wasm._sqlite3_bind_int64(
      statement,
      at,
      Number(BigInt.asIntN(32, whole)),
      Number(whole >> 32n),
    );
  };

  const readColumn = (statement: number, at: number): DbValue => {
    const type = wasm._sqlite3_column_type(statement, at);
    if (type === NULL_TYPE) {
      return null;
    }
    if (NUMBER_TYPES.includes(type)) {
      return wasm._sqlite3_column_double(statement, at);
    }
    const from = wasm._sqlite3_column_text(statement, at);
    const bytes = wasm._sqlite3_column_bytes(statement, at);
    return decoder.decode(wasm.HEAPU8.subarray(from, from + bytes));
  };

  const readRow = (statement: number) =>
    Object.fromEntries(
      Array.from({ length: wasm._sqlite3_column_count(statement) }, (_, at) => [
        wasm.UTF8ToString(wasm._sqlite3_column_name(statement, at)),
        readColumn(statement, at),
      ]),
    );

  const query = <T>(sql: string, params: DbValue[], most: number): T[] => {
    const statement = prepare(sql);
    const rows: T[] = [];
    try {
      params.forEach((value, at) => check(bind(statement, at + 1, value)));
      while (
        rows.length < most &&
        check(wasm._sqlite3_step(statement), [ROW, DONE]) === ROW
      ) {
        rows.push(readRow(statement) as T);
      }
      return rows;
    } finally {
      wasm._sqlite3_reset(statement);
      wasm._sqlite3_clear_bindings(statement);
    }
  };

  return {
    execSync(source) {
      const { pointer } = copyIn(source);
      try {
        check(wasm._sqlite3_exec(db, pointer, 0, 0, 0));
      } finally {
        wasm._sqlite3_free(pointer);
      }
    },
    runSync(source, ...params) {
      query(source, params, 1);
    },
    getFirstSync<T>(source: string, ...params: DbValue[]) {
      return query<T>(source, params, 1)[0] ?? null;
    },
    getAllSync<T>(source: string, ...params: DbValue[]) {
      return query<T>(source, params, Infinity);
    },
  };
}
