import { describe, expect, it } from "vitest";
import { validateNote, taskFrontmatter } from "@mzt-tang-athena/schemas";
import { load } from "js-yaml";
import { updateProperty } from "@/lib/vault/frontmatter";
import {
  sameNote,
  spawnContent,
  spawnFileName,
  type SpawnInput,
} from "./spawn";


/** What a standard YAML parser makes of the note spawn wrote. */
function frontmatter(text: string): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!match) {
    throw new Error("no frontmatter block");
  }
  return load(match[1]) as Record<string, unknown>;
}

/** The text below the frontmatter block, exactly as a reader gets it. */
function bodyOf(text: string): string {
  const match = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(text);
  if (!match) {
    throw new Error("no frontmatter block");
  }
  return text.slice(match[0].length);
}

const sample: SpawnInput = {
  title: "Call Mum",
  previous: "Call Mum 2026-10-18",
  kind: "[[tasks]]",
  series: null,
  due: "2026-10-25",
  recurrence: "FREQ=WEEKLY",
  list: "[[Focus]]",
  reminders: ["2026-10-25T09:00", "2026-10-25T18:30"],
  alertWeight: "harsh",
  body: "Ring her about the weekend.\n",
};

const created = "2026-10-24";

describe("spawnFileName", () => {
  it("names a plain occurrence by title and due day", () => {
    expect(spawnFileName("Call Mum", "2026-10-25", new Set())).toBe(
      "Call Mum 2026-10-25.md",
    );
  });

  it("counts past a name already in the folder", () => {
    const taken = new Set(["Call Mum 2026-10-25.md"]);
    expect(spawnFileName("Call Mum", "2026-10-25", taken)).toBe(
      "Call Mum 2026-10-25 2.md",
    );
    taken.add("Call Mum 2026-10-25 2.md");
    expect(spawnFileName("Call Mum", "2026-10-25", taken)).toBe(
      "Call Mum 2026-10-25 3.md",
    );
  });

  it("takes the day from a datetime due", () => {
    const taken = new Set(["Call Mum 2026-10-25.md"]);
    expect(spawnFileName("Call Mum", "2026-10-25T15:00", taken)).toBe(
      "Call Mum 2026-10-25 2.md",
    );
  });

  it("sanitises a title a document provider would refuse", () => {
    expect(
      spawnFileName("Call/Mum: now?", "2026-10-25", new Set()),
    ).toBe("Call Mum now 2026-10-25.md");
  });
});

describe("spawnContent", () => {
  it("writes every property the next occurrence needs", () => {
    const data = frontmatter(spawnContent(sample, created));
    expect(data).toEqual({
      kind: "[[tasks]]",
      created,
      title: "Call Mum",
      due: "2026-10-25",
      recurrence: "FREQ=WEEKLY",
      list: "[[Focus]]",
      reminders: ["2026-10-25T09:00", "2026-10-25T18:30"],
      "alert weight": "harsh",
      "recurrence previous": "[[Call Mum 2026-10-18]]",
    });
  });

  it("writes the properties in the documented order", () => {
    const text = spawnContent(sample, created);
    const order = [
      "kind:",
      "created:",
      "title:",
      "due:",
      "recurrence:",
      "list:",
      "reminders:",
      "alert weight:",
      "recurrence previous:",
    ];
    const positions = order.map((key) => text.indexOf(key));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions.every((position) => position >= 0)).toBe(true);
  });

  it("validates as a task note", () => {
    const text = spawnContent(sample, created);
    const result = validateNote("Call Mum 2026-10-25.md", text, taskFrontmatter);
    expect(result.errors).toBeNull();
    expect(result.data).toEqual({
      kind: "[[tasks]]",
      created,
      title: "Call Mum",
      due: "2026-10-25",
      recurrence: "FREQ=WEEKLY",
      list: "[[Focus]]",
      reminders: ["2026-10-25T09:00", "2026-10-25T18:30"],
      "alert weight": "harsh",
      "recurrence previous": "[[Call Mum 2026-10-18]]",
    });
  });

  it("writes no weight for a normal reminder, which reads quiet", () => {
    const quiet = { ...sample, alertWeight: "quiet" } as const;
    const text = spawnContent(quiet, created);

    expect(frontmatter(text)).not.toHaveProperty("alert weight");
    expect(
      validateNote("Call Mum 2026-10-25.md", text, taskFrontmatter).data?.[
        "alert weight"
      ],
    ).toBe("quiet");
  });

  it("copies the body unchanged", () => {
    expect(bodyOf(spawnContent(sample, created))).toBe(sample.body);
  });
});

describe("sameNote", () => {
  const made = spawnContent(sample, created);
  const same = (text: string) => sameNote(made, text);

  it.each<[string, (text: string) => string]>([
    ["the link to a renamed task", (text) => text.replace("[[Call Mum 2026-10-18]]", "[[Call Gran]]")],
    ["a place in the list", (text) => updateProperty(text, "order", 3)],
    ["other quotes", (text) => text.replace('"[[Focus]]"', "'[[Focus]]'")],
    ["lists with no indent", (text) => text.replaceAll("\n  - ", "\n- ")],
    ["keys in another order", (text) => updateProperty(updateProperty(text, "due", null), "due", sample.due)],
    ["an empty key that the tick writes", (text) => updateProperty(text, "series", "")],
  ])("holds for %s", (_name, change) => {
    expect(change(made)).not.toBe(made);
    expect(same(change(made))).toBe(true);
  });

  it.each<[string, (text: string) => string]>([
    ["the body", (text) => `${text}One more thing.\n`],
    ["the title", (text) => updateProperty(text, "title", "Call Gran")],
    ["the list", (text) => updateProperty(text, "list", "[[Later]]")],
    ["a cleared list", (text) => updateProperty(text, "list", null)],
    ["the due date", (text) => updateProperty(text, "due", "2026-11-01")],
    ["one reminder", (text) => text.replace("  - 2026-10-25T18:30\n", "")],
    ["the alert weight", (text) => updateProperty(text, "alert weight", "quiet")],
    ["a completion", (text) => updateProperty(text, "completed", "2026-10-25")],
    ["a property of the user's own", (text) => updateProperty(text, "mood", "calm")],
    ["an empty property of the user's own", (text) => updateProperty(text, "mood", "")],
    ["a nested property", (text) => text.replace("\ndue:", "\nmood:\n  why: calm\ndue:")],
    ["a comment", (text) => text.replace("\ndue:", "\n# ask first\ndue:")],
  ])("fails for %s", (_name, change) => {
    expect(change(made)).not.toBe(made);
    expect(same(change(made))).toBe(false);
  });
});
