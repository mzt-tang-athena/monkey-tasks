import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const { addPackageFirst } = createRequire(import.meta.url)("./app.plugin.js") as {
  addPackageFirst: (source: string) => string;
};
const packages = path.resolve(import.meta.dirname, "../../node_modules");
const textInput = path.join(
  packages,
  "react-native/ReactAndroid/src/main/java/com/facebook/react/views/textinput",
);

function member(file: string, opening: string, end: string) {
  const [, rest, ...more] = readFileSync(path.join(textInput, file), "utf8").split(opening);
  expect(rest, `${file} opens "${opening}" once`).toBeDefined();
  expect(more, `${file} opens "${opening}" once`).toEqual([]);
  return opening + rest.slice(0, rest.indexOf(end));
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

const adr = "docs/adr/20261229-an-untouched-field-keeps-its-keyboard.md";
const block = "\n  }\n";
const line = "\n";

describe(`the React Native lines the module relies on, see ${adr}`, () => {
  it.each([
    ["ReactTextInputManager.kt", "override fun updateExtraData(", block, "d5aae1e090291ecb"],
    ["ReactTextInputManager.kt", '      "setTextAndSelection" -> {', "\n      }\n", "629cb99198820fdb"],
    ["ReactEditText.kt", "private fun maybeSetText(", block, "9822b994d2ebf2b2"],
    ["ReactEditText.kt", "public fun canUpdateWithEventCount(", line, "934bfd1fcdaf6148"],
    ["ReactTextInputTextWatcher.kt", "override fun onTextChanged(", block, "4d94772b264c3adb"],
  ])("%s has not changed %s", (file, opening, end, read) => {
    expect(hash(member(file, opening, end)), `it changed, so follow ${adr}`).toBe(read);
  });
});

describe("the config plugin", () => {
  const template = execFileSync(
    "tar",
    [
      "xOzf",
      path.join(packages, "expo/template.tgz"),
      "package/android/app/src/main/java/com/helloworld/MainApplication.kt",
    ],
    { encoding: "utf8" },
  );

  it("puts the package before React Native's own", () => {
    expect(addPackageFirst(template)).toContain(
      "PackageList(this).packages.apply {\n          add(0, expo.modules.firstletters.FirstLettersPackage())\n",
    );
  });

  it("adds the package once over a second prebuild", () => {
    const once = addPackageFirst(template);
    expect(addPackageFirst(once)).toBe(once);
  });

  it("stops the build when MainApplication has no package list to add to", () => {
    expect(() => addPackageFirst("class MainApplication")).toThrow("first-letters");
  });
});
