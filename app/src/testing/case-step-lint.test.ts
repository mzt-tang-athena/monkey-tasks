import path from "node:path";
import { describe, expect, it } from "vitest";
import { app, loadedLinter } from "@/testing/loaded-linter";

async function refusals(text: string, fileName: string) {
  const [probe] = await loadedLinter.lintText(text, { filePath: path.join(app, fileName) });
  return probe.messages.filter(
    ({ ruleId, message }) =>
      ruleId === "no-restricted-syntax" && message.includes("a-stall-ends-with-its-step"),
  );
}

const refused = {
  "act from react": 'import { act } from "react";\nvoid act;\n',
  "act from react under another name": 'import { act as doIt } from "react";\nvoid doIt;\n',
  "act from react-dom": 'import { act } from "react-dom/test-utils";\nvoid act;\n',
  "React.act": 'import * as React from "react";\nvoid React.act;\n',
  "onTestFinished": 'import { onTestFinished } from "vitest";\nonTestFinished(() => {});\n',
  "a cleanup a hook returns":
    'import { beforeEach } from "vitest";\nbeforeEach(() => {\n  return () => {};\n});\n',
  "a cleanup a hook is": 'import { beforeAll } from "vitest";\nbeforeAll(() => () => {});\n',
};

const allowed = {
  "act from Testing Library":
    'import { act } from "@testing-library/react";\nvoid act;\n',
  "another import from react": 'import { useState } from "react";\nvoid useState;\n',
  "a hook that returns no function":
    'import { beforeEach } from "vitest";\nbeforeEach(() => [].forEach(() => {}));\n',
};

describe.each([
  "src/features/lists/probe.test.tsx",
  "src/lib/vault/probe.test.tsx",
  "src/testing/probe.tsx",
])("in %s, lint", (fileName) => {
  it.each(Object.entries(refused))("refuses %s", async (_, text) => {
    expect(await refusals(text, fileName)).not.toEqual([]);
  });

  it.each(Object.entries(allowed))("allows %s", async (_, text) => {
    expect(await refusals(text, fileName)).toEqual([]);
  });
});
