import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { open, applyCell, inTx, rowOf } from "./core.mjs";

/**
 * The athena side: one Node process, one SQLite file. It keeps the
 * append-only change feed and the merged tables, so an agent or the
 * Obsidian export can read plain rows.
 */
export function createServer(file, { token = "spike", port = 0 } = {}) {
  const db = open(file);
  db.exec(`CREATE TABLE IF NOT EXISTS changes(
    seq INTEGER PRIMARY KEY AUTOINCREMENT, hlc TEXT, tbl TEXT, row TEXT, col TEXT, val TEXT, node TEXT,
    UNIQUE(hlc,tbl,row,col))`);
  const ins = db.prepare("INSERT OR IGNORE INTO changes(hlc,tbl,row,col,val,node) VALUES(?,?,?,?,?,?)");
  const feed = db.prepare("SELECT seq,hlc,tbl,row,col,val,node FROM changes WHERE seq>? AND node<>? ORDER BY seq");
  const maxSeq = db.prepare("SELECT COALESCE(MAX(seq),0) AS s FROM changes");

  const handle = async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end(); return; }
    const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    if (req.method === "POST" && url.pathname === "/push") {
      let body = ""; for await (const c of req) body += c;
      const { changes } = JSON.parse(body);
      inTx(db, () => {
        for (const c of changes) { ins.run(c.hlc, c.tbl, c.row, c.col, c.val, c.node); applyCell(db, c); }
      });
      return send(200, { accepted: changes.length, seq: maxSeq.get().s });
    }
    if (req.method === "GET" && url.pathname === "/pull") {
      const since = Number(url.searchParams.get("since") ?? 0);
      const rows = feed.all(since, url.searchParams.get("node") ?? "");
      return send(200, { changes: rows, seq: maxSeq.get().s });
    }
    if (req.method === "GET" && url.pathname === "/tasks") {
      const ids = db.prepare("SELECT id FROM tasks WHERE deleted=0").all().map((r) => r.id);
      return send(200, ids.map((id) => rowOf(db, "tasks", id)));
    }
    send(404, {});
  };

  const server = http.createServer((req, res) => handle(req, res).catch((e) => { res.writeHead(500).end(String(e)); }));
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () =>
    resolve({ db, server, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.close(() => { db.close(); r(); }); }) })));
}

/**
 * Keep only the winning change of each cell. Last write wins needs
 * nothing else, so history can go. A client whose cursor is behind
 * still reaches the same end state.
 */
export function compact(db) {
  db.exec(`DELETE FROM changes WHERE seq NOT IN (
    SELECT seq FROM changes c WHERE hlc=(SELECT MAX(hlc) FROM changes d WHERE d.tbl=c.tbl AND d.row=c.row AND d.col=c.col))`);
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const s = await createServer(process.env.DB ?? "central.db", { port: Number(process.env.PORT ?? 8787), token: process.env.TOKEN ?? "spike" });
  console.log("listening", s.url);
}
