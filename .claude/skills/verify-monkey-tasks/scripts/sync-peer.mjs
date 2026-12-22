#!/usr/bin/env node
// A second device for the sync proof: a node client on the contracts
// functions, with its own database file and node id. It writes the same
// probe row the app's probe build writes. It never reads a token from
// anywhere but the file it is given.
//
//   sync-peer.mjs <title|sync|show> [text]
//
// Env: PEER_DB (file), PEER_URL, PEER_TOKEN_FILE, PEER_NODE.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "../../../../app");
const load = (file) =>
  import(pathToFileURL(join(app, "node_modules/@mzt-tang-athena/schemas/dist", file)).href);
const core = await load("index.js");
const { openSqlite } = await load("sqlite.js");

const need = (name) => process.env[name] ?? (process.stderr.write(`set ${name}\n`), process.exit(2));
const file = need("PEER_DB");
const url = need("PEER_URL").replace(/\/+$/, "");
const token = readFileSync(need("PEER_TOKEN_FILE"), "utf8").trim();
const node = process.env.PEER_NODE ?? "peer-node";
const ROW = "5eed5eed5eed5eed5eed";

const db = openSqlite(file);
const clock = new core.Clock(db, node);

async function call(method, path, body) {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
  return response.json();
}

async function sync() {
  const sent = core.pendingChanges(db);
  if (sent.length > 0) {
    const reply = core.pushResponse.parse(await call("POST", "/push", { node, changes: sent }));
    core.applyPushResponse(db, clock, reply, sent);
  }
  const cursor = Number(db.get("SELECT v FROM meta WHERE k='cursor'")?.v ?? 0);
  const pulled = core.pullResponse.parse(await call("GET", `/pull?since=${cursor}&node=${node}`));
  core.applyPull(db, clock, pulled);
  return { sent: sent.length, received: pulled.changes.length };
}

const title = () => db.get("SELECT title FROM tasks WHERE id=?", ROW)?.title ?? null;

const [command, text] = process.argv.slice(2);
if (command === "title") {
  const exists = db.get("SELECT 1 AS x FROM tasks WHERE id=?", ROW) !== undefined;
  core.writeCells(
    db,
    clock,
    "tasks",
    ROW,
    exists ? { title: text } : { kind: "tasks", name: "Sync probe", created: "2026-12-15", title: text },
  );
  console.log(JSON.stringify({ node, wrote: text, ...(await sync()), title: title() }));
} else if (command === "sync") {
  console.log(JSON.stringify({ node, ...(await sync()), title: title() }));
} else if (command === "show") {
  console.log(JSON.stringify({ node, title: title() }));
} else {
  process.stderr.write("usage: sync-peer.mjs <title|sync|show> [text]\n");
  process.exit(2);
}
db.close();
