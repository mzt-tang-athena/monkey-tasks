import { describe, expect, it } from "vitest";
import { load } from "js-yaml";
import { validateNote, workFrontmatter } from "@monkey-tasks/schemas";
import type { StoredTask } from "@/types/task";
import { evergreenDraft, occurrenceDraft } from "./evergreen-drafts";

const CREATED = "2026-10-26T09:00";

function parsed(text: string): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!match) {
    throw new Error("no frontmatter block");
  }
  return load(match[1]) as Record<string, unknown>;
}

function evergreen(name: string, title?: string): StoredTask {
  return {
    id: `vault:${name}`,
    uri: `vault:${name}`,
    fileName: `${name}.md`,
    name: title ?? name,
    text: "",
    data: {
      kind: "[[series]]",
      created: "2026-10-01",
      makes: "[[tasks]]",
      ...(title == null ? {} : { title }),
    },
    body: "",
  };
}

describe("evergreenDraft", () => {
  it("writes a series that makes tasks, with no date and no rule", () => {
    const draft = evergreenDraft("Read a novel", CREATED);

    expect(draft.fileName).toBe("Read a novel.md");
    expect(parsed(draft.content)).toEqual({
      kind: "[[series]]",
      created: CREATED,
      makes: "[[tasks]]",
    });
  });

  it("passes the work schema, which is what vault-check runs", () => {
    const draft = evergreenDraft("Read a novel", CREATED);

    const checked = validateNote(
      draft.fileName,
      draft.content,
      workFrontmatter,
    );
    expect(checked.errors).toBeNull();
  });

  it("cleans a name a provider would refuse and keeps the typed name", () => {
    const draft = evergreenDraft("Read: a novel", CREATED);

    expect(draft.fileName).toBe("Read a novel.md");
    expect(draft.name).toBe("Read: a novel");
  });
});

describe("occurrenceDraft", () => {
  it("writes an owed task named for its day, with title, due and series", () => {
    const draft = occurrenceDraft(
      evergreen("Read a novel"),
      "2026-10-28",
      new Set(),
      CREATED,
    );

    expect(draft.fileName).toBe("Read a novel 2026-10-28.md");
    expect(parsed(draft.content)).toEqual({
      kind: "[[tasks]]",
      created: CREATED,
      title: "Read a novel",
      due: "2026-10-28",
      series: "[[Read a novel]]",
    });
    const checked = validateNote(
      draft.fileName,
      draft.content,
      workFrontmatter,
    );
    expect(checked.errors).toBeNull();
  });

  it("takes a counter when a task of that name is already on the day", () => {
    const draft = occurrenceDraft(
      evergreen("Read a novel"),
      "2026-10-28",
      new Set(["Read a novel 2026-10-28.md"]),
      CREATED,
    );

    expect(draft.fileName).toBe("Read a novel 2026-10-28 2.md");
  });

  it("links the evergreen by its file name and shows its title", () => {
    const draft = occurrenceDraft(
      evergreen("Read-a-novel", "Read a novel"),
      "2026-10-28T19:00",
      new Set(),
      CREATED,
    );

    expect(draft.fileName).toBe("Read a novel 2026-10-28.md");
    expect(parsed(draft.content).series).toBe("[[Read-a-novel]]");
    expect(parsed(draft.content).title).toBe("Read a novel");
    expect(parsed(draft.content).due).toBe("2026-10-28T19:00");
  });

  it("copies nothing else from the evergreen, so it stays untouched", () => {
    const source = evergreen("Read a novel");
    const before = JSON.stringify(source);

    occurrenceDraft(source, "2026-10-28", new Set(), CREATED);

    expect(JSON.stringify(source)).toBe(before);
  });
});
