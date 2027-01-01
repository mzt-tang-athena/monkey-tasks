import { AsyncLocalStorage } from "node:async_hooks";

type Body = { failure: { error: unknown } | null; stopped: Promise<never> };

const shared = globalThis as { caseBodies?: AsyncLocalStorage<Body> };
const bodies = (shared.caseBodies ??= new AsyncLocalStorage<Body>());

export async function runBody(run: () => unknown): Promise<void> {
  const { promise: stopped, reject: stop } = Promise.withResolvers<never>();
  stopped.catch(() => undefined);
  const body: Body = { failure: null, stopped };
  try {
    await bodies.run(body, run);
  } catch (error) {
    body.failure = { error };
    stop(error);
    throw error;
  }
}

export function whileTheCaseRuns<T>(work: () => T): T {
  const body = bodies.getStore();
  if (body?.failure != null) {
    throw body.failure.error;
  }
  const result = work();
  return body != null && result instanceof Promise
    ? (Promise.race([result, body.stopped]) as T)
    : result;
}
