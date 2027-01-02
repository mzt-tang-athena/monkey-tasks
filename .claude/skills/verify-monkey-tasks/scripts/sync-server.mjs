#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [file, port, tokenFile] = process.argv.slice(2);
if (tokenFile === undefined) {
  process.stderr.write("usage: sync-server.mjs <database file> <port> <token file>\n");
  process.exit(2);
}

const app = join(dirname(fileURLToPath(import.meta.url)), "../../../../app");
const load = (name) =>
  import(pathToFileURL(join(app, "node_modules/@mzt-tang-athena/schemas/dist", name)).href);
const core = await load("index.js");
const { openSqlite } = await load("sqlite.js");

const isNew = !existsSync(file);
const db = openSqlite(file);
core.migrateCentral(db);
if (isNew) {
  const clock = new core.Clock(db, "another-device");
  for (const [at, title] of ["Water the plants", "Call the bank", "Book a dentist"].entries()) {
    core.writeCells(db, clock, "tasks", `5eed5eed5eed5eed5ee${at}`, {
      kind: "tasks",
      name: title,
      title,
      created: "2026-12-15",
    });
  }
  core.recordPush(db, core.pendingChanges(db));
}

const token = readFileSync(tokenFile, "utf8").trim();
const requests = [];
const facts = () => {
  const tasks = db.all("SELECT * FROM tasks ORDER BY id");
  return {
    tasks: tasks.length,
    titles: tasks.map((task) => task.title),
    changes: db.get("SELECT COUNT(*) AS n FROM changes").n,
    rows: createHash("sha256").update(JSON.stringify(tasks)).digest("hex").slice(0, 16),
    pushes: requests.filter(({ path }) => path === "/push").length,
    pulls: requests.filter(({ path }) => path === "/pull"),
    refused: requests.filter(({ status }) => status === 401).length,
  };
};

async function answer(request, url) {
  if (url.pathname === "/facts") return [200, facts()];
  if (request.headers.authorization !== `Bearer ${token}`) return [401, { error: "token" }];
  if (url.pathname === "/pull") {
    const since = Number(url.searchParams.get("since"));
    const reply = core.centralChangesSince(db, since, url.searchParams.get("node"));
    return [200, { ...reply, now: Date.now() }, { since, sent: reply.changes.length }];
  }
  if (url.pathname === "/push") {
    let body = "";
    for await (const part of request) body += part;
    return [200, { ...core.recordPush(db, JSON.parse(body).changes), now: Date.now() }];
  }
  return [404, {}];
}

createServer(async (request, response) => {
  const url = new URL(request.url, "http://scratch");
  const [status, body, seen] = await answer(request, url);
  if (url.pathname !== "/facts") requests.push({ path: url.pathname, status, ...seen });
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}).listen(Number(port), "127.0.0.1", () => process.stdout.write("listening\n"));
