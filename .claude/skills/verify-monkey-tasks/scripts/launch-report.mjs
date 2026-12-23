// Explains one android-launch.sh run from the files it kept in
// <run>/launch/, and writes report.txt and report.json beside them.
//
//   node launch-report.mjs <run>/launch
//
// The split says where the launch's time went. The input and main
// thread parts need trace.pftrace (LAUNCH_TRACE=1) and
// trace_processor_shell.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { query, traceProcessor } from "./trace-sql.mjs";

export const PKG = "dev.monkey.monkeytasks";
export const INPUT_DEADLINE_MS = 5000;
export const BAR_MS = 2500;
export const LONG_SLICE_MS = 100;

export function parsePhases(text) {
  const phases = {};
  for (const line of text.split("\n")) {
    const [name, at] = line.trim().split(/\s+/);
    if (name && at != null && !(name in phases)) {
      phases[name] = Number(at);
    }
  }
  return phases;
}

export function parseAmStart(text) {
  const num = (key) => {
    const m = new RegExp(`^${key}: (\\d+)`, "m").exec(text);
    return m == null ? null : Number(m[1]);
  };
  return {
    status: /^Status: (\w+)/m.exec(text)?.[1] ?? null,
    totalMs: num("TotalTime"),
    waitMs: num("WaitTime"),
  };
}

export function parseDisplayed(logcat) {
  const m = new RegExp(
    `Displayed ${PKG.replaceAll(".", "\\.")}/\\S+(?: for user \\d+)?: \\+(?:(\\d+)m(?!s))?(?:(\\d+)s)?(?:(\\d+)ms)?`,
  ).exec(logcat);
  if (m == null) {
    return null;
  }
  const [, min = 0, sec = 0, ms = 0] = m;
  return Number(min) * 60000 + Number(sec) * 1000 + Number(ms);
}

export function parseLoad(text) {
  const [head = "", ...rest] = text.split("\n");
  const h = /^burners (\d+) cpus (\S+) of (\d+)/.exec(head);
  const samples = rest
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter((cells) => cells.length >= 2 && cells.every(Number.isFinite))
    .map(([at, one]) => ({ at, one }));
  return {
    burners: h == null ? 0 : Number(h[1]),
    cpus: h?.[2] ?? null,
    nproc: h == null ? null : Number(h[3]),
    samples,
  };
}

export function parseHostSched(text) {
  const at = { start: new Map(), end: new Map() };
  for (const line of text.split("\n")) {
    const [label, tid, run, wait] = line.trim().split(/\s+/);
    if (at[label] != null && wait != null) {
      at[label].set(tid, [Number(run), Number(wait)]);
    }
  }
  if (at.start.size === 0 || at.end.size === 0) {
    return null;
  }
  let run = 0;
  let wait = 0;
  for (const [tid, [r, w]] of at.end) {
    const [r0, w0] = at.start.get(tid) ?? [0, 0];
    run += r - r0;
    wait += w - w0;
  }
  const runS = run / 1e9;
  const waitS = wait / 1e9;
  return { runS, waitS, share: run + wait > 0 ? wait / (run + wait) : 0 };
}

export function parseGuestStat(text, hz = 100) {
  const s = {};
  for (const line of text.split("\n")) {
    const [label, , ...cells] = line.trim().split(/\s+/);
    if (label) {
      s[label] = cells.slice(0, 8).map(Number);
    }
  }
  if (s.start == null || s.end == null) {
    return null;
  }
  const ticks = s.end.map((v, i) => v - (s.start[i] ?? 0));
  const total = ticks.reduce((a, b) => a + b, 0);
  const steal = ticks[7] ?? 0;
  return {
    reported: s.end[7] > 0,
    stealS: steal / hz,
    totalS: total / hz,
    share: total > 0 ? steal / total : 0,
  };
}

