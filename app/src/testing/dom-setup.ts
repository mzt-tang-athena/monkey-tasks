// Setup for the component project (ADR 0038). jsdom lacks these
// globals, and React Native Web reads them at render time. Testing
// Library cleans up after each test only when `afterEach` is a global,
// and this config keeps globals off, so the cleanup is wired here.
import "./case-act";
import { AsyncLocalStorage } from "node:async_hooks";
import { cleanup, configure, getConfig } from "@testing-library/react";
import { aroundEach, vi } from "vitest";
import { whileTheStepRuns } from "./case-step";

// Gesture handler 3.3.0's web Pressable presses in a browser, and the
// Playwright suite proves it there. Under jsdom it never fires, by
// pointer or by key, so component tests press React Native Web's.
vi.mock("react-native-gesture-handler", async (load) => ({
  ...(await load<typeof import("react-native-gesture-handler")>()),
  Pressable: (await import("react-native")).Pressable,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Metro's bundle prelude defines this flag, and React Native libraries
// read it at module scope.
(globalThis as { __DEV__?: boolean }).__DEV__ = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Gesture handler's web build captures the pointer on each press.
Element.prototype.setPointerCapture ??= () => {};
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;

window.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList;

const { asyncWrapper } = getConfig();
configure({ asyncWrapper: (work) => asyncWrapper(() => whileTheStepRuns(work)) });

const view = document.defaultView!;
view.MutationObserver = class extends view.MutationObserver {
  constructor(heard: MutationCallback) {
    super(AsyncLocalStorage.bind(heard));
  }
};

aroundEach(async (runTest) => {
  cleanup();
  await runTest();
  try {
    cleanup();
  } finally {
    localStorage.clear();
  }
});
