import * as fc from "fast-check";

export type Ending = "\n" | "\r\n";

export type Bullet = {
  indent: string;
  marker: string;
  text: string;
  trailing: string;
};

export type Section =
  | { kind: "lines"; lines: string[] }
  | { kind: "block"; time: string; bullets: Bullet[]; after: string[] }
  | { kind: "embed" };

export type NoteShape = {
  bom: boolean;
  frontmatter: string[] | null;
  gapAfterFrontmatter: string | null;
  sections: Section[];
  gaps: string[];
  tail: string[];
  endings: Ending[];
  finalNewline: boolean;
};

export type ExpectedBlock = { time: string; bullets: string[] };

export type Note = {
  shape: NoteShape;
  text: string;
  head: string;
  blocks: ExpectedBlock[];
  timeLines: number[];
};

export const propertyRuns = {
  seed: Number(process.env.PROPERTY_SEED ?? 20261221),
  numRuns: Number(process.env.PROPERTY_RUNS ?? 1000),
};

export function propertyRunsIn(parts: number) {
  const numRuns = Math.ceil(propertyRuns.numRuns / parts);
  return Array.from({ length: parts }, (_, part) => ({
    ...propertyRuns,
    numRuns,
    path: String(part * numRuns),
  }));
}

const TIME_LIKE = /^\d{1,2}:\d{2}$/;

export const TYPED = "✎";

const fragment = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.constantFrom(
      "x",
      "y",
      "coffee",
      "walk",
      "Ate:",
      "café",
      "cafe\u0301",
      "naïve",
      "na\u0308ive",
      "한글",
      "\u1112\u1161\u11ab",
      "日記",
      "🍜",
      "👩‍💻",
      "[[oatmeal]]",
      "[[chinese-steamed-eggs|eggs]]",
      "#food",
      "#protein",
      "[ ]",
      "[due:: 2026-12-24]",
      "✅ 2026-12-23",
      "**bold**",
      "`code`",
      "-",
      "*",
      "9:00",
      "\\",
      "\"quoted\"",
    ),
  },
  {
    weight: 1,
    arbitrary: fc
      .string({ unit: "grapheme", minLength: 1, maxLength: 4 })
      .map((text) => text.replace(/[\r\n]/g, "").trim())
      .filter((text) => text !== "" && !text.includes(TYPED)),
  },
);

export const bulletTextArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom("", "", "", "- ", "- - "),
    fc.array(fragment, { minLength: 1, maxLength: 4 }),
  )
  .map(([dash, words]) => `${dash}${words.join(" ")}`.trim())
  .filter((text) => text !== "");

const bulletArb: fc.Arbitrary<Bullet> = fc.record({
  indent: fc.constantFrom("", "", "", "  ", "    ", "\t"),
  marker: fc.constantFrom("- ", "- ", "- ", "-  "),
  text: bulletTextArb,
  trailing: fc.constantFrom("", "", "", " ", "  ", "\t"),
});

const timeArb = fc
  .tuple(
    fc.integer({ min: 0, max: 23 }),
    fc.integer({ min: 0, max: 59 }),
    fc.boolean(),
    fc.constantFrom("", "", "", " ", "\t"),
  )
  .map(
    ([hours, minutes, pad, edge]) =>
      `${pad ? String(hours).padStart(2, "0") : hours}:${String(minutes).padStart(2, "0")}${edge}`,
  );

const proseLine = fc
  .array(fragment, { minLength: 1, maxLength: 5 })
  .map((words) => words.join(" "))
  .filter((line) => !TIME_LIKE.test(line.trim()) && !line.startsWith("---"));

const linesSection: fc.Arbitrary<Section> = fc
  .oneof(
    fc.constantFrom<string[]>(["# Day"], ["## To-do"], ["### Notes 9:00"], ["**To-do**"]),
    fc.array(
      fc.constantFrom(
        "- [ ] Call the bank [due:: 2026-12-24]",
        "- [x] Pay rent ✅ 2026-12-23",
        "  - [ ] buy [[milk]] #shop",
        "\t- [ ] cafe\u0301 run",
        "* star",
        "+ plus",
        "1. one",
      ),
      { minLength: 1, maxLength: 4 },
    ),
    fc.array(proseLine, { minLength: 1, maxLength: 3 }),
  )
  .map((lines) => ({ kind: "lines", lines }));

