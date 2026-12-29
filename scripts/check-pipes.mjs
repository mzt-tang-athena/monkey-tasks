#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? ".";

const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });

const linesOf = (path) => (existsSync(path) ? readFileSync(path, "utf8").split("\n") : []);

const ownedByProjectTemplate = new Set(linesOf(join(root, "scripts/template-files.txt")));

function isBash(path, text) {
  const shebang = text.split("\n", 1)[0];
  if (/^#!.*\bbash\b/.test(shebang)) return true;
  return path.endsWith(".sh") && !shebang.startsWith("#!");
}

function redirectAt(text, start) {
  const [all, target] = /^>*&?[ \t]*(&\d|[^\s;|&()<>]*)/.exec(text.slice(start));
  return { length: all.length, target };
}

function commandAt(text, start) {
  const words = [];
  let word = "";
  let quote = "";
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\" && quote === '"') word += c + (text[++i] ?? "");
      else if (c === quote) quote = "";
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
    } else if (c === "\\") {
      const next = text[++i] ?? "";
      if (next !== "\n") word += next;
    } else if (c === ">" || (c === "&" && text[i + 1] === ">")) {
      const fd = c === "&" || /^\d$/.test(word) ? word || c : "";
      if (fd) word = "";
      const { length, target } = redirectAt(text, c === "&" ? i + 1 : i);
      if (word) words.push(word);
      word = "";
      if (target === "/dev/null" && fd !== "2") words.push(">/dev/null");
      i += length - (c === "&" ? 0 : 1);
    } else if (c === "#" && !word) {
      while (i + 1 < text.length && text[i + 1] !== "\n") i++;
    } else if (/[\s;|&()<]/.test(c)) {
      if (word) words.push(word);
      word = "";
      const ends = /[;|&)<]/.test(c) || (c === "\n" && words.length > 0);
      if (ends) break;
    } else {
      word += c;
    }
  }
  if (word) words.push(word);
  return words;
}

const passesThrough = /^(command|env|timeout|stdbuf|\{|!|\d+[smh]?|-.*|\w+=.*)$/;

const quitsEarly = {
  head: () => true,
  grep: (args) =>
    args.includes(">/dev/null") ||
    args
      .slice(0, args.includes("--") ? args.indexOf("--") : args.length)
      .some((a) => /^-[a-zA-Z]*[qm]/.test(a) || /^--(quiet|silent|max-count)/.test(a)),
  awk: (args) => args.some((a) => /\bexit\b/.test(a.replace(/END\s*\{[^}]*\}/g, ""))),
  sed: (args) => args.some((a) => /(^|[;{}/$0-9]\s*)[qQ]\s*\d*\s*($|[;}])/.test(a)),
};

function faultOf(reader, args) {
  if (reader === "cat" && args.includes(">/dev/null")) {
    return "cat >/dev/null, which answers 0 whatever came before it unless pipefail is set";
  }
  if (Object.hasOwn(quitsEarly, reader) && quitsEarly[reader](args)) {
    return `${reader}, which can quit early`;
  }
  return "";
}

function findings(text) {
  const found = [];
  for (const pipe of text.matchAll(/(?<![|>\\])\|&?(?![|&])/g)) {
    const lineStart = text.lastIndexOf("\n", pipe.index) + 1;
    if (text.slice(lineStart, pipe.index).trimStart().startsWith("#")) continue;
    const words = commandAt(text, pipe.index + pipe[0].length);
    while (words.length && passesThrough.test(words[0])) words.shift();
    const [command, ...args] = words;
    const fault = faultOf(command?.replace(/^.*\//, ""), args);
    if (!fault) continue;
    const line = text.slice(0, pipe.index).split("\n").length;
    found.push({ line, fault });
  }
  return found;
}

let count = 0;
for (const path of git("ls-files", "-z").split("\0").filter(Boolean)) {
  if (ownedByProjectTemplate.has(path)) continue;
  if (!path.endsWith(".sh") && !path.includes("hooks/")) continue;
  const file = join(root, path);
  if (!existsSync(file)) continue;
  const text = readFileSync(file, "utf8");
  if (!isBash(path, text)) continue;
  for (const { line, fault } of findings(text)) {
    console.log(`${path}:${line}: a pipe into ${fault}`);
    count++;
  }
}

if (count) {
  console.log("The answer then depends on timing or on pipefail, which a caller may not set.");
  console.log("To test for a match, let grep answer alone: grep -q x < <(command).");
  console.log("To take the first line, read them all: command | sed -n 1p.");
  process.exit(1);
}
