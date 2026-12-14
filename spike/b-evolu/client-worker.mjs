import { idToIdBytes, millisToDateIso, sqliteTrue, timestampBytesToTimestamp } from "@evolu/common";
import { openClient, createQuery, allTasksIncludingDeleted, allLists, taskByName, rowToDb } from "./lib.mjs";

let c = null;
const mutate = (fn) => new Promise((resolve, reject) => fn({ onSuccess: () => resolve(), onError: reject }));

async function byName(name) {
  const rows = await c.evolu.loadQuery(taskByName(name), { cache: false });
  if (rows.length !== 1) throw new Error(`expected 1 row for ${name}, got ${rows.length}`);
  return rows[0];
}

const ops = {
  async open({ dir, appName, mnemonic, online, skewMs = 0 }) {
    if (skewMs) {
      const real = Date.now;
      Date.now = () => real() - skewMs;
    }
    c = await openClient({ dir, appName, mnemonic, online });
    return { ownerId: c.appOwner.id };
  },
  async seed({ row }) {
    let id;
    await mutate((o) => { id = c.evolu.insert("task", rowToDb(row), o).id; });
    return { id };
  },
  async edit({ name, patch }) {
    const r = await byName(name);
    const t0 = Date.now();
    await mutate((o) => c.evolu.update("task", { id: r.id, ...patch }, o));
    return { wallAtWrite: millisToDateIso(t0) };
  },
  async del({ name }) {
    const r = await byName(name);
    await mutate((o) => c.evolu.update("task", { id: r.id, isDeleted: sqliteTrue }, o));
    return {};
  },
  async dump() {
    const rows = await c.evolu.loadQuery(allTasksIncludingDeleted, { cache: false });
    return rows.map((r) => ({ ...r }));
  },
  async history({ name, column }) {
    const r = await c.evolu.loadQuery(createQuery((db) => db.selectFrom("task").select("id").where("name", "=", name)), { cache: false });
    const rows = await c.evolu.loadQuery(
      createQuery((db) =>
        db.selectFrom("evolu_history").select(["value", "timestamp", "column"]).where("table", "=", "task")
          .where("id", "=", idToIdBytes(r[0].id)).where("column", "=", column).orderBy("timestamp", "desc"),
      ),
      { cache: false },
    );
    return rows.map((h) => ({ value: h.value, at: millisToDateIso(timestampBytesToTimestamp(h.timestamp).millis) }));
  },
  async quarantine() {
    const rows = await c.evolu.loadQuery(
      createQuery((db) => db.selectFrom("evolu_message_quarantine").select(["reason", "origin"])),
      { cache: false },
    );
    return { count: rows.length, reasons: [...new Set(rows.map((r) => r.reason))] };
  },
  async connection() {
    const s = c.deps.syncState.get();
    return s ? s.transports.map((t) => t.connection.type) : null;
  },
  async close() {
    setTimeout(() => process.exit(0), 50);
    return {};
  },
};

process.on("message", async (m) => {
  try {
    const result = await ops[m.op](m);
    process.send({ id: m.id, ok: true, result });
  } catch (e) {
    process.send({ id: m.id, ok: false, error: String(e?.stack ?? e) });
  }
});
