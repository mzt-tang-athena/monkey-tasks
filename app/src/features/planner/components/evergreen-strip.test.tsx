import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TaskItem } from "@/types/task";
import { PlanDrag } from "@/features/planner/lib/plan-drag";
import { TestPlannerList } from "@/features/planner/testing/test-planner-list";
import { EvergreenStrip } from "./evergreen-strip";

function evergreen(name: string, file = name): TaskItem {
  const id = `content://vault/Dock/${file}.md`;
  return {
    id,
    rev: "r1",
    name,
    data: { kind: "[[series]]", created: "2026-10-01", makes: "[[tasks]]" },
    body: "",
  };
}

function mount(
  evergreens: TaskItem[] | null,
  actions: { open?: (task: TaskItem) => void; addEvergreen?: () => void } = {},
  copy = false,
) {
  render(
    <PlanDrag.Root onDrop={() => undefined} renderGhost={() => null}>
      <TestPlannerList value={{ evergreens, ...actions }}>
        <EvergreenStrip copy={copy} />
      </TestPlannerList>
    </PlanDrag.Root>,
  );
}

describe("EvergreenStrip", () => {
  it("lists each evergreen and the add chip", () => {
    mount([evergreen("Read a novel"), evergreen("Study an artist")]);

    expect(screen.getByText("Evergreen")).toBeTruthy();
    expect(screen.getByText("Read a novel")).toBeTruthy();
    expect(screen.getByText("Study an artist")).toBeTruthy();
    expect(screen.getByRole("button", { name: "new evergreen" })).toBeTruthy();
  });

  it("draws nothing while the switch is off", () => {
    mount(null);

    expect(screen.queryByTestId("evergreen-strip")).toBeNull();
  });

  it("keeps the add chip when there is no evergreen yet", () => {
    mount([]);

    expect(screen.getByRole("button", { name: "new evergreen" })).toBeTruthy();
  });

  it("opens the evergreen that was pressed", () => {
    const novel = evergreen("Read a novel");
    const open = vi.fn();
    mount([novel, evergreen("Study an artist")], { open });

    fireEvent.click(
      screen.getByRole("button", { name: "open evergreen Read a novel" }),
    );

    expect(open).toHaveBeenCalledWith(novel);
  });

  it("keys two notes that share a name on their ids", () => {
    mount([
      evergreen("Read a novel", "Read a novel"),
      evergreen("Read a novel", "Read a novel (2)"),
    ]);

    const first = "content://vault/Dock/Read a novel.md";
    const second = "content://vault/Dock/Read a novel (2).md";
    expect(screen.getByTestId(`evergreen:${first}`)).toBeTruthy();
    expect(screen.getByTestId(`evergreen:${second}`)).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: `open evergreen Read a novel ${first}`,
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: `open evergreen Read a novel ${second}`,
      }),
    ).toBeTruthy();
  });

  it("asks to add one when the add chip is pressed", () => {
    const addEvergreen = vi.fn();
    mount([], { addEvergreen });

    fireEvent.click(screen.getByRole("button", { name: "new evergreen" }));

    expect(addEvergreen).toHaveBeenCalledTimes(1);
  });

  it("draws the preview copy with no button", () => {
    mount([evergreen("Read a novel")], {}, true);

    expect(screen.getByText("Read a novel")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
