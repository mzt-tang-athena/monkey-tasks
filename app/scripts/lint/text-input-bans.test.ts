import path from "node:path";
import { describe, expect, it } from "vitest";
import { app, loadedLinter } from "@/testing/loaded-linter";

const probe = 'import { TextInput } from "react-native";\nvoid TextInput;\n';

async function bans(fileName: string) {
  const [result] = await loadedLinter.lintText(probe, { filePath: path.join(app, fileName) });
  return result.messages.filter(({ message }) => message.includes("@/components/ui/text-input"));
}

describe("React Native's TextInput", () => {
  it.each([
    "src/components/ui/probe.tsx",
    "src/components/references/probe.tsx",
    "src/features/capture/components/probe.tsx",
    "src/features/journal/components/probe.tsx",
    "src/app/probe.tsx",
  ])("fails eslint in %s", async (file) => {
    expect(await bans(file)).toHaveLength(1);
  });

  it.each(["src/components/ui/text-input.tsx", "src/features/journal/components/block-editor.tsx"])(
    "is allowed in %s",
    async (file) => {
      expect(await bans(file)).toEqual([]);
    },
  );
});