export function split(phases, am) {
  const rows = [];
  const add = (name, from, to) => {
    if (phases[from] != null && phases[to] != null) {
      rows.push([name, phases[to] - phases[from]]);
    }
  };
  if (phases.booted != null) {
    rows.push(["boot", phases.booted]);
  }
  add("root and settings", "booted", "root");
  add("install", "root", "installed");
  add("seed", "installed", "seeded");
  add("trace and shade", "seeded", "started");
  const firstFrameS = am?.totalMs == null ? null : am.totalMs / 1000;
  if (phases.started != null && phases.rows != null) {
    const toRows = phases.rows - phases.started;
    if (firstFrameS == null) {
      rows.push(["start to a task row", toRows]);
    } else {
      rows.push(["start to first frame", firstFrameS]);
      rows.push(["first frame to a task row", Math.max(0, toRows - firstFrameS)]);
    }
  }
  if (phases.rows == null) {
    add("start to the stop", "started", "stopped");
  }
  const afterRows = phases["trace-stopped"] != null ? "trace-stopped" : "rows";
  add("trace stop", "rows", "trace-stopped");
  add("folder picker", afterRows, "granted");
  add("final checks", phases.granted != null ? "granted" : afterRows, phases.ready != null ? "ready" : "stopped");
  const end = phases.ready ?? phases.stopped;
  if (end != null) {
    rows.push(["total", end]);
  }
  return rows;
}

export function inputWaits(counters, end) {
  const waits = [];
  const open = new Map();
  for (const c of counters) {
    const since = open.get(c.track);
    if (c.value > 0 && since == null) {
      open.set(c.track, c.ts);
    } else if (c.value <= 0 && since != null) {
      waits.push({ track: c.track, from: since, to: c.ts, open: false });
      open.delete(c.track);
    }
  }
  for (const [track, since] of open) {
    waits.push({ track, from: since, to: end, open: true });
  }
  return waits.sort((a, b) => b.to - b.from - (a.to - a.from));
}

const kind = (state) => {
  if (state === "Running") {
    return "running";
  }
  if (state === "R" || state === "R+") {
    return "runnable";
  }
  if (state.startsWith("D")) {
    return "io";
  }
  if (state === "S") {
    return "sleeping";
  }
  return "other";
};

const busyKinds = new Set(["running", "runnable", "io"]);

