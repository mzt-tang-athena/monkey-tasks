import * as React from "react";
import { Routed, routerHooks } from "./routed";

type Action = { type: string };
type Prevented = (event: { data: { action: Action }; repeat: () => void }) => void;
type Screen = { key: number; path: string };

const listeners = new Set<() => void>();
const guards = new Map<number, { on: boolean; prevented: Prevented }>();
const backPresses: (() => boolean)[] = [];
let screens: Screen[] = [];
let lastKey = 0;
let exits = 0;

const ScreenContext = React.createContext<Screen>({ key: 0, path: "/" });

function show(next: Screen[]) {
  screens = next;
  listeners.forEach((listener) => listener());
}

function screenAt(path: string): Screen {
  lastKey += 1;
  return { key: lastKey, path };
}

function isTab(path: string): boolean {
  return !/^\/(note|task|settings)/.test(path);
}

function change(type: string, next: () => Screen[]) {
  const kept = new Set(next().map(({ key }) => key));
  const guard = screens
    .filter(({ key }) => !kept.has(key))
    .map(({ key }) => guards.get(key))
    .find((each) => each?.on);
  if (guard == null) {
    show(next());
    return;
  }
  guard.prevented({
    data: { action: { type } },
    repeat: () => {
      guard.on = false;
      change(type, next);
    },
  });
}

const router = {
  canGoBack: () => screens.length > 1,
  back: () => change("GO_BACK", () => screens.slice(0, -1)),
  push: (path: string) => show([...screens, screenAt(path)]),
  replace: (path: string) => change("REPLACE", () => [...screens.slice(0, -1), screenAt(path)]),
  dismissTo: (path: string) =>
    change("POP_TO", () => {
      const at = screens.findIndex((screen) => screen.path === path);
      return at === -1 ? [...screens.slice(0, -1), screenAt(path)] : screens.slice(0, at + 1);
    }),
  navigate: (path: string) => {
    const top = screens[screens.length - 1];
    if (isTab(path) && isTab(screens[0].path)) {
      change("NAVIGATE", () => [{ ...screens[0], path }]);
    } else if (path.startsWith("/note/") && top.path.startsWith("/note/")) {
      show([...screens.slice(0, -1), { ...top, path }]);
    } else {
      router.push(path);
    }
  },
};

export const fakeRouter = {
  ...router,
  reset: (path = "/") => {
    guards.clear();
    backPresses.length = 0;
    exits = 0;
    screens = [screenAt(path)];
  },
  path: () => screens[screens.length - 1].path,
  paths: () => screens.map(({ path }) => path),
  exits: () => exits,
  browserBack: () => {
    if (router.canGoBack()) {
      change("RESET", () => screens.slice(0, -1));
    } else {
      exits += 1;
    }
  },
  swipeBack: () => change("POP", () => screens.slice(0, -1)),
  systemBack: () => {
    if (backPresses.findLast((press) => press()) != null) {
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      exits += 1;
    }
  },
};

export const fakeBackHandler = {
  addEventListener: (_name: string, press: () => boolean) => {
    backPresses.push(press);
    return { remove: () => void backPresses.splice(backPresses.indexOf(press), 1) };
  },
  exitApp: () => {
    exits += 1;
  },
};

function useScreens(): Screen[] {
  return React.useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => screens,
  );
}

function useIsFocused(): boolean {
  const { key } = React.use(ScreenContext);
  return useScreens().at(-1)?.key === key;
}

function useNavigation() {
  const { key } = React.use(ScreenContext);
  return { isFocused: () => screens.at(-1)?.key === key };
}

function usePreventRemove(on: boolean, prevented: Prevented): () => void {
  const { key } = React.use(ScreenContext);
  const latest = React.useRef(prevented);
  React.useLayoutEffect(() => {
    latest.current = prevented;
  });
  React.useLayoutEffect(() => {
    guards.set(key, { on, prevented: (event) => latest.current(event) });
    return () => void guards.delete(key);
  }, [key, on]);
  return () => {
    const guard = guards.get(key);
    if (guard != null) {
      guard.on = false;
    }
  };
}

export const fakeExpoRouter = {
  ...routerHooks,
  router,
  Stack: { Screen: () => null },
  usePathname: () => screens[screens.length - 1].path,
  useIsFocused,
  useNavigation,
  usePreventRemove,
};

export function FakeScreens({ draw }: { draw: (path: string) => React.ReactNode }) {
  return useScreens().map((screen) => (
    <ScreenContext.Provider key={screen.key} value={screen}>
      <Routed path={screen.path.startsWith("/note/") ? screen.path : "/task/none"}>
        {draw(screen.path)}
      </Routed>
    </ScreenContext.Provider>
  ));
}
