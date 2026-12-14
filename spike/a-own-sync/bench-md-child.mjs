import fs from "node:fs";
import path from "node:path";
import { parseNote } from "../common/notes.mjs";

const boot = performance.now();
const [, , root, op] = process.argv;
const DIR = path.join(root, "Tasks");
const FILE = "Take supplements 2026-12-09.md";

const patchLine = (text, key, value) => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const lines = m[1].split("\n");
  const i = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (i >= 0) lines[i] = `${key}: ${value}`; else lines.push(`${key}: ${value}`);
  return text.replace(m[1], lines.join("\n"));
};

let t = performance.now();
let read = 0, write = 0, rows = 0;
if (op === "readall") {
  for (const d of ["Tasks", "Deeds"]) {
    const dir = path.join(root, d);
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith(".md")) continue;
      const r = parseNote(f, fs.readFileSync(path.join(dir, f), "utf8"));
      if (r.ok) rows++;
    }
  }
  read = performance.now() - t;
} else {
  const names = fs.readdirSync(DIR);
  const text = fs.readFileSync(path.join(DIR, FILE), "utf8");
  const parsed = parseNote(FILE, text);
  read = performance.now() - t;
  t = performance.now();
  const again = fs.readFileSync(path.join(DIR, FILE), "utf8");
  if (again !== text) throw new Error("changed");
  if (op === "press") {
    fs.writeFileSync(path.join(DIR, FILE), patchLine(patchLine(text, "due", "2026-12-09T19:30"), "reminders", "2026-12-09T19:30"));
  } else if (op === "tick") {
    const next = `Take supplements 2026-12-10.md`;
    for (const cand of [next, "Take supplements 2026-12-10 2.md"]) {
      if (names.includes(cand)) fs.readFileSync(path.join(DIR, cand), "utf8");
    }
    const body = `---\nkind: "[[tasks]]"\ncreated: 2026-12-09T18:31:00\ntitle: Take supplements\ndue: 2026-12-10T18:30\nrecurrence: FREQ=DAILY\nreminders:\n  - 2026-12-10T18:30\nrecurrence previous: "[[Take supplements 2026-12-09]]"\n---\n`;
    fs.writeFileSync(path.join(DIR, next), body, { flag: "wx" });
    fs.writeFileSync(path.join(DIR, FILE), patchLine(text, "completed", "2026-12-09T18:31:00"));
  }
  write = performance.now() - t;
  if (!parsed.ok) throw new Error("parse");
}
const total = performance.now() - boot;
console.log(JSON.stringify({ boot, open: 0, read, write, total, rows }));
