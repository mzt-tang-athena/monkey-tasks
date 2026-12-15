import { describe, expect, it } from "vitest";
import type { TaskItem } from "@/types/task";
import {
  liveRowId,
  patchRow,
  removeRow,
  retireRow,
  rollbackRow,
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
});
