#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const root = process.argv[2] ?? ".";
const sampleDir = join(root, "app/src/lib/vault/sample");
const journeysDir = join(root, ".claude/skills/verify-monkey-tasks/journeys");

const samplePaths = new Map();
for (const seed of readdirSync(sampleDir, { withFileTypes: true })) {
  if (!seed.isDirectory()) continue;
  for (const path of readdirSync(join(sampleDir, seed.name), { recursive: true })) {
    if (!path.endsWith(".md")) continue;
    const name = basename(path, ".md");
    samplePaths.set(name, (samplePaths.get(name) ?? new Set()).add(path));
  }
}

const problems = [];
let named = 0;

function checkJourney(file) {
  const lines = readFileSync(join(journeysDir, file), "utf8").split("\n");
  const code = lines.map((line) => (/^\s*#/.test(line) ? "" : line));
  const literals = new Map();
  for (const line of code) {
    for (const [, name, value] of line.matchAll(/(?<![\w$])(\w+)="([^"$`]*)"/g)) {
      literals.set(name, [...(literals.get(name) ?? []), value]);
    }
  }
  const valuesOf = (word) => {
    const variable = /^\$\{?(\w+)\}?$/.exec(word);
    return variable ? (literals.get(variable[1]) ?? []) : word.includes("$") ? [] : [word];
  };
  code.forEach((line, index) => {
    const report = (problem) => problems.push(`${file}:${index + 1}: ${problem}`);
    for (const [, argument = ""] of line.matchAll(/(?<![\w-])sample_note(?:\s+"([^"]*)")?/g)) {
      const names = valuesOf(argument).filter(Boolean);
      if (names.length === 0) report(`sample_note needs a name written in this file, not "${argument}"`);
      for (const name of names) {
        const paths = [...(samplePaths.get(name) ?? [])];
        named += 1;
        if (paths.length === 0) report(`the sample vault holds no note named "${name}"`);
        if (paths.length > 1) report(`"${name}" is more than one sample note: ${paths.join(", ")}`);
      }
    }
    for (const [, word] of line.matchAll(/\/(\$\{?\w+\}?|[^"'$/]+)\.md\b/g)) {
      for (const name of valuesOf(word).filter((value) => samplePaths.has(value))) {
        report(`"${name}" is a sample note, so take its path from sample_note "${name}"`);
      }
    }
  });
}

const journeys = readdirSync(journeysDir).filter((file) => file.endsWith(".sh"));
journeys.forEach(checkJourney);

if (named === 0) problems.push(`no journey in ${journeysDir} names a sample note, so this check read nothing`);
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${journeys.length} shell journeys name ${named} sample notes, and the sample vault holds each one`);
