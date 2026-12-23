import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  inputWaits,
  mainThread,
  parseAmStart,
  parseDisplayed,
  parseGuestStat,
  parseHostSched,
  parseLoad,
  parsePhases,
  render,
  report,
  split,
} from "./launch-report.mjs";

const T0 = 1_000_000_000;
const at = (ms) => T0 + ms * 1e6;
const st = (from, to, state) => ({ ts: at(from), dur: to == null ? -1 : (to - from) * 1e6, state });
const sl = (from, to, depth, name) => ({ ts: at(from), dur: to == null ? -1 : (to - from) * 1e6, depth, name });
const wq = (ms, value) => ({ track: "waitQueueLength 1a2b3c4 dev.monkey.monk", ts: at(ms), value });

const startStates = [
  st(200, 800, "Running"),
  st(800, 1500, "R"),
  st(1500, 1600, "S"),
  st(1600, 1900, "Running"),
  st(1900, 2000, "S"),
  st(2000, 2300, "Running"),
  st(2300, 2400, "S"),
];
const startSlices = [
  sl(300, 1500, 0, "bindApplication"),
  sl(1600, 1900, 0, "activityStart"),
  sl(2000, 2300, 0, "activityResume"),
];

function frameRun(frameEnd, end) {
  return {
    states: [
      ...startStates,
      st(2400, 3400, "Running"),
      st(3400, 4400, "R+"),
      st(4400, 4600, "S"),
      st(4600, 4700, "D"),
      st(4700, frameEnd ?? end, "Running"),
      ...(frameEnd == null ? [] : [st(5600, 6000, "S"), st(6000, 6050, "Running"), st(6050, null, "S")]),
    ],
    slices: [
      ...startSlices,
      sl(2400, frameEnd, 0, "Choreographer#doFrame 1"),
      sl(2450, 5000, 1, "traversal"),
      sl(4400, 4480, 1, "GC: Wait For Completion"),
    ],
    end: at(end),
    launchTs: T0,
    windowTs: at(2000),
  };
}

test("input waits run from a queued event to an empty queue, longest first", () => {
  const waits = inputWaits([wq(2300, 1), wq(2310, 0), wq(2500, 1), wq(2600, 2), wq(5500, 1), wq(5600, 0), wq(7000, 1)], at(8000));
  assert.deepEqual(
    waits.map((w) => [(w.to - w.from) / 1e6, w.open]),
    [
      [3100, false],
      [1000, true],
      [10, false],
    ],
  );
});

test("the longest input wait decides, and the main thread explains it", () => {
  const run = frameRun(5600, 8000);
  const m = mainThread({ ...run, waits: inputWaits([wq(2500, 1), wq(5600, 0)], run.end) });
  const w = m.longestInputWait;
  assert.equal(w.startMs, 2500);
  assert.equal(w.durMs, 3100);
  assert.equal(w.runningMs, 1800);
  assert.equal(w.runnableMs, 1000);
  assert.equal(w.ioMs, 100);
  assert.equal(w.sleepingMs, 200);
  assert.deepEqual(
    w.slices.map((x) => x.name),
    ["Choreographer#doFrame 1", "traversal", "GC: Wait For Completion"],
  );
  assert.equal(m.verdict, "input waited 3100 ms at most: under the deadline by 1900 ms, over the 2500 ms bar");
});

test("back-to-back messages make a long upper bound, but a short input wait passes", () => {
  const frames = Array.from({ length: 60 }, (_, i) => sl(2400 + i * 100, 2490 + i * 100, 0, `Choreographer#doFrame ${i}`));
  const run = {
    ...frameRun(5600, 9000),
    states: [...startStates, st(2400, 8400, "Running"), st(8400, null, "S")],
    slices: [...startSlices, ...frames],
  };
  const m = mainThread({ ...run, waits: inputWaits([wq(3000, 1), wq(3080, 0)], run.end) });
  assert.equal(m.upperBound.durMs, 6000);
  assert.equal(m.verdict, "input waited 80 ms at most: within the 2500 ms bar, 4920 ms under the deadline");
});

test("without an input counter the upper bound decides, clipped to the window", () => {
  const run = frameRun(5600, 8000);
  const m = mainThread({ ...run, states: [st(0, 6000, "Running"), st(6000, null, "S")], slices: [], windowTs: at(5000) });
  assert.equal(m.longestAnywhere.durMs, 6000);
  assert.equal(m.upperBound.startMs, 5000);
  assert.equal(m.upperBound.durMs, 1000);
  assert.equal(
    m.verdict,
    "no input wait counter, so the upper bound decides: 1000 ms, within the 2500 ms bar, 4000 ms under the deadline",
  );
});

test("idle time outside a slice ends a stretch, a wait inside a slice does not", () => {
  const m = mainThread(frameRun(5600, 8000));
  assert.equal(m.upperBound.durMs, 3200);
  assert.equal(m.upperBound.sleepingMs, 200);
  const short = mainThread({ ...frameRun(5600, 8000), slices: startSlices });
  assert.equal(short.upperBound.durMs, 2000);
});