function overlap(a0, a1, b0, b1) {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

function byKind(states, from, to) {
  const out = { running: 0, runnable: 0, io: 0, sleeping: 0, other: 0 };
  for (const s of states) {
    out[kind(s.state)] += overlap(s.ts, s.ts + s.dur, from, to);
  }
  return out;
}

const verdictOf = (ms) =>
  ms >= INPUT_DEADLINE_MS
    ? `misses the ${INPUT_DEADLINE_MS} ms input deadline`
    : ms > BAR_MS
      ? `under the deadline by ${Math.round(INPUT_DEADLINE_MS - ms)} ms, over the ${BAR_MS} ms bar`
      : `within the ${BAR_MS} ms bar, ${Math.round(INPUT_DEADLINE_MS - ms)} ms under the deadline`;

export function mainThread({ states, slices, end, launchTs, windowTs, waits = [] }) {
  const lastChange = states.reduce((m, s) => (s.dur >= 0 ? Math.max(m, s.ts + s.dur) : m), 0) || end;
  states = states.map((s) => (s.dur < 0 ? { ...s, dur: end - s.ts } : s));
  slices = slices.map((s) =>
    s.dur < 0 ? { ...s, dur: Math.max(0, Math.min(lastChange, end) - s.ts), open: true } : s,
  );
  const t0 = launchTs ?? states[0]?.ts ?? 0;
  const ms = (ns) => ns / 1e6;
  const at = (ns) => ms(ns - t0);

  const spans = [
    ...states.filter((s) => busyKinds.has(kind(s.state))).map((s) => [s.ts, s.ts + s.dur]),
    ...slices.filter((s) => s.depth === 0).map((s) => [s.ts, s.ts + s.dur]),
  ].sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [a, b] of spans) {
    const last = merged[merged.length - 1];
    if (last != null && a <= last[1]) {
      last[1] = Math.max(last[1], b);
    } else {
      merged.push([a, b]);
    }
  }

  const describe = ([a, b]) => {
    const k = byKind(states, a, b);
    const top = slices
      .map((s) => ({ name: s.name, depth: s.depth, ms: ms(overlap(s.ts, s.ts + s.dur, a, b)) }))
      .filter((s) => s.ms > 0)
      .sort((x, y) => y.ms - x.ms || x.depth - y.depth)
      .slice(0, 5);
    return {
      startMs: at(a),
      durMs: ms(b - a),
      fromNs: a,
      toNs: b,
      runningMs: ms(k.running),
      runnableMs: ms(k.runnable),
      ioMs: ms(k.io),
      sleepingMs: ms(k.sleeping + k.other),
      slices: top,
    };
  };
  const longestOf = (list) => list.reduce((best, s) => (best == null || s[1] - s[0] > best[1] - best[0] ? s : best), null);
  const clipped =
    windowTs == null ? [] : merged.filter(([, b]) => b > windowTs).map(([a, b]) => [Math.max(a, windowTs), b]);
  const upper = longestOf(clipped);
  const anywhere = longestOf(merged);

  const longSlices = slices
    .filter((s) => ms(s.dur) >= LONG_SLICE_MS)
    .sort((a, b) => b.dur - a.dur)
    .slice(0, 15)
    .map((s) => {
      const k = byKind(states, s.ts, s.ts + s.dur);
      return {
        name: s.name,
        depth: s.depth,
        open: s.open === true,
        startMs: at(s.ts),
        durMs: ms(s.dur),
        runningMs: ms(k.running),
        runnableMs: ms(k.runnable),
        ioMs: ms(k.io),
      };
    });

  const input = waits.length === 0 ? null : { ...describe([waits[0].from, waits[0].to]), track: waits[0].track, open: waits[0].open };
  const bound = upper == null ? null : describe(upper);
  const total = byKind(states, states[0]?.ts ?? t0, end);
  let verdict;
  if (input != null) {
    verdict = `input waited ${Math.round(input.durMs)} ms at most: ${verdictOf(input.durMs)}`;
  } else if (bound != null) {
    verdict = `no input wait counter, so the upper bound decides: ${Math.round(bound.durMs)} ms, ${verdictOf(bound.durMs)}`;
  } else {
    verdict = "no window: the activity never resumed in the trace";
  }
  return {
    windowMs: windowTs == null ? null : at(windowTs),
    longestInputWait: input,
    inputWaits: waits.length,
    upperBound: bound,
    longestAnywhere: anywhere == null ? null : describe(anywhere),
    longSlices,
    totals: Object.fromEntries(Object.entries(total).map(([k, v]) => [k, ms(v)])),
    verdict,
  };
}

const sqlEnd = (b) => `case when s.dur < 0 then ${b} else min(s.ts + s.dur, ${b}) end`;

