import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

export function traceProcessor() {
  if (process.env.TRACE_PROCESSOR) {
    return process.env.TRACE_PROCESSOR;
  }
  const dir = join(homedir(), ".local/share/perfetto/prebuilts");
  const found = existsSync(dir)
    ? readdirSync(dir).find((name) => name.startsWith("trace_processor_shell"))
    : undefined;
  return found == null ? null : join(dir, found);
}

export function csv(line) {
  const out = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        cur += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}

let scratch = null;

export function query(tp, trace, sql) {
  if (scratch == null) {
    scratch = mkdtempSync(join(tmpdir(), "trace-sql-"));
    process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));
  }
  const file = join(scratch, "q.sql");
  writeFileSync(file, sql);
  const result = spawnSync(tp, ["-q", file, trace], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (result.status !== 0) {
    throw new Error(`trace_processor failed: ${result.stderr}`);
  }
  const lines = result.stdout.split("\n").filter((line) => line !== "");
  if (lines.length === 0) {
    return [];
  }
  const [head, ...rows] = lines;
  const keys = csv(head);
  return rows.map((row) => {
    const cells = csv(row);
    return Object.fromEntries(keys.map((key, i) => [key, cells[i]]));
  });
}
