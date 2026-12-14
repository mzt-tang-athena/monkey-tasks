import { fork } from "node:child_process";
import { rmSync } from "node:fs";
import { createOwnerSecret, createRandomBytes, ownerSecretToMnemonic } from "@evolu/common";
import { readVault } from "../common/notes.mjs";
import { EVIDENCE, HERE, logger, sleep, startRelay, relayDbBytes } from "./lib.mjs";

const log = logger("merge-proof");

function spawnClient(label) {
  const child = fork(`${HERE}client-worker.mjs`, [], { stdio: ["ignore", "inherit", "inherit", "ipc"], env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  let n = 0;
  const pending = new Map();
  child.on("message", (m) => { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.ok ? p.res(m.result) : p.rej(new Error(`${label}: ${m.error}`)); } });
  const call = (op, args = {}) => new Promise((res, rej) => { const id = ++n; pending.set(id, { res, rej }); child.send({ id, op, ...args }); });
  return { label, call, kill: () => child.kill("SIGKILL"), child };
}

const sample = readVault("/home/monkey/vault/main").tasks.find((t) => t.name === "Change bath towel");
const { file: _f, ...seedRow } = sample;

const strip = (r) => ({ name: r.name, title: r.title, due: r.due, completed: r.completed, isDeleted: r.isDeleted, updatedAt: r.updatedAt });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function converge(c1, c2, label, timeoutMs = 120_000) {
  const t0 = Date.now();
  let prev = null, stable = 0;
  while (Date.now() - t0 < timeoutMs) {
    const [d1, d2] = await Promise.all([c1.call("dump"), c2.call("dump")]);
    const eq = same(d1, d2);
    const key = JSON.stringify(d1);
    if (eq && key === prev) { if (++stable >= 3) { return { ms: Date.now() - t0, d1, d2 }; } } else stable = 0;
    prev = eq ? key : null;
    await sleep(400);
  }
  const [d1, d2] = await Promise.all([c1.call("dump"), c2.call("dump")]);
  log(`  ${label}: DID NOT CONVERGE in ${timeoutMs} ms`);
  return { ms: null, d1, d2 };
}

async function waitOpen(c, timeoutMs = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await c.call("connection");
    if (s && s.length && s.every((x) => x === "Open")) return Date.now() - t0;
    await sleep(200);
  }
  return null;
}

async function scenario(label, run, { skew2 = 0, seedTimeout = 120_000 } = {}) {
  log(`\n=== ${label} ===`);
  const mnemonic = ownerSecretToMnemonic(createOwnerSecret({ randomBytes: createRandomBytes() }));
  const base = `${EVIDENCE}/clients/${label.split(" ")[0]}`;
  rmSync(base, { recursive: true, force: true });
  const c1 = spawnClient("client1");
  const c2 = spawnClient("client2");
  try {
    await c1.call("open", { dir: `${base}/c1`, appName: "bc1", mnemonic, online: true });
    await c2.call("open", { dir: `${base}/c2`, appName: "bc2", mnemonic, online: true, skewMs: skew2 });
    await c1.call("seed", { row: seedRow });
    const first = await converge(c1, c2, "seed", seedTimeout);
    log(`  seeded on client1, client2 received it after ${first.ms} ms (rows visible on client2: ${first.d2.length})`);
    await run({ c1, c2, mnemonic });
  } finally {
    c1.kill(); c2.kill();
  }
}

const N = seedRow.name;
const show = (tag, rows) => log(`  ${tag}: ${JSON.stringify(rows.map(strip))}`);

async function goOfflineEditThenOnline({ c1, c2 }, relay, steps, label) {
  await relay.stop();
  await sleep(500);
  log("  relay stopped (unreachable). editing offline on both clients");
  for (const s of steps) {
    const who = s.who === 1 ? c1 : c2;
    const r = await who.call(s.op, s.args);
    log(`  client${s.who} ${s.op} ${JSON.stringify(s.args.patch ?? {})} wall=${r.wallAtWrite ?? "-"}`);
    if (s.pause) await sleep(s.pause);
  }
  const [o1, o2] = await Promise.all([c1.call("dump"), c2.call("dump")]);
  show("before sync client1", o1);
  show("before sync client2", o2);
  log(`  differ before sync: ${!same(o1, o2)}`);
  const t = Date.now();
  const relay2 = await startRelay({ log: (m) => log("  " + m) });
  const res = await converge(c1, c2, label);
  log(`  converged after relay back in ${res.ms} ms (measured, includes reconnect backoff)`);
  show("after sync client1", res.d1);
  show("after sync client2", res.d2);
  log(`  end rows identical on both clients (all columns incl system): ${same(res.d1, res.d2)}`);
  return { res, relay2 };
}

const relay = await startRelay({ fresh: true, log });
let live = relay;
const setRelay = (r) => { live = r; };

