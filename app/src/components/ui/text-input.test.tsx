import * as React from "react";
import { render, screen, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { androidField } from "@/testing/android-text-input";
import { Overlay, OverlayHost } from "./overlay-host";
import { TextInput } from "./text-input";

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  TextInput: (await import("@/testing/android-text-input")).AndroidTextInput,
}));

const WALK = "Walk along the river path";
const saved = { text: "" };
const written = { next: "" };

function Note({ first, take }: { first: string; take: (typed: string, held: string) => string }) {
  const [text, setText] = React.useState(first);
  React.useLayoutEffect(() => {
    saved.text = text;
  });
  return (
    <>
      <button onClick={() => setText(written.next)}>write</button>
      <Overlay layer="sheet">
        <TextInput
          aria-label="Note"
          value={text}
          onChangeText={(typed) => setText((held) => take(typed, held))}
          multiline
        />
      </Overlay>
    </>
  );
}

function open(first = WALK, take = (typed: string, _held: string) => typed) {
  render(
    <OverlayHost>
      <Note first={first} take={take} />
    </OverlayHost>,
  );
  return androidField("Note");
}

function expectBoth(field: ReturnType<typeof open>, text: string, cursor: number) {
  expect(field.text()).toBe(text);
  expect(saved.text).toBe(text);
  expect(field.cursor()).toBe(cursor);
}

describe("a field in an overlay, on Android", () => {
  it.each([
    ["at the start", 0, `would${WALK}`],
    ["in the middle", 3, "Walwouldk along the river path"],
    ["at the end", WALK.length, `${WALK}would`],
  ])("keeps the order of letters typed %s", (_where, at, text) => {
    const field = open();
    field.tap(at);
    field.type("would");
    expectBoth(field, text, at + 5);
  });

  it("types over a selection", () => {
    const field = open();
    field.select(5, 10);
    field.type("beside");
    expectBoth(field, "Walk beside the river path", 11);
  });

  it("deletes backwards from the cursor", () => {
    const field = open();
    field.tap(10);
    field.backspace();
    field.backspace();
    field.backspace();
    expectBoth(field, "Walk al the river path", 7);
  });

  it("takes a suggestion, and the letters after it", () => {
    const field = open();
    field.tap(4);
    field.type(" teh");
    field.suggest(5, 8, "the ");
    field.type("dog");
    expectBoth(field, "Walk the dog along the river path", 12);
  });

  it("takes a paste, and the letters after it", () => {
    const field = open();
    field.tap(4);
    field.paste(" the dog");
    field.type("gy");
    expectBoth(field, "Walk the doggy along the river path", 14);
  });

  it("takes a line break, and the letters after it", () => {
    const field = open();
    field.tap(4);
    field.type("\nand run");
    expectBoth(field, "Walk\nand run along the river path", 12);
  });

  it("takes an emoji, and the letters after it", () => {
    const field = open();
    field.tap(4);
    field.type(" 🐕🦺ok");
    expectBoth(field, "Walk 🐕🦺ok along the river path", 11);
  });

  it("types into an empty field", () => {
    const field = open("");
    field.type("would");
    expectBoth(field, "would", 5);
  });

  it("keeps every key when the phone runs ahead of the app", () => {
    const field = open();
    field.tap(3);
    field.typeAhead("would");
    expectBoth(field, "Walwouldk along the river path", 8);
  });
});

describe("the owner of a field in an overlay, on Android", () => {
  const appWrites = (text: string) => {
    written.next = text;
    act(() => screen.getByText("write").click());
  };

  it.each([
    ["clears it after a save", ""],
    ["restores a draft", "Walk the dog"],
    ["takes another device's text", "Their note"],
    ["puts the first text back", WALK],
  ])("%s, and typing goes on from there", (_what, text) => {
    const field = open();
    field.tap(3);
    field.type("would");
    appWrites(text);
    expect(field.text()).toBe(text);
    field.tap(text.length);
    field.type("ok");
    expectBoth(field, `${text}ok`, text.length + 2);
  });

  it("trims what is typed", () => {
    const field = open("Walk", (typed) => typed.trim());
    field.type(" ");
    expectBoth(field, "Walk", 4);
    field.type("ing");
    expectBoth(field, "Walking", 7);
  });

  it("refuses a key, and takes the next one", () => {
    const field = open("Walk", (typed, held) => (typed.includes("!") ? held : typed));
    field.type("!");
    expectBoth(field, "Walk", 4);
    field.type("ing");
    expectBoth(field, "Walking", 7);
  });

  it("changes a key as it lands", () => {
    const field = open("walk", (typed) => typed.toUpperCase());
    field.tap(4);
    field.type("ing");
    expectBoth(field, "WALKING", 7);
  });
});
