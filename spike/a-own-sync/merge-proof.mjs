import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "./client.mjs";
import { createServer, compact } from "./server.mjs";
import { rowOf, detId } from "./core.mjs";

const dir = fs.mkdtempSync(path.join(process.env.OUT ?? os.tmpdir(), "merge-"));
const fields = (c, id, cols) => Object.fromEntries(cols.map((k) => [k, rowOf(c.db, "tasks", id)[k]]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function world(tag, clocks = {}) {
  const server = await createServer(path.join(dir, `${tag}-central.db`));
  const phone = new Client(path.join(dir, `${tag}-phone.db`), "phone", { now: clocks.phone });
  const desk = new Client(path.join(dir, `${tag}-desk.db`), "desk", { now: clocks.desk });
  return { server, phone, desk, close: async () => { phone.close(); desk.close(); await server.close(); } };
}
async function syncAll(w) {
  for (let i = 0; i < 2; i++) { await w.phone.syncWith(w.server.url); await w.desk.syncWith(w.server.url); }
}
async function seed(w, extra = {}) {
  const id = detId("t", "demo");
  w.phone.set("tasks", id, { kind: "tasks", name: "Pay rent", title: "Pay rent", created: "2026-12-01T09:00:00", due: "2026-12-20", deleted: 0, ...extra });
  await syncAll(w);
  return id;
}
const report = [];
const show = (title, lines) => { report.push(`\n## ${title}`); for (const l of lines) report.push(l); };
const cols = ["title", "due", "completed", "deleted"];

let t = 1_800_000_000_000;
const clock = (start) => { const f = () => f.v; f.v = start; return f; };
const SEC = 1000, MIN = 60_000;

{
  const w = await world("a", { phone: clock(t), desk: clock(t) });
  const id = await seed(w);
  w.phone.now.v = t + 10 * SEC; w.phone.set("tasks", id, { due: "2026-12-24" });
  w.desk.now.v = t + 12 * SEC; w.desk.set("tasks", id, { title: "Pay the rent" });
  const before = { phone: fields(w.phone, id, cols), desk: fields(w.desk, id, cols) };
  await syncAll(w);
  const end = { phone: fields(w.phone, id, cols), desk: fields(w.desk, id, cols), central: fields(w.server, id, cols) };
  show("1. Phone changes due, desktop changes title (both offline)", [
    `before sync, phone:   ${JSON.stringify(before.phone)}`, `before sync, desktop: ${JSON.stringify(before.desk)}`,
    `after sync, phone:    ${JSON.stringify(end.phone)}`, `after sync, desktop:  ${JSON.stringify(end.desk)}`,
    `after sync, central:  ${JSON.stringify(end.central)}`,
    `RESULT: ${same(end.phone, end.desk) && same(end.phone, end.central) && end.phone.due === "2026-12-24" && end.phone.title === "Pay the rent" ? "PASS both edits kept, all three equal" : "FAIL"}`]);
  await w.close();
}
{
  const w = await world("b", { phone: clock(t), desk: clock(t) });
  const id = await seed(w);
  w.phone.now.v = t + 10 * SEC; w.phone.set("tasks", id, { title: "Rent (phone)" });
  w.desk.now.v = t + 20 * SEC; w.desk.set("tasks", id, { title: "Rent (desk)" });
  await syncAll(w);
  const end = { phone: fields(w.phone, id, cols), desk: fields(w.desk, id, cols), central: fields(w.server, id, cols) };
  show("2. Both change the title (desktop's clock is later)", [
    `after sync, phone:   ${JSON.stringify(end.phone)}`, `after sync, desktop: ${JSON.stringify(end.desk)}`, `after sync, central: ${JSON.stringify(end.central)}`,
    `RESULT: ${same(end.phone, end.desk) && same(end.phone, end.central) && end.phone.title === "Rent (desk)" ? "PASS later write wins, all three equal" : "FAIL"}`]);
  await w.close();
}
{
  const w = await world("c", { phone: clock(t), desk: clock(t) });
  const id = await seed(w);
  w.phone.now.v = t + 10 * SEC; w.phone.set("tasks", id, { deleted: 1 });
  w.desk.now.v = t + 20 * SEC; w.desk.set("tasks", id, { due: "2026-12-30" });
  await syncAll(w);
  const end = { phone: fields(w.phone, id, cols), desk: fields(w.desk, id, cols), central: fields(w.server, id, cols) };
  const live = JSON.parse(await (await fetch(`${w.server.url}/tasks`, { headers: { authorization: "Bearer spike" } })).text()).length;
  w.desk.now.v = t + 30 * SEC; w.desk.set("tasks", id, { deleted: 0 });
  await syncAll(w);
  show("3. Phone deletes, desktop edits due (offline)", [
    `after sync, phone:   ${JSON.stringify(end.phone)}`, `after sync, desktop: ${JSON.stringify(end.desk)}`, `after sync, central: ${JSON.stringify(end.central)}`,
    `live rows on central: ${live} (the delete holds; the edit is kept on the dead row)`,
    `restore on desktop, then sync: phone deleted=${rowOf(w.phone.db, "tasks", id).deleted}, due=${rowOf(w.phone.db, "tasks", id).due}`,
    `RESULT: ${same(end.phone, end.desk) && same(end.phone, end.central) && end.phone.deleted === 1 && live === 0 && rowOf(w.phone.db, "tasks", id).deleted === 0 ? "PASS delete is a tombstone cell, edits merge, restore works" : "FAIL"}`]);
  await w.close();
}
{
  const w = await world("d", { phone: clock(t), desk: clock(t - 10 * MIN) });
  const id = await seed(w);
  w.phone.now.v = t + 10 * SEC; w.phone.set("tasks", id, { title: "Edited first, phone clock right" });
  w.desk.now.v = t - 10 * MIN + 20 * SEC; w.desk.set("tasks", id, { title: "Edited last, desktop clock 10 min behind" });
  await syncAll(w);
  const end = fields(w.phone, id, cols);
  show("4. Clock skew: desktop clock is 10 minutes behind, edits last", [
    `end state everywhere: ${JSON.stringify(end)}`,
    `RESULT: ${end.title.startsWith("Edited first") ? "KNOWN LIMIT the older real edit wins because the desktop clock lags. A hybrid clock fixes order after a device has seen the other's stamp, not skew before" : "unexpected"}`]);
  await w.close();
}
{
  const w = await world("e", { phone: clock(t), desk: clock(t) });
  const id = detId("t", "rep");
  w.phone.set("tasks", id, { kind: "tasks", name: "Take supplements", title: "Take supplements", created: "2026-12-01T09:00:00", due: "2026-12-09T18:30", recurrence: "FREQ=DAILY", deleted: 0 });
  await syncAll(w);
  w.phone.now.v = t + 10 * SEC; const a = w.phone.tick(id, { at: "2026-12-09T18:31:00", nextDue: "2026-12-10T18:30" });
  w.desk.now.v = t + 20 * SEC; const b = w.desk.tick(id, { at: "2026-12-09T18:32:00", nextDue: "2026-12-10T18:30" });
  await syncAll(w);
  const rows = (c) => c.db.prepare("SELECT name,due,completed,previous FROM tasks ORDER BY name").all().map((r) => ({ ...r }));
  const ok = same(rows(w.phone), rows(w.desk)) && w.phone.db.prepare("SELECT COUNT(*) n FROM tasks").get().n === 2;
  const id2 = detId("t", "rep2");
  w.phone.set("tasks", id2, { kind: "tasks", name: "Water plants", title: "Water plants", created: "2026-12-01T09:00:00", due: "2026-12-09T18:30", recurrence: "FREQ=DAILY", deleted: 0 });
  await syncAll(w);
  w.phone.now.v = t + 30 * SEC; w.phone.tick(id2, { at: "2026-12-09T18:31:00", nextDue: "2026-12-10T18:30" });
  w.desk.now.v = t + 40 * SEC; w.desk.tick(id2, { at: "2026-12-09T18:32:00", nextDue: "2026-12-11T18:30" });
  await syncAll(w);
  const days = w.phone.db.prepare("SELECT due FROM tasks WHERE previous=? ORDER BY due").all(id2).map((r) => r.due);
  const okDays = same(days, ["2026-12-10T18:30", "2026-12-11T18:30"]);
  show("5. Both devices tick one repeating task offline", [
    `rows on the phone after sync: ${JSON.stringify(rows(w.phone))}`, `rows on the desktop after sync: ${JSON.stringify(rows(w.desk))}`,
    `completed time: later tick wins per cell (${rowOf(w.phone.db, "tasks", id).completed})`,
    `two ticks of one task with different next due days: next rows ${JSON.stringify(days)}`,
    `RESULT: ${ok && okDays ? "PASS one next occurrence for one due day, a row per due day. The id comes from the task id and the next due. In markdown the same case rests on LiveSync merging two creates of one file name (inferred, not tested here)" : "FAIL"}`]);
  await w.close();
}
{
  const w = await world("f", { phone: clock(t), desk: clock(t) });
  const id = await seed(w);
  w.phone.now.v = t + 60 * SEC;
  for (let i = 0; i < 100; i++) w.phone.set("tasks", id, { title: `edit ${i}` });
  await syncAll(w);
  const n = () => w.server.db.prepare("SELECT COUNT(*) n FROM changes").get().n;
  const before = n();
  const bytes = () => { w.server.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); return fs.statSync(path.join(dir, "f-central.db")).size; };
  const b0 = bytes();
  compact(w.server.db);
  w.server.db.exec("VACUUM");
  const b1 = bytes();
  await w.desk.syncWith(w.server.url);
  show("6. Growth: 100 edits to one task's title, then compaction on the central store", [
    `feed rows before compaction: ${before}, after: ${n()}`, `central db bytes before: ${b0}, after compact and vacuum: ${b1}`,
    `late client still converges: desk title = ${rowOf(w.desk.db, "tasks", id).title}`,
    `RESULT: ${rowOf(w.desk.db, "tasks", id).title === "edit 99" ? "PASS" : "FAIL"}`]);
  await w.close();
}
{
  const w = await world("g", { phone: clock(t), desk: clock(t) });
  const id = await seed(w);
  const before = await w.phone.push(w.server.url);
  const pulled = await w.desk.pull(w.server.url);
  const again = await w.desk.pull(w.server.url);
  show("7. Replays do nothing", [`second push sends ${before} changes; desktop's repeated pull applies ${again} new`, `RESULT: ${before === 0 && again === 0 ? "PASS push and pull are idempotent and cursor based" : "FAIL"}`]);
  await w.close();
}
console.log(report.join("\n"));
fs.rmSync(dir, { recursive: true, force: true });