export function readTrace(tp, trace) {
  const q = (sql) => query(tp, trace, sql);
  const [main] = q(
    `select t.utid, p.pid from thread t join process p using(upid) where t.tid = p.pid and (p.name = '${PKG}' or t.name = '${PKG.slice(-15)}') order by p.upid limit 1;`,
  );
  if (main == null) {
    return null;
  }
  const [bounds] = q(`select end_ts from trace_bounds;`);
  const end = Number(bounds.end_ts);
  const [launch] = q(`select ts from slice where name = 'launching: ${PKG}' order by ts limit 1;`);
  const states = q(`select ts, dur, state from thread_state where utid = ${main.utid} order by ts;`).map((r) => ({
    ts: Number(r.ts),
    dur: Number(r.dur),
    state: r.state,
  }));
  const slices = q(
    `select s.ts, s.dur, s.depth, s.name from slice s join thread_track tt on s.track_id = tt.id where tt.utid = ${main.utid} order by s.ts;`,
  ).map((r) => ({ ts: Number(r.ts), dur: Number(r.dur), depth: Number(r.depth), name: r.name }));
  const counters = q(
    `select t.name as track, c.ts, c.value from counter c join counter_track t on c.track_id = t.id where (t.name like 'waitQueueLength %' or t.name like 'wq:%') and t.name like '%${PKG.slice(0, 14)}%' order by c.ts;`,
  ).map((r) => ({ track: r.track, ts: Number(r.ts), value: Number(r.value) }));
  const loss = q(
    `select name, idx, value from stats where value > 0 and severity = 'data_loss' order by value desc limit 5;`,
  ).map((r) => `${r.name}${r.idx === "" || r.idx == null ? "" : `[${r.idx}]`} ${r.value}`);
  const windowTs =
    slices.find((s) => s.name === "activityResume")?.ts ??
    slices.find((s) => s.name.startsWith("Choreographer#doFrame"))?.ts ??
    null;
  return {
    pid: Number(main.pid),
    loss,
    rows: {
      states,
      slices,
      end,
      launchTs: launch == null ? null : Number(launch.ts),
      windowTs,
      waits: inputWaits(counters, end),
    },
    cpuIn: ([a, b]) =>
      q(
        `select coalesce(p.name, t.name) as n, sum(max(0, ${sqlEnd(b)} - max(s.ts, ${a}))) / 1e6 as ms from sched s join thread t using(utid) left join process p using(upid) where t.tid > 0 and s.ts < ${b} and (s.dur < 0 or s.ts + s.dur > ${a}) group by n order by ms desc limit 6;`,
      ).map((r) => [r.n, Number(r.ms)]),
  };
}

const r0 = (x) => (x == null ? "-" : String(Math.round(x)));
const r1 = (x) => (x == null ? "-" : String(Math.round(x * 10) / 10));

export function render(report) {
  const out = [];
  out.push(`launch split, s: ${report.split.map(([n, s]) => `${n} ${r1(s)}`).join(", ")}`);
  const am = report.am;
  out.push(
    `  am start -W: ${am.status ?? "no result"}, TotalTime ${r0(am.totalMs)} ms, WaitTime ${r0(am.waitMs)} ms; Displayed ${r0(report.displayedMs)} ms`,
  );
  const load = report.load;
  if (load != null) {
    const ones = load.samples.map((s) => s.one).sort((a, b) => a - b);
    const med = ones.length === 0 ? null : ones[ones.length >> 1];
    out.push(
      `load: ${load.burners} burners on cpus ${load.cpus ?? "-"} of ${load.nproc ?? "-"}; 1 min load median ${r1(med)}, max ${r1(ones[ones.length - 1])} over ${ones.length} samples`,
    );
  }
  if (report.host != null) {
    const h = report.host;
    out.push(
      `host: from app start to the first row or the stop, the emulator's threads ran ${r1(h.runS)} s and waited ${r1(h.waitS)} s for a host cpu (${r0(h.share * 100)}% waiting)`,
    );
  }
  if (report.guest != null) {
    const g = report.guest;
    out.push(
      g.reported
        ? `guest: steal ${r1(g.stealS)} s of ${r1(g.totalS)} s of vcpu time (${r0(g.share * 100)}%)`
        : "guest: steal not reported by this kernel",
    );
  }
  const m = report.main;
  if (m == null) {
    out.push(`main thread: ${report.mainSkipped}`);
    return out.join("\n");
  }
  out.push(`main thread of pid ${report.pid}, ms since launch; window at ${r0(m.windowMs)}`);
  if (report.loss?.length > 0) {
    out.push(`  warning, the trace lost data: ${report.loss.join(", ")}`);
  }
  const stretch = (label, s) => {
    if (s == null) {
      out.push(`  ${label}: none`);
      return;
    }
    out.push(
      `  ${label}: ${r0(s.durMs)} ms at ${r0(s.startMs)}${s.open ? " (still waiting at the trace end)" : ""}: running ${r0(s.runningMs)}, runnable ${r0(s.runnableMs)}, io ${r0(s.ioMs)}, sleeping ${r0(s.sleepingMs)}`,
    );
    out.push(`    slices: ${s.slices.map((x) => `${x.name} ${r0(x.ms)}`).join(", ") || "none"}`);
    if (s.cpu != null) {
      out.push(`    cpu in it by process: ${s.cpu.map(([n, ms]) => `${n} ${r0(ms)}`).join(", ")}`);
    }
  };
  out.push(`  verdict: ${m.verdict}`);
  stretch(`longest input wait of ${m.inputWaits}`, m.longestInputWait);
  stretch("upper bound, longest busy stretch after the window", m.upperBound);
  stretch("longest busy stretch anywhere", m.longestAnywhere);
  out.push(`  slices of ${LONG_SLICE_MS} ms or more:`);
  for (const s of m.longSlices) {
    out.push(
      `    ${r0(s.durMs).padStart(6)} at ${r0(s.startMs).padStart(6)} d${s.depth} ${s.name}${s.open ? " (open)" : ""} (running ${r0(s.runningMs)}, runnable ${r0(s.runnableMs)}, io ${r0(s.ioMs)})`,
    );
  }
  const t = m.totals;
  out.push(
    `  whole trace: running ${r0(t.running)}, runnable ${r0(t.runnable)}, io ${r0(t.io)}, sleeping ${r0(t.sleeping)}`,
  );
  return out.join("\n");
}

