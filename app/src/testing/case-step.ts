import { AsyncLocalStorage } from "node:async_hooks";
import { setImmediate } from "node:timers/promises";

type Step = { open: ((error: unknown) => void)[]; failure: { error: unknown } | null };

const shared = globalThis as { caseSteps?: AsyncLocalStorage<Step> };
const steps = (shared.caseSteps ??= new AsyncLocalStorage<Step>());

export function asStep<Args extends unknown[]>(run: (...args: Args) => unknown) {
  return async (...args: Args): Promise<unknown> => {
    const step: Step = { open: [], failure: null };
    try {
      return await steps.run(step, run, ...args);
    } catch (error) {
      step.failure = { error };
      for (const end of step.open.toReversed()) {
        end(error);
        await setImmediate();
      }
      throw error;
    }
  };
}

export function whileTheStepRuns<T>(work: () => T): T {
  const step = steps.getStore();
  if (step == null) {
    return work();
  }
  if (step.failure != null) {
    throw step.failure.error;
  }
  const outside = step.open.length;
  const result = work();
  if (!(result instanceof Promise)) {
    return result;
  }
  const { promise: ended, reject: end } = Promise.withResolvers<never>();
  step.open.splice(outside, 0, end);
  return Promise.race([result, ended]).finally(() => {
    step.open.splice(step.open.indexOf(end), 1);
  }) as T;
}
