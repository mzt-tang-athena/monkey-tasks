import { splitNote } from "./model";

const BYTE_ORDER_MARK = "\uFEFF";

type Line = { text: string; ending: string };

function markOf(body: string): string {
  return body.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : "";
}

function linesOf(body: string): Line[] {
  const parts = body.split(/(\r\n|\r|\n)/);
  return Array.from({ length: (parts.length + 1) / 2 }, (_, index) => ({
    text: parts[index * 2],
    ending: parts[index * 2 + 1] ?? "",
  }));
}

export function fieldText(body: string): string {
  return linesOf(body.slice(markOf(body).length))
    .map(({ text }) => text)
    .join("\n");
}

export function typedBody(note: string, typed: string): string {
  const { body } = splitNote(note);
  const mark = markOf(body);
  const eol = note.includes("\r\n") ? "\r\n" : "\n";
  const old = linesOf(body.slice(mark.length));
  const next = linesOf(typed);
  const shorter = Math.min(old.length, next.length);
  let head = 0;
  while (head < shorter && old[head].text === next[head].text) {
    head += 1;
  }
  let tail = 0;
  while (
    tail < shorter - head &&
    old[old.length - 1 - tail].text === next[next.length - 1 - tail].text
  ) {
    tail += 1;
  }
  const kept = next.slice(0, next.length - tail).map((line, index) => ({
    text: line.text,
    ending: index < old.length - tail ? old[index].ending : "",
  }));
  const lines = [...kept, ...old.slice(old.length - tail)];
  const last = lines.length - 1;
  return (
    mark +
    lines
      .map(({ text, ending }, index) => text + (index === last ? "" : ending || eol))
      .join("")
  );
}
