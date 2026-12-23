// Explains one android-launch.sh run from the files it kept in
// <run>/launch/, and writes report.txt and report.json beside them.
//
//   node launch-report.mjs <run>/launch
//
// The split says where the launch's time went. The main thread part
// needs trace.pftrace (LAUNCH_TRACE=1) and trace_processor_shell.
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

function snapshots(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const [name, ...cells] = line.trim().split(/\s+/);
    if (name) {
      out[name] = cells;
    }
  }
  return out;
}

export function parseHostSched(text) {
  const s = snapshots(text);
  if (s.start == null || s.end == null) {
    return null;
  }
  const runS = (Number(s.end[0]) - Number(s.start[0])) / 1e9;
  const waitS = (Number(s.end[1]) - Number(s.start[1])) / 1e9;
  return { runS, waitS, share: runS + waitS > 0 ? waitS / (runS + waitS) : 0 };
}

export function parseGuestStat(text, hz = 100) {
  const s = snapshots(text);
  if (s.start == null || s.end == null) {
    return null;
  }
  const ticks = s.end.slice(1, 9).map((v, i) => Number(v) - Number(s.start[i + 1] ?? 0));
  const total = ticks.reduce((a, b) => a + b, 0);
  const steal = ticks[7] ?? 0;
  return { stealS: steal / hz, totalS: total / hz, share: total > 0 ? steal / total : 0 };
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
  if (phases.started != null && phases.rows == null && phases.stopped != null) {
    rows.push(["start to the stop", phases.stopped - phases.started]);
  }
  add("folder picker", "rows", "granted");
  add("final checks", phases.granted != null ? "granted" : "rows", "ready");
  const end = phases.ready ?? phases.stopped;
  if (end != null) {
    rows.push(["total", end]);
  }
  return rows;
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

export function mainThread({ states, slices, end, launchTs, windowTs }) {
  const close = (row) => ({ ...row, dur: row.dur < 0 ? end - row.ts : row.dur });
  states = states.map(close);
  slices = slices.map(close);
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
      waitingMs: ms(k.sleeping + k.other),
      slices: top,
    };
  };
  const longestOf = (list) => list.reduce((best, s) => (best == null || s[1] - s[0] > best[1] - best[0] ? s : best), null);
  const anywhere = longestOf(merged);
  const withWindow = windowTs == null ? null : longestOf(merged.filter(([, b]) => b > windowTs));

  const longSlices = slices
    .filter((s) => ms(s.dur) >= LONG_SLICE_MS)
    .sort((a, b) => b.dur - a.dur)
    .slice(0, 15)
    .map((s) => {
      const k = byKind(states, s.ts, s.ts + s.dur);
      return {
        name: s.name,
        depth: s.depth,
        startMs: at(s.ts),
        durMs: ms(s.dur),
        runningMs: ms(k.running),
        runnableMs: ms(k.runnable),
        ioMs: ms(k.io),
      };
    });

  const first = states[0]?.ts ?? t0;
  const total = byKind(states, first, end);
  const window = withWindow == null ? null : describe(withWindow);
  return {
    windowMs: windowTs == null ? null : at(windowTs),
    longestWithWindow: window,
    longestAnywhere: anywhere == null ? null : describe(anywhere),
    longSlices,
    totals: Object.fromEntries(Object.entries(total).map(([k, v]) => [k, ms(v)])),
    verdict:
      window == null
        ? "no window: the activity never resumed in the trace"
        : window.durMs >= INPUT_DEADLINE_MS
          ? `misses the ${INPUT_DEADLINE_MS} ms input deadline`
          : window.durMs > BAR_MS
            ? `under the deadline by ${Math.round(INPUT_DEADLINE_MS - window.durMs)} ms, over the ${BAR_MS} ms bar`
            : `within the ${BAR_MS} ms bar, ${Math.round(INPUT_DEADLINE_MS - window.durMs)} ms under the deadline`,
  };
}

