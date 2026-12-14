import fs from "node:fs";
import path from "node:path";
import {
  parseFrontmatter,
  validateNote,
  workFrontmatter,
} from "../../contracts/packages/schemas/dist/index.js";

const KNOWN = new Set([
  "kind", "created", "title", "due", "completed", "recurrence",
  "recurrence previous", "reminders", "list", "lists", "order",
  "alert weight", "status", "series", "blocked by", "after",
]);

const strip = (link) => (link == null ? null : String(link).replace(/^\[\[|\]\]$/g, ""));
const bare = (v) => (typeof v === "string" ? v.trim().replace(/^\[\[|\]\]$/g, "") : null);

/**
 * One note into the row shape the spike stores. Returns
 * { ok, row, errors, kind }. A row keeps every frontmatter key the
 * schema does not read in `extra`, so a round trip loses nothing.
 */
export function parseNote(fileName, text) {
  const name = fileName.replace(/\.md$/, "");
  const result = validateNote(fileName, text, workFrontmatter);
  const raw = result.note.values;
  const kind = bare(raw.kind);
  if (result.data == null) {
    return { ok: false, kind, name, errors: result.errors.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) };
  }
  const d = result.data;
  const extra = {};
  for (const [k, v] of Object.entries(raw)) if (!KNOWN.has(k)) extra[k] = v;
  const row = {
    kind,
    name,
    title: d.title ?? null,
    created: d.created,
    due: d.due ?? null,
    completed: d.completed ?? null,
    recurrence: d.recurrence ?? null,
    previous: strip(d["recurrence previous"]),
    reminders: d.reminders ?? [],
    list: strip(d.list),
    order: d.order ?? null,
    alertWeight: raw["alert weight"] == null ? null : d["alert weight"],
    status: kind === "deeds" ? strip(d.status) : null,
    series: strip(d.series),
    blockedBy: (d["blocked by"] ?? []).map(strip),
    after: (d.after ?? []).map(strip),
    body: result.note.body,
    extra,
  };
  return { ok: true, kind, name, row };
}

export function parseList(fileName, text) {
  const name = fileName.replace(/\.md$/, "");
  const note = parseFrontmatter(fileName, text);
  return { name, created: note.values.created ?? null, body: note.body, extra: Object.fromEntries(Object.entries(note.values).filter(([k]) => k !== "kind" && k !== "created")) };
}

const q = (s) => (/^[\w\- ./:]+$/.test(s) && !/^\d/.test(s) ? s : JSON.stringify(s));

/** A row back to a markdown task note, in the key order the app writes. */
export function renderTask(row) {
  const L = ["---", `kind: "[[${row.kind}]]"`, `created: ${row.created}`];
  const put = (k, v) => v != null && v !== "" && L.push(`${k}: ${typeof v === "number" ? v : v}`);
  if (row.title != null) L.push(`title: ${q(row.title)}`);
  put("due", row.due);
  if (row.status != null) L.push(`status: "[[${row.status}]]"`);
  put("recurrence", row.recurrence);
  put("completed", row.completed);
  if (row.reminders?.length) { L.push("reminders:"); for (const r of row.reminders) L.push(`  - ${r}`); }
  if (row.previous != null) L.push(`recurrence previous: "[[${row.previous}]]"`);
  if (row.series != null) L.push(`series: "[[${row.series}]]"`);
  if (row.list != null) L.push(`list: "[[${row.list}]]"`);
  if (row.order != null) L.push(`order: ${row.order}`);
  if (row.alertWeight != null) L.push(`alert weight: ${row.alertWeight}`);
  if (row.blockedBy?.length) { L.push("blocked by:"); for (const b of row.blockedBy) L.push(`  - "[[${b}]]"`); }
  if (row.after?.length) { L.push("after:"); for (const b of row.after) L.push(`  - "[[${b}]]"`); }
  for (const [k, v] of Object.entries(row.extra ?? {})) {
    if (Array.isArray(v)) { L.push(`${k}:`); for (const i of v) L.push(`  - ${q(i)}`); }
    else if (v == null) L.push(`${k}:`);
    else L.push(`${k}: ${q(v)}`);
  }
  L.push("---");
  return L.join("\n") + "\n" + (row.body ?? "");
}

export function renderList(list) {
  return `---\nkind: "[[lists]]"\ncreated: ${list.created}\n---\n${list.body ?? ""}`;
}

/** Walk the vault read only and parse every work note and list note. */
export function readVault(root) {
  const out = { tasks: [], lists: [], failures: [], skipped: 0, files: 0 };
  const scan = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { scan(p); continue; }
      if (!e.name.endsWith(".md")) continue;
      out.files++;
      const text = fs.readFileSync(p, "utf8");
      const raw = parseFrontmatter(e.name, text).values;
      const kind = bare(raw.kind);
      if (kind === "lists") out.lists.push({ ...parseList(e.name, text), file: path.relative(root, p) });
      else if (["tasks", "deeds", "quests", "series"].includes(kind)) {
        const r = parseNote(e.name, text);
        if (r.ok) out.tasks.push({ ...r.row, file: path.relative(root, p) });
        else out.failures.push({ file: path.relative(root, p), kind, errors: r.errors });
      } else out.skipped++;
    }
  };
  for (const d of ["Tasks", "Deeds"]) scan(path.join(root, d));
  return out;
}