test("an open slice ends at the thread's last state change, not the trace end", () => {
  const run = frameRun(null, 8400);
  const m = mainThread({
    ...run,
    states: [...run.states.slice(0, -1), st(4700, 6400, "Running"), st(6400, null, "S")],
    end: at(300000),
  });
  assert.equal(m.upperBound.durMs, 4000);
  const open = m.longSlices.find((s) => s.name === "Choreographer#doFrame 1");
  assert.equal(open.open, true);
  assert.equal(open.durMs, 4000);
});

test("a stall that outlives the trace misses the deadline", () => {
  const run = frameRun(null, 8400);
  const m = mainThread({ ...run, waits: inputWaits([wq(2400, 1)], run.end) });
  assert.equal(m.longestInputWait.durMs, 6000);
  assert.equal(m.longestInputWait.open, true);
  assert.equal(m.verdict, "input waited 6000 ms at most: misses the 5000 ms input deadline");
});

test("slices of 100 ms or more are ranked by length, shorter ones left out", () => {
  const m = mainThread(frameRun(5600, 8000));
  assert.deepEqual(
    m.longSlices.map((s) => [s.name, s.durMs]),
    [
      ["Choreographer#doFrame 1", 3200],
      ["traversal", 2550],
      ["bindApplication", 1200],
      ["activityStart", 300],
      ["activityResume", 300],
    ],
  );
  assert.equal(m.longSlices[2].runnableMs, 700);
});

test("the launch splits into its phases with am start's first frame", () => {
  const phases = parsePhases("booted 164.2\nroot 171\ninstalled 195\nseeded 212\nstarted 214\nrows 260\nready 286\n");
  const am = parseAmStart(
    "Starting: Intent { act=android.intent.action.MAIN }\nStatus: ok\nLaunchState: COLD\nActivity: dev.monkey.monkeytasks/.MainActivity\nTotalTime: 9100\nWaitTime: 9180\nComplete\n",
  );
  assert.deepEqual(am, { status: "ok", totalMs: 9100, waitMs: 9180 });
  const rows = split(phases, am);
  assert.deepEqual(rows.map(([n]) => n), [
    "boot",
    "root and settings",
    "install",
    "seed",
    "trace and shade",
    "start to first frame",
    "first frame to a task row",
    "final checks",
    "total",
  ]);
  assert.equal(rows[0][1], 164.2);
  assert.equal(rows[6][1], 260 - 214 - 9.1);
  assert.deepEqual(split(parsePhases("started 10\nrows 40\nstopped 41\n"), parseAmStart("")), [
    ["start to a task row", 30],
    ["final checks", 1],
    ["total", 41],
  ]);
  assert.deepEqual(split(parsePhases("started 10\nrows 40\ntrace-stopped 46\ngranted 90\nready 99\n"), parseAmStart("")), [
    ["start to a task row", 30],
    ["trace stop", 6],
    ["folder picker", 44],
    ["final checks", 9],
    ["total", 99],
  ]);
  assert.deepEqual(split(parsePhases("started 10\nstopped 25\n"), parseAmStart("")), [
    ["start to the stop", 15],
    ["total", 25],
  ]);
});

test("Displayed, the load, the host's run queue and the guest's steal parse", () => {
  const log =
    "12-23 10:00:09.100 I/ActivityTaskManager(  600): Displayed dev.monkey.monkeytasks/.MainActivity for user 0: +1m2s34ms\n";
  assert.equal(parseDisplayed(log), 62034);
  assert.equal(parseDisplayed("Displayed dev.monkey.monkeytasks/.MainActivity: +850ms"), 850);
  assert.equal(parseDisplayed("Displayed com.other/.Main: +850ms"), null);
  const load = parseLoad("burners 8 cpus 0-3 of 4\n5 3.10 3.00 2.00\n10 9.50 4.00 2.10\n");
  assert.deepEqual(load, {
    burners: 8,
    cpus: "0-3",
    nproc: 4,
    samples: [
      { at: 5, one: 3.1 },
      { at: 10, one: 9.5 },
    ],
  });
  const host = parseHostSched(
    [
      "start 100 1000000000 500000000",
      "start 101 9000000000 9000000000",
      "end 100 4000000000 6500000000",
      "end 102 1000000000 1000000000",
    ].join("\n"),
  );
  assert.deepEqual(host, { runS: 4, waitS: 7, share: 7 / 11 });
  const guest = parseGuestStat("start cpu 100 0 100 700 0 0 0 10 0 0\nend cpu 300 0 200 800 0 0 0 110 50 0\n");
  assert.equal(guest.reported, true);
  assert.equal(guest.stealS, 1);
  assert.equal(guest.totalS, 5);
  assert.equal(parseGuestStat("start cpu 1 0 1 7 0 0 0 0\nend cpu 3 0 2 8 0 0 0 0\n").reported, false);
});