export function readTrace(tp, trace) {
  const q = (sql) => query(tp, trace, sql);
  const [main] = q(
    `select t.utid, p.pid from thread t join process p using(upid) where t.tid = p.pid and (p.name = '${PKG}' or t.name = '${PKG.slice(0, 15)}') order by p.upid limit 1;`,
  );
  if (main == null) {
    return null;
  }
  const [bounds] = q(`select end_ts from trace_bounds;`);
  const [launch] = q(`select ts from slice where name = 'launching: ${PKG}' order by ts limit 1;`);
  const states = q(`select ts, dur, state from thread_state where utid = ${main.utid} order by ts;`).map((r) => ({
    ts: Number(r.ts),
    dur: Number(r.dur),
    state: r.state,
  }));
  const slices = q(
    `select s.ts, s.dur, s.depth, s.name from slice s join thread_track tt on s.track_id = tt.id where tt.utid = ${main.utid} order by s.ts;`,
  ).map((r) => ({ ts: Number(r.ts), dur: Number(r.dur), depth: Number(r.depth), name: r.name }));
  const windowAt = (name) => slices.find((s) => s.name === name)?.ts;
  return {
    pid: Number(main.pid),
    states,
    slices,
    end: Number(bounds.end_ts),
    launchTs: launch == null ? null : Number(launch.ts),
    windowTs: windowAt("activityResume") ?? windowAt("Choreographer#doFrame") ?? null,
    cpuIn: ([a, b]) =>
      q(
        `select coalesce(p.name, t.name) as n, sum(max(0, min(s.ts + s.dur, ${b}) - max(s.ts, ${a}))) / 1e6 as ms from sched s join thread t using(utid) left join process p using(upid) where t.tid > 0 and s.ts < ${b} and s.ts + s.dur > ${a} group by n order by ms desc limit 6;`,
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
      `host: from app start to the end, the emulator's threads ran ${r1(h.runS)} s and waited ${r1(h.waitS)} s for a host cpu (${r0(h.share * 100)}% waiting)`,
    );
  }
  if (report.guest != null) {
    const g = report.guest;
    out.push(`guest: steal ${r1(g.stealS)} s of ${r1(g.totalS)} s of vcpu time (${r0(g.share * 100)}%)`);
  }
  const m = report.main;
  if (m == null) {
    out.push(`main thread: ${report.mainSkipped}`);
    return out.join("\n");
  }
  out.push(`main thread of pid ${report.pid}, ms since launch; window at ${r0(m.windowMs)}`);
  const stretch = (label, s) => {
    if (s == null) {
      out.push(`  ${label}: none`);
      return;
    }
    out.push(
      `  ${label}: ${r0(s.durMs)} ms at ${r0(s.startMs)}: running ${r0(s.runningMs)}, runnable ${r0(s.runnableMs)}, io ${r0(s.ioMs)}, waiting in a slice ${r0(s.waitingMs)}`,
    );
    out.push(`    slices: ${s.slices.map((x) => `${x.name} ${r0(x.ms)}`).join(", ") || "none"}`);
    if (s.cpu != null) {
      out.push(`    cpu in it by process: ${s.cpu.map(([n, ms]) => `${n} ${r0(ms)}`).join(", ")}`);
    }
  };
  out.push(`  verdict: ${m.verdict}`);
  stretch("longest busy stretch with a window", m.longestWithWindow);
  stretch("longest busy stretch anywhere", m.longestAnywhere);
  out.push(`  slices of ${LONG_SLICE_MS} ms or more:`);
  for (const s of m.longSlices) {
    out.push(
      `    ${r0(s.durMs).padStart(6)} at ${r0(s.startMs).padStart(6)} d${s.depth} ${s.name} (running ${r0(s.runningMs)}, runnable ${r0(s.runnableMs)}, io ${r0(s.ioMs)})`,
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
    out.mainSkipped = "no trace, run with LAUNCH_TRACE=1";
  } else if (tp == null || !existsSync(tp)) {
    out.mainSkipped = "trace kept, no trace_processor_shell: set TRACE_PROCESSOR";
  } else {
    const rows = readTrace(tp, trace);
    if (rows == null) {
      out.mainSkipped = `no ${PKG} main thread in the trace`;
    } else {
      out.pid = rows.pid;
      out.main = mainThread(rows);
      for (const s of [out.main.longestWithWindow, out.main.longestAnywhere]) {
        if (s != null) {
          s.cpu = rows.cpuIn([s.fromNs, s.toNs]);
        }
      }
    }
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
