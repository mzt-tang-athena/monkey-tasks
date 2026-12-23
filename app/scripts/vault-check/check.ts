/**
 * Check a vault folder the way the app reads it, and the way a YAML
 * parser reads it (ticket 0037).
 *
 * The app reads three folders: `Tasks/`, `Tasks/Lists/` and `Deeds/`.
 * Those notes get the schema check and the parser check. Every note
 * gets the wikilink check, because a bare link corrupts any note the
 * next Obsidian edit rewrites.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import * as yaml from "js-yaml";
import {
  listFrontmatter,
  parseFrontmatter,
  taskWarnings,
  validateNote,
  workFrontmatter,
  type WorkFrontmatter,
} from "@mzt-tang-athena/schemas";

export type FindingKind =
  | "invalid"
  | "warning"
  | "bare-wikilink"
  | "parser-disagreement";

export type Finding = {
  /** Path relative to the vault folder, with forward slashes. */
  file: string;
  /** 1-based line in the file. */
  line: number;
  kind: FindingKind;
  reason: string;
};

export type VaultCheck = {
  /** How many markdown notes were walked. */
  notes: number;
  findings: Finding[];
};

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const BARE_ITEM = /^\s*-\s+\[\[[^\]]+\]\]\s*$/;
const BARE_SCALAR = /^[^:#\s][^:]*:\s*\[\[[^\]]+\]\]\s*$/;

/**
 * The schema for a note, by its folder. `null` means the app does not
 * read this note; only the wikilink check applies to it. A work note
 * reads through `workFrontmatter`, which picks its schema by `kind`.
 */
function schemaFor(file: string) {
  if (/^Tasks\/Lists\/[^/]+\.md$/.test(file)) return listFrontmatter;
  if (/^Tasks\/[^/]+\.md$/.test(file)) return workFrontmatter;
  if (/^Deeds\/[^/]+\.md$/.test(file)) return workFrontmatter;
  return null;
}

/** Every markdown file under `dir`, as paths relative to `dir`. */
function walk(dir: string, root = dir): string[] {
  const found: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...walk(full, root));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      found.push(relative(root, full).split(sep).join("/"));
    }
  }
  return found;
}

/** The frontmatter block without its `---` fences, or null. */
function frontmatterBlock(text: string): string | null {
  const match = FRONTMATTER.exec(text);
  return match == null ? null : match[1];
}

/** The line that holds `key`, or the first line of the block. */
function lineOfKey(block: string, key: string): number {
  const lines = block.split(/\r?\n/);
  const index = lines.findIndex((line) => line.startsWith(`${key}:`));
  return index === -1 ? 2 : index + 2;
}

/**
 * The line of the property a warning names. A task warning says which
 * value it replaced or which two disagree, so the key the message
 * repeats is the one to fix. The longest key wins, so `alert weight`
 * beats a shorter property it holds.
 */
function lineOfWarning(block: string, warning: string): number {
  const keys = block
    .split(/\r?\n/)
    .flatMap((line) => {
      const pair = /^([^:\s][^:]*):/.exec(line);
      return pair == null ? [] : [pair[1].trim()];
    })
    .sort((a, b) => b.length - a.length);
  const named = keys.find((key) => warning.includes(`${key} `));
  return named == null ? 2 : lineOfKey(block, named);
}

/** A value as the file holds it, for a finding's reason. */
function render(value: unknown): string {
  if (value === undefined) return "nothing";
  return JSON.stringify(value);
}

/**
 * True when the app's value and the YAML value mean the same thing.
 * Scalar types stay strict: a bare `20` is a number to YAML and a
 * string to the app, and the note should say which it means.
 */
/** Keys the schema reads as numbers; the app's own parser sees text. */
const NUMERIC_KEYS = new Set(["order"]);

function sameValue(
  key: string,
  app: string | string[] | null,
  parsed: unknown,
): boolean {
  if (
    NUMERIC_KEYS.has(key) &&
    typeof app === "string" &&
    typeof parsed === "number"
  ) {
    return Number(app) === parsed;
  }
  if (app == null) return parsed == null;
  if (typeof app === "string") {
    return typeof parsed === "string" && parsed === app;
  }
  if (!Array.isArray(parsed) || parsed.length !== app.length) return false;
  return parsed.every(
    (item, index) => typeof item === "string" && item === app[index],
  );
}

