import path from "node:path";
import { ESLint } from "eslint";

export const app = path.resolve(import.meta.dirname, "../..");

async function linterWithTheAppConfigLoaded() {
  const eslint = new ESLint({ cwd: app });
  await eslint.calculateConfigForFile(path.join(app, "src/lib/vault/writer.ts"));
  return eslint;
}

export const loadedLinter = await linterWithTheAppConfigLoaded();
