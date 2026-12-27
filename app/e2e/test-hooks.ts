import { expect, type JSHandle, type Page } from "@playwright/test";
import type { CrashTestApi } from "../src/lib/crash-test-hooks";
import type { VaultTestApi } from "../src/lib/vault/test-hooks";
import type { ThemeName } from "../src/theme/palettes";

type TestHooks = {
  __crash: CrashTestApi;
  __setTheme: (name: ThemeName) => void;
  __vault: VaultTestApi;
};

export async function testHook<Name extends keyof TestHooks>(
  page: Page,
  name: Name,
): Promise<JSHandle<TestHooks[Name]>> {
  await expect
    .poll(() => page.evaluate((hook) => Reflect.get(globalThis, hook) != null, name), {
      message: `the app never installed ${name}: build it with npm run web:export`,
    })
    .toBe(true);
  return page.evaluateHandle(
    (hook) => Reflect.get(globalThis, hook) as TestHooks[Name],
    name,
  );
}
