import path from "node:path";
import { expect, it } from "vitest";
import { app, loadedLinter } from "@/testing/loaded-linter";

const probe = "const probe = <input autoFocus />;\nvoid probe;\n";

it.each(["src/components/ui/text-input.tsx", "src/features/journal/components/block-editor.tsx"])(
  "React Native's autoFocus fails eslint in %s",
  async (file) => {
    const [result] = await loadedLinter.lintText(probe, { filePath: path.join(app, file) });
    expect(result.messages.filter(({ message }) => message.includes("useSelfFocus"))).toHaveLength(1);
  },
);