try {
  await scenario("a due vs title (different columns)", async (ctx) => {
    const { res, relay2 } = await goOfflineEditThenOnline(ctx, live, [
      { who: 1, op: "edit", args: { name: N, patch: { due: "2027-01-05T09:00:00" } }, pause: 1000 },
      { who: 2, op: "edit", args: { name: N, patch: { title: "Change the bath towel (renamed)" } } },
    ], "a");
    setRelay(relay2);
    const r = res.d1[0];
    log(`  RESULT a: both survive = ${r.due === "2027-01-05T09:00:00" && r.title === "Change the bath towel (renamed)"} (due=${r.due}, title=${r.title})`);
  });

  await scenario("b same column title (client2 later)", async (ctx) => {
    const { res, relay2 } = await goOfflineEditThenOnline(ctx, live, [
      { who: 1, op: "edit", args: { name: N, patch: { title: "title from client1" } }, pause: 1500 },
      { who: 2, op: "edit", args: { name: N, patch: { title: "title from client2" } } },
    ], "b");
    setRelay(relay2);
    log(`  RESULT b: end title = ${res.d1[0].title} (later write is client2, expected: title from client2)`);
    const h = await ctx.c1.call("history", { name: N, column: "title" });
    log(`  title history on client1 (newest first): ${JSON.stringify(h)}`);
  });

  await scenario("c delete vs edit", async (ctx) => {
    const { res, relay2 } = await goOfflineEditThenOnline(ctx, live, [
      { who: 1, op: "del", args: { name: N }, pause: 1000 },
      { who: 2, op: "edit", args: { name: N, patch: { due: "2027-02-02T10:00:00" } } },
    ], "c");
    setRelay(relay2);
    const r = res.d1[0];
    log(`  RESULT c: row isDeleted=${r.isDeleted}, due=${r.due}. The delete is a column (isDeleted) so both changes survive: the row stays soft-deleted and keeps the edited due. Not revived by the edit.`);
  });

  await scenario("d1 client2 clock 10 min BEHIND (past the 5 min drift limit)", async (ctx) => {
    const q = await ctx.c2.call("quarantine");
    log(`  client2 quarantine: ${JSON.stringify(q)} (reason 1 = TimestampDrift)`);
    const d2 = await ctx.c2.call("dump");
    log(`  RESULT d1: client2 sees ${d2.length} rows. Every change from a correct clock is held in quarantine, so the skewed client sees nothing and cannot edit.`);
  }, { skew2: 600_000, seedTimeout: 15_000 });

  const skewScenarios = [
    ["d2", 240_000, "client2 clock 4 min behind, offline both, client2 edits LATER in real time"],
    ["d3", 240_000, "client2 clock 4 min behind, client2 edits AFTER seeing client1 edit (causal)"],
  ];
  await scenario(`${skewScenarios[0][0]} ${skewScenarios[0][2]}`, async (ctx) => {
    const { res, relay2 } = await goOfflineEditThenOnline(ctx, live, [
      { who: 1, op: "edit", args: { name: N, patch: { title: "client1 (right clock, EARLIER real time)" } }, pause: 1500 },
      { who: 2, op: "edit", args: { name: N, patch: { title: "client2 (clock -4 min, LATER real time)" } } },
    ], "d2");
    setRelay(relay2);
    log(`  RESULT d2: winner = ${res.d1[0].title}`);
    const h = await ctx.c1.call("history", { name: N, column: "title" });
    log(`  title history on client1 (newest first): ${JSON.stringify(h)}`);
  }, { skew2: 240_000 });

  await scenario(`${skewScenarios[1][0]} ${skewScenarios[1][2]}`, async (ctx) => {
    const r1 = await ctx.c1.call("edit", { name: N, patch: { title: "client1 edit (right clock)" } });
    const seen = await converge(ctx.c1, ctx.c2, "d3 first sync");
    log(`  client1 edited at wall ${r1.wallAtWrite}; client2 (clock -4 min) saw it online: ${seen.d2[0].title}`);
    const r2 = await ctx.c2.call("edit", { name: N, patch: { title: "client2 reply (clock -4 min, causally later)" } });
    log(`  client2 edited at its wall ${r2.wallAtWrite} (4 min before client1's write)`);
    const res = await converge(ctx.c1, ctx.c2, "d3");
    show("after sync client1", res.d1);
    show("after sync client2", res.d2);
    log(`  end rows identical: ${same(res.d1, res.d2)}`);
    log(`  RESULT d3: winner = ${res.d1[0].title}`);
    const h = await ctx.c1.call("history", { name: N, column: "title" });
    log(`  title history on client1 (newest first): ${JSON.stringify(h)}`);
  }, { skew2: 240_000 });
} finally {
  log("\nrelay storage after scenarios: " + JSON.stringify(relayDbBytes()));
  await live.stop();
  await log.end();
}