const blockSection: fc.Arbitrary<Section> = fc.record({
  kind: fc.constant("block" as const),
  time: timeArb,
  bullets: fc.array(bulletArb, { maxLength: 5 }),
  after: fc.oneof(
    { weight: 3, arbitrary: fc.constant<string[]>([]) },
    {
      weight: 1,
      arbitrary: fc
        .tuple(
          fc.constantFrom("* star", "+ plus", "1. one", "plain words", "  * nested", "> quote", "-no-space"),
          fc.array(fc.constantFrom("- stray", "  - stray nested"), { maxLength: 2 }),
        )
        .map(([first, rest]) => [first, ...rest]),
    },
  ),
});

const sectionArb: fc.Arbitrary<Section> = fc.oneof(
  { weight: 4, arbitrary: blockSection },
  { weight: 2, arbitrary: linesSection },
  { weight: 1, arbitrary: fc.constant({ kind: "embed" } as const) },
);

const gapArb = fc.constantFrom("", "", "", " ", "\t", "  ");

const endingsArb: fc.Arbitrary<Ending[]> = fc.oneof(
  fc.constant<Ending[]>(["\n"]),
  fc.constant<Ending[]>(["\r\n"]),
  fc.array(fc.constantFrom<Ending>("\n", "\r\n"), { minLength: 2, maxLength: 5 }),
);

const frontmatterArb = fc.array(
  fc.constantFrom(
    "title: Day",
    "tags:",
    "  - journal",
    "- loose",
    "banner_position: 20",
    "note: |",
    "  9:00",
    "  - inside the frontmatter",
    "9:30",
    "created: 2026-12-24T09:00",
    "café: naïve",
  ),
  { minLength: 1, maxLength: 6 },
);

export const noteShapeArb: fc.Arbitrary<NoteShape> = fc
  .record({
    bom: fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }),
    frontmatter: fc.option(frontmatterArb, { freq: 2 }),
    gapAfterFrontmatter: fc.option(gapArb),
    sections: fc.array(sectionArb, { maxLength: 6 }),
    gaps: fc.array(gapArb, { minLength: 6, maxLength: 6 }),
    tail: fc.array(gapArb, { maxLength: 2 }),
    endings: endingsArb,
    finalNewline: fc.oneof({ weight: 3, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
  });

function sectionLines(section: Section): string[] {
  if (section.kind === "lines") {
    return section.lines;
  }
  if (section.kind === "embed") {
    return ["![[daily.base]]"];
  }
  return [
    section.time,
    ...section.bullets.map(
      (bullet) => `${bullet.indent}${bullet.marker}${bullet.text}${bullet.trailing}`,
    ),
    ...section.after,
  ];
}

export function renderNote(shape: NoteShape): Note {
  const lines: string[] = [];
  let headLines = 0;
  if (shape.frontmatter != null) {
    lines.push("---", ...shape.frontmatter, "---");
    headLines = lines.length;
    if (shape.gapAfterFrontmatter != null) {
      lines.push(shape.gapAfterFrontmatter);
    }
  }
  const timeLines: number[] = [];
  shape.sections.forEach((section, index) => {
    if (index > 0) {
      lines.push(shape.gaps[(index - 1) % shape.gaps.length]);
    }
    if (section.kind === "block") {
      timeLines.push(lines.length);
    }
    lines.push(...sectionLines(section));
  });
  lines.push(...shape.tail);
  const ending = (index: number) =>
    index === lines.length - 1 && !shape.finalNewline
      ? ""
      : shape.endings[index % shape.endings.length];
  const written = lines.map((line, index) => line + ending(index));
  const bom = shape.bom ? "\uFEFF" : "";
  return {
    shape,
    text: bom + written.join(""),
    head: headLines === 0 ? "" : bom + written.slice(0, headLines).join(""),
    blocks: shape.sections.flatMap((section) =>
      section.kind === "block"
        ? [{ time: section.time.trim(), bullets: section.bullets.map((bullet) => bullet.text) }]
        : [],
    ),
    timeLines,
  };
}

