import { describe, expect, it } from "vitest";
import { referenceOf } from "./notes";

function note(name: string, frontmatter: string) {
  return referenceOf(
    `${name}.md`,
    `memory://vault/References/${name}.md`,
    `---\n${frontmatter}\n---\n\nBody.\n`,
  );
}

describe("referenceOf", () => {
  it("marks a recipe a food by its types", () => {
    expect(
      note("oatmeal", 'types:\n  - "[[recipes]]"').food,
    ).toBe(true);
  });

  it("marks a food by a food types field, even an empty one", () => {
    expect(note("banana", "food types:").food).toBe(true);
    expect(
      note("banana", 'food types:\n  - "[[snack]]"').food,
    ).toBe(true);
  });

  it("marks a book with neither as no food", () => {
    expect(
      note("Circe", 'types:\n  - "[[books]]"\nbook types: "[[novels]]"').food,
    ).toBe(false);
  });

  it("reads a recipe through an alias", () => {
    expect(
      note("stew", 'types:\n  - "[[recipes|recipe]]"').food,
    ).toBe(true);
  });

  it("matches the recipe type in any case, as Obsidian links do", () => {
    expect(note("toast", 'types:\n  - "[[Recipes]]"').food).toBe(true);
    expect(note("tea", 'types:\n  - "[[RECIPES]]"').food).toBe(true);
  });

  it("keeps the display words for a type", () => {
    expect(note("stew", 'types:\n  - "[[recipes|recipe]]"').types).toEqual([
      "recipe",
    ]);
  });
});
