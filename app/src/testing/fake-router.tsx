import * as React from "react";
import { createRequire } from "node:module";
import { Routed, routerHooks } from "./routed";

type Action = {
  type: string;
  payload?: { name?: string; params?: Params; count?: number };
  source?: string;
  target?: string;
};
type Params = { id?: string; path?: string };
type Prevented = (event: { data: { action: Action }; repeat: () => void }) => void;
type Screen = { key: string; name: string; params: Params };
type State = { key: string; index: number; routes: Screen[] };

const { StackRouter } = createRequire(import.meta.url)(
  "expo-router/build/react-navigation/routers/index",
);
const stack = StackRouter({});
const NAMES = ["(tabs)", "note/[id]", "task/[id]", "settings"];
const OPTIONS = { routeNames: NAMES, routeParamList: {}, routeGetIdList: {} };

const listeners = new Set<() => void>();
const guards = new Map<string, { on: boolean; prevented: Prevented }>();
const backPresses: (() => boolean)[] = [];
let state: State = stateAt("/");
let exits = 0;

const ScreenContext = React.createContext<Screen>(state.routes[0]);

function placeOf(path: string): { name: string; params: Params } {
  const [, first, id] = path.split("/");
  if (first === "note" || first === "task") {
    return { name: `${first}/[id]`, params: { id: decodeURIComponent(id) } };
  }
  return { name: first === "settings" ? "settings" : "(tabs)", params: { path } };
}

function pathOf({ name, params }: Screen): string {
  return params.path ?? `/${name.split("/")[0]}/${encodeURIComponent(params.id ?? "")}`;
}

function stateAt(path: string): State {
  const first = { key: "first", ...placeOf(path) };
  const base = { key: "stack", type: "stack", stale: false, routeNames: NAMES, routeKeySeq: 0 };
  return { ...base, index: 0, routes: [first] } as State;
}

function show(next: State) {
  state = next;
  listeners.forEach((listener) => listener());
}

function change(action: Action, next: () => State) {
  const wanted = next();
  const kept = new Set(wanted.routes.map(({ key }) => key));
  const guarded = state.routes
    .filter(({ key }) => !kept.has(key))
    .flatMap(({ key }) => guards.get(key) ?? [])
    .filter(({ on }) => on)
    .reverse();
  if (guarded.length === 0) {
    show(wanted);
  }
  for (const guard of guarded) {
    guard.prevented({
      data: { action },
      repeat: () => {
        guard.on = false;
        change(action, next);
      },
    });
  }
}

function dispatch(action: Action) {
  change(action, () => stack.getStateForAction(state, action, OPTIONS)?.state ?? state);
}

const router = {
  canGoBack: () => state.index > 0,
  back: () => dispatch({ type: "GO_BACK" }),
  push: (path: string) => dispatch({ type: "PUSH", payload: placeOf(path) }),
  replace: (path: string) => dispatch({ type: "REPLACE", payload: placeOf(path) }),
  dismissTo: (path: string) => dispatch({ type: "POP_TO", payload: placeOf(path) }),
  navigate: (path: string) => {
    const place = placeOf(path);
    const top = state.routes[state.index];
    if (place.name === "(tabs)" && state.routes[0].name === "(tabs)") {
      const tabs = { ...state.routes[0], ...place };
      change({ type: "NAVIGATE" }, () => ({ ...state, index: 0, routes: [tabs] }));
    } else if (pathOf(top) !== path) {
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
    state = stateAt(path);
  },
  path: () => pathOf(state.routes[state.index]),
  paths: () => state.routes.map(pathOf),
  exits: () => exits,
  browserBack: () => {
    if (router.canGoBack()) {
      const routes = state.routes.slice(0, -1);
      change({ type: "RESET" }, () => ({ ...state, index: routes.length - 1, routes }));
    } else {
      exits += 1;
    }
  },
  swipeBack: () => dispatch({ type: "POP", payload: { count: 1 } }),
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
    () => state.routes,
  );
}

function useIsFocused(): boolean {
  const { key } = React.use(ScreenContext);
  return useScreens().at(-1)?.key === key;
}

function useNavigation() {
  const { key } = React.use(ScreenContext);
  return {
    isFocused: () => state.routes[state.index].key === key,
    getState: () => state,
    dispatch: (action: Action) => dispatch({ source: key, ...action }),
  };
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
  usePathname: fakeRouter.path,
  useIsFocused,
  useNavigation,
  usePreventRemove,
};

export function FakeScreens({ draw }: { draw: (path: string) => React.ReactNode }) {
  return useScreens().map((screen, at, all) => {
    const path = pathOf(screen);
    return (
      <ScreenContext.Provider key={screen.key} value={screen}>
        <Routed routeKey={screen.key} path={/^\/(note|task)\//.test(path) ? path : "/task/none"}>
          <div aria-hidden={at < all.length - 1}>{draw(path)}</div>
        </Routed>
      </ScreenContext.Provider>
    );
  });
}