export const noteArb: fc.Arbitrary<Note> = noteShapeArb.map(renderNote);

export type OutsideEdit =
  | { kind: "insert"; at: number; section: Section }
  | { kind: "delete"; at: number }
  | { kind: "replace"; at: number; section: Section }
  | { kind: "move"; from: number; to: number }
  | { kind: "frontmatter"; lines: string[] | null };

export const outsideEditArb: fc.Arbitrary<OutsideEdit> = fc.oneof(
  fc.record({ kind: fc.constant("insert" as const), at: fc.nat(), section: sectionArb }),
  fc.record({ kind: fc.constant("delete" as const), at: fc.nat() }),
  fc.record({ kind: fc.constant("replace" as const), at: fc.nat(), section: sectionArb }),
  fc.record({ kind: fc.constant("move" as const), from: fc.nat(), to: fc.nat() }),
  fc.record({ kind: fc.constant("frontmatter" as const), lines: fc.option(frontmatterArb) }),
);

export function ownLines(edits: readonly OutsideEdit[]): OutsideEdit[] {
  return edits.map((edit, index) => {
    if (!("section" in edit) || edit.section.kind !== "block") {
      return edit;
    }
    const tag = `outside${index}`;
    const bullets =
      edit.section.bullets.length === 0
        ? [{ indent: "", marker: "- ", text: tag, trailing: "" }]
        : edit.section.bullets.map((bullet) => ({ ...bullet, text: `${bullet.text} ${tag}` }));
    return { ...edit, section: { ...edit.section, bullets } };
  });
}

export function blockSectionOf(shape: NoteShape, ordinal: number): number {
  const sections = shape.sections.flatMap((section, index) => (section.kind === "block" ? [index] : []));
  return sections[ordinal];
}

export function blockOrdinalOf(shape: NoteShape, section: number): number {
  return shape.sections.slice(0, section).filter((each) => each.kind === "block").length;
}

export function editElsewhere(
  shape: NoteShape,
  target: number,
  edits: readonly OutsideEdit[],
): { shape: NoteShape; target: number } {
  let sections = shape.sections;
  let frontmatter = shape.frontmatter;
  let at = target;
  for (const edit of edits) {
    if (edit.kind === "frontmatter") {
      frontmatter = edit.lines;
      continue;
    }
    if (edit.kind === "insert") {
      const index = edit.at % (sections.length + 1);
      sections = [...sections.slice(0, index), edit.section, ...sections.slice(index)];
      at += index <= at ? 1 : 0;
      continue;
    }
    if (edit.kind === "move") {
      const from = edit.from % sections.length;
      if (from === at) {
        continue;
      }
      const moved = sections[from];
      sections = sections.filter((_section, each) => each !== from);
      at -= from < at ? 1 : 0;
      const to = edit.to % (sections.length + 1);
      sections = [...sections.slice(0, to), moved, ...sections.slice(to)];
      at += to <= at ? 1 : 0;
      continue;
    }
    const index = edit.at % sections.length;
    if (index === at) {
      continue;
    }
    if (edit.kind === "delete") {
      sections = sections.filter((_section, each) => each !== index);
      at -= index < at ? 1 : 0;
    } else {
      sections = sections.map((section, each) => (each === index ? edit.section : section));
    }
  }
  return { shape: { ...shape, frontmatter, sections }, target: at };
}

export function linesWithEndings(text: string): { line: string; ending: string }[] {
  return [...text.matchAll(/([^\r\n]*)(\r\n|\n|\r)?/g)]
    .filter((match) => match[0] !== "")
    .map((match) => ({ line: match[1], ending: match[2] ?? "" }));
}