function fakeTraceProcessor(dir, answers) {
  writeFileSync(join(dir, "answers.json"), JSON.stringify(answers));
  const tp = join(dir, "tp");
  writeFileSync(
    tp,
    `#!/usr/bin/env node
const fs = require("node:fs");
const sql = fs.readFileSync(process.argv[3], "utf8");
const hit = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, "answers.json"))}, "utf8")).find(([k]) => sql.includes(k));
if (hit == null) { console.error("no answer for " + sql); process.exit(1); }
console.log(hit[1]);
`,
  );
  chmodSync(tp, 0o755);
  return tp;
}

const csvOf = (keys, rows) => [keys.join(","), ...rows.map((r) => keys.map((k) => JSON.stringify(r[k])).join(","))].join("\n");

function launchDir() {
  const dir = mkdtempSync(join(tmpdir(), "launch-report-"));
  writeFileSync(join(dir, "trace.pftrace"), "");
  writeFileSync(join(dir, "phases.txt"), "booted 164\nroot 171\ninstalled 195\nseeded 212\ntraced 213\nstarted 214\nrows 260\nready 286\n");
  writeFileSync(join(dir, "am-start.txt"), "Status: ok\nTotalTime: 9100\nWaitTime: 9180\n");
  writeFileSync(join(dir, "load.txt"), "burners 8 cpus 0-3 of 4\n5 12.0 9.0 5.0\n10 14.5 10.0 6.0\n15 13.0 11.0 7.0\n");
  writeFileSync(join(dir, "host-sched.txt"), "start 7 0 0\nend 7 30000000000 50000000000\n");
  return dir;
}

test("the report reads a trace through trace_processor and renders every part", () => {
  const dir = launchDir();
  const run = frameRun(5600, 8000);
  const tp = fakeTraceProcessor(dir, [
    ["t.name = 'key.monkeytasks'", csvOf(["utid", "pid"], [{ utid: 7, pid: 3100 }])],
    ["trace_bounds", csvOf(["end_ts"], [{ end_ts: run.end }])],
    ["'launching: ", csvOf(["ts"], [{ ts: T0 }])],
    ["from thread_state", csvOf(["ts", "dur", "state"], run.states)],
    ["join thread_track", csvOf(["ts", "dur", "depth", "name"], run.slices)],
    ["'%dev.monkey.mon%'", csvOf(["track", "ts", "value"], [wq(2500, 1), wq(5600, 0)])],
    ["from stats", csvOf(["name", "idx", "value"], [{ name: "ftrace_cpu_overrun_end", idx: 1, value: 42 }])],
    ["from sched s", csvOf(["n", "ms"], [{ n: "system_server", ms: 900 }, { n: "dev.monkey.monkeytasks", ms: 1800 }])],
  ]);

  const out = report(dir, tp);
  assert.equal(out.pid, 3100);
  assert.equal(out.main.longestInputWait.durMs, 3100);
  assert.deepEqual(out.main.longestInputWait.cpu, [
    ["system_server", 900],
    ["dev.monkey.monkeytasks", 1800],
  ]);
  const text = render(out);
  for (const line of [
    "launch split, s: boot 164, root and settings 7, install 24, seed 17, trace and shade 2, start to first frame 9.1, first frame to a task row 36.9, final checks 26, total 286",
    "load: 8 burners on cpus 0-3 of 4; 1 min load median 13, max 14.5 over 3 samples",
    "host: from app start to the first row or the stop, the emulator's threads ran 30 s and waited 50 s for a host cpu (63% waiting)",
    "  warning, the trace lost data: ftrace_cpu_overrun_end[1] 42",
    "  verdict: input waited 3100 ms at most: under the deadline by 1900 ms, over the 2500 ms bar",
    "  longest input wait of 1: 3100 ms at 2500: running 1800, runnable 1000, io 100, sleeping 200",
    "    cpu in it by process: system_server 900, dev.monkey.monkeytasks 1800",
    "  upper bound, longest busy stretch after the window: 3200 ms at 2400",
    "      3200 at   2400 d0 Choreographer#doFrame 1 (running 1900, runnable 1000, io 100)",
  ]) {
    assert.ok(text.includes(line), `missing line:\n${line}\nin:\n${text}`);
  }
});

test("a failing trace_processor keeps the rest of the report", () => {
  const dir = launchDir();
  const out = report(dir, fakeTraceProcessor(dir, []));
  assert.match(out.mainSkipped, /^trace_processor failed: /);
  assert.ok(render(out).startsWith("launch split, s: boot 164,"));
});

test("without a trace or trace_processor the report says why and still splits", () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-report-"));
  writeFileSync(join(dir, "phases.txt"), "booted 10\nstarted 20\nrows 30\nstopped 31\n");
  assert.equal(report(dir, null).mainSkipped, "no trace, run with LAUNCH_TRACE=1");
  writeFileSync(join(dir, "phases.txt"), "booted 10\ntraced 19\nstarted 20\nrows 30\nstopped 31\n");
  assert.equal(report(dir, null).mainSkipped, "the trace was asked for but not pulled, see perfetto.out");
  writeFileSync(join(dir, "trace.pftrace"), "");
  const out = report(dir, null);
  assert.equal(out.mainSkipped, "trace kept, no trace_processor_shell: set TRACE_PROCESSOR");
  assert.ok(render(out).includes("main thread: trace kept, no trace_processor_shell"));
});
