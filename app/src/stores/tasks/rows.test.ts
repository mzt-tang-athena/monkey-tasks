import { describe, expect, it } from "vitest";
import type { TaskItem } from "@/types/task";
import {
  landedId,
  liveRowId,
  patchRow,
  removeRow,
  resolveId,
  retireRow,
  rollbackRow,
  rowById,
  settleRow,
} from "./rows";

function row(id: string, rev = "base", completed?: string): TaskItem {
  return {
    id,
    rev,
    name: id,
    data: {
      kind: "[[tasks]]",
      created: "2026-10-20",
      "alert weight": "harsh",
      ...(completed == null ? {} : { completed }),
    },
    body: "",
  };
}

describe("row updates", () => {
  it("a patch changes only the named row", () => {
    const rows = [row("a"), row("b")];
    const next = patchRow(rows, "b", (item) => ({ ...item, name: "B" }));
    expect(next[0]).toBe(rows[0]);
    expect(next[1].name).toBe("B");
  });

  it("settles a row while it holds the write token, and ignores a later tap", () => {
    const shown = row("a", "optimistic:1");
    const later = row("a", "optimistic:2");
    const result = row("a", "stored");
    expect(settleRow([shown], "a", "optimistic:1", result)[0].rev).toBe(
      "stored",
    );
    expect(settleRow([later], "a", "optimistic:1", result)[0]).toBe(later);
  });

  it("rolls back only the row still holding the optimistic token", () => {
    const before = row("a", "base");
    const shown = row("a", "optimistic:1", "2026-10-26");
    expect(rollbackRow([shown], "a", "optimistic:1", before)[0]).toBe(before);
    const later = row("a", "optimistic:2");
    expect(rollbackRow([later], "a", "optimistic:1", before)[0]).toBe(later);
  });

  it("removes a row by id", () => {
    const rows = [row("a"), row("b")];
    expect(removeRow(rows, "a").map((item) => item.id)).toEqual(["b"]);
  });

  it("keeps a retired id pointing at the row that survived", () => {
    retireRow("pending://1", "row-2");
    expect(liveRowId("pending://1")).toBe("row-2");
  });

  it("moves a pending row to the id the store gave its note", () => {
    const shown = row("pending://7", "optimistic:1");
    const landed = row("memory://vault/Tasks/Milk.md", "stored");
    const rows = settleRow([shown], "pending://7", "optimistic:1", landed);
    expect(rows).toEqual([landed]);
    expect(rowById(rows, "pending://7")).toBe(landed);
    expect(landedId("pending://7")).toBe(landed.id);
  });

  it("keeps a later tap's content on a row that took the landed id", () => {
    const later = row("pending://8", "optimistic:2", "2026-10-26");
    const landed = row("memory://vault/Tasks/Eggs.md", "stored");
    const [next] = settleRow([later], "pending://8", "optimistic:1", landed);
    expect(next.id).toBe(landed.id);
    expect(next.rev).toBe("optimistic:2");
    expect(next.data?.completed).toBe("2026-10-26");
  });

  it("follows a renamed row, and never mistakes a new note for it", () => {
    const old = "memory://vault/Tasks/A.md";
    const renamed = row("memory://vault/Tasks/B.md");
    retireRow(old, renamed.id);
    expect(rowById([renamed], old)).toBe(renamed);
    const reborn = row(old);
    expect(rowById([renamed, reborn], old)).toBe(reborn);
    expect(resolveId([renamed, reborn], old)).toBe(old);
    expect(landedId(old)).toBe(old);
  });
});
