import { TestRunner, type RunnerTestCase } from "vitest";
import { runBody } from "./case-body";

export default class CaseRunner extends TestRunner {
  runTask(test: RunnerTestCase): Promise<void> {
    return runBody(TestRunner.getTestFn(test));
  }
}
