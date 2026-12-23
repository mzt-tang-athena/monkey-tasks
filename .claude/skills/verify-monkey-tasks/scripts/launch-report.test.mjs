import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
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

test("the longest busy stretch after the window splits into running, runnable, io and waits", () => {
  const m = mainThread(frameRun(5600, 8000));
  const s = m.longestWithWindow;
  assert.equal(s.startMs, 2400);
  assert.equal(s.durMs, 3200);
  assert.equal(s.runningMs, 1900);
  assert.equal(s.runnableMs, 1000);
  assert.equal(s.ioMs, 100);
  assert.equal(s.waitingMs, 200);
  assert.deepEqual(
    s.slices.map((x) => x.name),
    ["Choreographer#doFrame 1", "traversal", "GC: Wait For Completion"],
  );
  assert.equal(m.verdict, "under the deadline by 1800 ms, over the 2500 ms bar");
});

test("idle time outside a slice ends a stretch, a wait inside a slice does not", () => {
  const m = mainThread(frameRun(5600, 8000));
  assert.equal(m.longestAnywhere.durMs, 3200);
  const short = mainThread({ ...frameRun(5600, 8000), slices: startSlices });
  assert.equal(short.longestWithWindow.durMs, 2000);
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

test("a slice still open when the trace ends counts to the end, and misses the deadline", () => {
  const m = mainThread(frameRun(null, 8400));
  assert.equal(m.longestWithWindow.durMs, 6000);
  assert.equal(m.verdict, "misses the 5000 ms input deadline");
});

test("a long start before the window is not the stretch that blocks input", () => {
  const run = frameRun(5600, 8000);
  const m = mainThread({
    ...run,
    states: [st(0, 4000, "Running"), ...run.states.filter((s) => s.ts >= at(4000))],
    slices: [sl(0, 4000, 0, "bindApplication"), sl(4100, 4400, 0, "activityResume"), sl(4600, 5000, 0, "Choreographer#doFrame 1")],
    windowTs: at(4100),
  });
  assert.equal(m.longestAnywhere.durMs, 4000);
  assert.equal(m.longestWithWindow.startMs, 4600);
  assert.equal(m.verdict, "within the 2500 ms bar, 4000 ms under the deadline");
});

test("the launch splits into its phases with am start's first frame", () => {
  const phases = parsePhases("booted 164\nroot 171\ninstalled 195\nseeded 212\nstarted 214\nrows 260\nready 286\n");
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
  assert.equal(rows[6][1], 260 - 214 - 9.1);
  assert.deepEqual(split(parsePhases("started 10\nrows 40\nstopped 41\n"), parseAmStart("")), [
    ["start to a task row", 30],
    ["total", 41],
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
  assert.deepEqual(parseHostSched("start 1000000000 500000000\nend 4000000000 6500000000\n"), {
    runS: 3,
    waitS: 6,
    share: 6 / 9,
  });
  const guest = parseGuestStat("start cpu 100 0 100 700 0 0 0 0 0 0\nend cpu 300 0 200 800 0 0 0 100 50 0\n");
  assert.equal(guest.stealS, 1);
  assert.equal(guest.totalS, 5);
});

test("the report reads a trace through trace_processor and renders every part", () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-report-"));
  const run = frameRun(5600, 8000);
  const csvOf = (keys, rows) => [keys.join(","), ...rows.map((r) => keys.map((k) => JSON.stringify(r[k])).join(","))].join("\n");
  const answers = [
    ["from thread t join process p", csvOf(["utid", "pid"], [{ utid: 7, pid: 3100 }])],
    ["trace_bounds", csvOf(["end_ts"], [{ end_ts: run.end }])],
    ["'launching: ", csvOf(["ts"], [{ ts: T0 }])],
    ["from thread_state", csvOf(["ts", "dur", "state"], run.states)],
    ["join thread_track", csvOf(["ts", "dur", "depth", "name"], run.slices)],
    ["from sched s", csvOf(["n", "ms"], [{ n: "system_server", ms: 900 }, { n: "dev.monkey.monkeytasks", ms: 1900 }])],
  ];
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
  writeFileSync(join(dir, "trace.pftrace"), "");
  writeFileSync(join(dir, "phases.txt"), "booted 164\nroot 171\ninstalled 195\nseeded 212\nstarted 214\nrows 260\nready 286\n");
  writeFileSync(join(dir, "am-start.txt"), "Status: ok\nTotalTime: 9100\nWaitTime: 9180\n");
  writeFileSync(join(dir, "load.txt"), "burners 8 cpus 0-3 of 4\n5 12.0 9.0 5.0\n10 14.5 10.0 6.0\n15 13.0 11.0 7.0\n");
  writeFileSync(join(dir, "host-sched.txt"), "start 0 0\nend 30000000000 50000000000\n");

  const out = report(dir, tp);
  assert.equal(out.pid, 3100);
  assert.equal(out.main.longestWithWindow.durMs, 3200);
  assert.deepEqual(out.main.longestWithWindow.cpu, [
    ["system_server", 900],
    ["dev.monkey.monkeytasks", 1900],
  ]);
  const text = render(out);
  for (const line of [
    "launch split, s: boot 164, root and settings 7, install 24, seed 17, trace and shade 2, start to first frame 9.1, first frame to a task row 36.9, final checks 26, total 286",
    "load: 8 burners on cpus 0-3 of 4; 1 min load median 13, max 14.5 over 3 samples",
    "host: from app start to the end, the emulator's threads ran 30 s and waited 50 s for a host cpu (63% waiting)",
    "  verdict: under the deadline by 1800 ms, over the 2500 ms bar",
    "  longest busy stretch with a window: 3200 ms at 2400: running 1900, runnable 1000, io 100, waiting in a slice 200",
    "    cpu in it by process: system_server 900, dev.monkey.monkeytasks 1900",
    "      3200 at   2400 d0 Choreographer#doFrame 1 (running 1900, runnable 1000, io 100)",
  ]) {
    assert.ok(text.includes(line), `missing line:\n${line}\nin:\n${text}`);
  }
});

test("without a trace or trace_processor the report says why and still splits", () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-report-"));
  writeFileSync(join(dir, "phases.txt"), "booted 10\nstarted 20\nrows 30\nstopped 31\n");
  assert.equal(report(dir, null).mainSkipped, "no trace, run with LAUNCH_TRACE=1");
  writeFileSync(join(dir, "trace.pftrace"), "");
  const out = report(dir, null);
  assert.equal(out.mainSkipped, "trace kept, no trace_processor_shell: set TRACE_PROCESSOR");
  assert.ok(render(out).includes("main thread: trace kept, no trace_processor_shell"));
});
