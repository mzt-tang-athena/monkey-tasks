#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const USAGE = `usage: scripts/check-modules.mjs <dir>...

Checks that each folder's node_modules holds what its package-lock.json
names. npm records the installed tree in node_modules/.package-lock.json,
so the check reads two files and runs nothing. A folder with no lockfile
passes. An optional package may be missing, because npm skips the ones
built for another platform.

Exit 0 when every folder matches. Exit 1 and name the fix when one drifts.
`;

const SHOWN = 3;

const nameOf = (key) => key.replace(/^node_modules\//, "");

function packagesOf(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8")).packages ?? {};
  } catch (error) {
    return new Error(`${file} does not parse: ${error.message}`);
  }
}

function buildsOf(got, entry) {
  if (got.version !== entry.version) {
    return [got.version ?? got.resolved, entry.version ?? entry.resolved];
  }
  return [`${got.version} from ${got.resolved}`, `${entry.version} from ${entry.resolved}`];
}

function differences(dir) {
  const lockFile = join(dir, "package-lock.json");
  if (!existsSync(lockFile)) return [];
  if (!existsSync(join(dir, "node_modules"))) return ["nothing is installed"];
  const installedFile = join(dir, "node_modules", ".package-lock.json");
  if (!existsSync(installedFile)) return ["npm did not record this install"];

  const want = packagesOf(lockFile);
  const have = packagesOf(installedFile);
  const broken = [want, have].filter((packages) => packages instanceof Error);
  if (broken.length > 0) return broken.map((error) => error.message);
  const found = [];
  for (const [key, entry] of Object.entries(want)) {
    if (!key.startsWith("node_modules/")) continue;
    const got = have[key];
    if (!got) {
      if (!entry.optional && !entry.devOptional) found.push(`${nameOf(key)} is missing`);
      continue;
    }
    if (got.version !== entry.version || got.resolved !== entry.resolved) {
      const [is, wants] = buildsOf(got, entry);
      found.push(`${nameOf(key)} is ${is}, the lockfile wants ${wants}`);
    }
  }
  for (const key of Object.keys(have)) {
    if (key.startsWith("node_modules/") && !(key in want)) {
      found.push(`${nameOf(key)} is not in the lockfile`);
    }
  }
  return found;
}

const dirs = process.argv.slice(2);
if (dirs.length === 0 || dirs.includes("-h") || dirs.includes("--help")) {
  (dirs.length === 0 ? process.stderr : process.stdout).write(USAGE);
  process.exit(dirs.length === 0 ? 2 : 0);
}

let drifted = false;
for (const dir of dirs) {
  const found = differences(dir);
  if (found.length === 0) continue;
  drifted = true;
  const more = found.length > SHOWN ? ` (and ${found.length - SHOWN} more)` : "";
  process.stderr.write(
    `check-modules: ${join(dir, "node_modules")} does not match ${join(dir, "package-lock.json")}: ` +
      `${found.slice(0, SHOWN).join("; ")}${more}. Run: npm ci --prefix ${dir}\n`,
  );
}
process.exit(drifted ? 1 : 0);