function checkNote(
  file: string,
  text: string,
  names: ReadonlySet<string>,
): Finding[] {
  const findings: Finding[] = [];
  const block = frontmatterBlock(text);
  if (block == null) return findings;

  // A bare link, on any note.
  const bareKeys = new Set<string>();
  block.split(/\r?\n/).forEach((line, index) => {
    if (!BARE_ITEM.test(line) && !BARE_SCALAR.test(line)) return;
    // An item belongs to the key above it, at any indent.
    const key = BARE_ITEM.test(line)
      ? previousKey(block, index)
      : line.slice(0, line.indexOf(":")).trim();
    if (key != null) bareKeys.add(key);
    findings.push({
      file,
      line: index + 2,
      kind: "bare-wikilink",
      reason: `${line.trim()} is unquoted; YAML reads it as a list`,
    });
  });

  const schema = schemaFor(file);
  if (schema == null) return findings;

  const note = parseFrontmatter(file.split("/").pop() ?? file, text);
  const checked = validateNote(file.split("/").pop() ?? file, text, schema);
  for (const issue of checked.errors?.issues ?? []) {
    const key = String(issue.path[0] ?? "");
    findings.push({
      file,
      line: key === "" ? 2 : lineOfKey(block, key),
      kind: "invalid",
      reason: `${key === "" ? "note" : key}: ${issue.message}`,
    });
  }
  if (checked.data != null && schema !== listFrontmatter) {
    const data = checked.data as WorkFrontmatter;
    for (const warning of taskWarnings(note.values)) {
      findings.push({
        file,
        line: lineOfWarning(block, warning),
        kind: "warning",
        reason: warning,
      });
    }
    // A `blocked by` link that reaches no note does not block, and the
    // board would read the deed as ready. The checker names the link,
    // so a typo does not hide a wait. A series has no blocked by.
    const blocked = data.kind === "[[series]]" ? [] : (data["blocked by"] ?? []);
    for (const link of blocked) {
      const name = linkTarget(link);
      if (!names.has(name.toLowerCase())) {
        findings.push({
          file,
          line: lineOfWarning(block, "blocked by "),
          kind: "warning",
          reason: `blocked by ${link} reaches no note`,
        });
      }
    }
  }

  let parsed: unknown;
  try {
    parsed = yaml.load(block) ?? {};
  } catch (error) {
    findings.push({
      file,
      ...parseFailure(error),
      kind: "parser-disagreement",
    });
    return findings;
  }
  if (typeof parsed !== "object" || parsed == null || Array.isArray(parsed)) {
    findings.push({
      file,
      line: 2,
      kind: "parser-disagreement",
      reason: "js-yaml does not read the frontmatter as a mapping",
    });
    return findings;
  }

  const values = parsed as Record<string, unknown>;
  const keys = new Set([...Object.keys(note.values), ...Object.keys(values)]);
  for (const key of keys) {
    // A bare link is already reported, and quoting it fixes both.
    if (bareKeys.has(key)) continue;
    const app = note.values[key] ?? null;
    const theirs = values[key];
    if (sameValue(key, app, theirs)) continue;
    findings.push({
      file,
      line: lineOfKey(block, key),
      kind: "parser-disagreement",
      reason: `${key}: the app reads ${render(app)}, js-yaml reads ${render(
        theirs,
      )}`,
    });
  }
  return findings;
}

/**
 * Where and why js-yaml stopped. Its mark counts lines from the start
 * of the block, so the file line is two more: one for the zero base
 * and one for the opening `---`.
 */
function parseFailure(error: unknown): { line: number; reason: string } {
  const prefix = "js-yaml cannot parse the frontmatter";
  if (error instanceof yaml.YAMLException) {
    return {
      line: error.mark == null ? 2 : error.mark.line + 2,
      reason: `${prefix}: ${error.reason}`,
    };
  }
  return { line: 2, reason: `${prefix}: ${String(error)}` };
}

/** The key a list item belongs to: the nearest `key:` line above it. */
function previousKey(block: string, index: number): string | null {
  const lines = block.split(/\r?\n/);
  for (let i = index - 1; i >= 0; i -= 1) {
    const pair = /^([^:\s][^:]*):/.exec(lines[i]);
    if (pair) return pair[1].trim();
  }
  return null;
}

/** The note name a wikilink points at: no brackets, alias or heading,
    and the last path segment. */
function linkTarget(link: string): string {
  const bare = link
    .trim()
    .replace(/^\[\[/, "")
    .replace(/\]\]$/, "")
    .split("|")[0]
    .split("#")[0]
    .trim();
  return bare.split("/").pop() ?? bare;
}

/** A note's file name without its extension, lowercased: what a
    wikilink may point at. */
function noteName(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.md$/, "").toLowerCase();
}

/** Walk `vaultDir` and report every finding. */
export function checkVault(vaultDir: string): VaultCheck {
  const files = walk(vaultDir);
  const names = new Set(files.map(noteName));
  const findings: Finding[] = [];
  for (const file of files) {
    findings.push(
      ...checkNote(file, readFileSync(join(vaultDir, file), "utf8"), names),
    );
  }
  return { notes: files.length, findings };
}