export function report(dir, tp = traceProcessor()) {
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : null);
  const phases = parsePhases(read("phases.txt") ?? "");
  const am = parseAmStart(read("am-start.txt") ?? "");
  const loadText = read("load.txt");
  const hostText = read("host-sched.txt");
  const guestText = read("guest-stat.txt");
  const out = {
    split: split(phases, am),
    am,
    displayedMs: parseDisplayed(read("logcat.txt") ?? ""),
    load: loadText == null ? null : parseLoad(loadText),
    host: hostText == null ? null : parseHostSched(hostText),
    guest: guestText == null ? null : parseGuestStat(guestText),
    main: null,
    mainSkipped: null,
  };
  const trace = join(dir, "trace.pftrace");
  if (!existsSync(trace)) {
    out.mainSkipped =
      phases.traced == null ? "no trace, run with LAUNCH_TRACE=1" : "the trace was asked for but not pulled, see perfetto.out";
    return out;
  }
  if (tp == null || !existsSync(tp)) {
    out.mainSkipped = "trace kept, no trace_processor_shell: set TRACE_PROCESSOR";
    return out;
  }
  try {
    const found = readTrace(tp, trace);
    if (found == null) {
      out.mainSkipped = `no ${PKG} main thread in the trace`;
      return out;
    }
    out.pid = found.pid;
    out.loss = found.loss;
    out.main = mainThread(found.rows);
    for (const s of [out.main.longestInputWait, out.main.upperBound, out.main.longestAnywhere]) {
      if (s != null) {
        s.cpu = found.cpuIn([s.fromNs, s.toNs]);
      }
    }
  } catch (error) {
    out.main = null;
    out.mainSkipped = `trace_processor failed: ${String(error.message).split("\n")[0]}`;
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  if (dir == null) {
    console.error("usage: launch-report.mjs <run>/launch");
    process.exit(2);
  }
  const result = report(dir);
  const text = render(result);
  writeFileSync(join(dir, "report.json"), JSON.stringify(result, null, 2));
  writeFileSync(join(dir, "report.txt"), `${text}\n`);
  console.log(text);
}
