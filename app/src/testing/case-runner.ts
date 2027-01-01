import { TestRunner, type RunnerTestCase, type RunnerTestSuite } from "vitest";
import { asStep } from "./case-step";

const hookNames = ["beforeAll", "beforeEach", "afterEach", "afterAll"] as const;

export default class CaseRunner extends TestRunner {
  async onBeforeRunSuite(suite: RunnerTestSuite): Promise<void> {
    await super.onBeforeRunSuite(suite);
    const hooks = TestRunner.getSuiteHooks(suite);
    for (const name of hookNames) {
      const made: ((...args: never[]) => unknown)[] = hooks[name];
      made.forEach((hook, at) => {
        made[at] = Object.assign(asStep(hook), hook);
      });
    }
  }

  async runTask(test: RunnerTestCase): Promise<void> {
    await asStep(TestRunner.getTestFn(test))();
  }
}
