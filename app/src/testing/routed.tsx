import * as React from "react";
import { createRequire } from "node:module";

const load = createRequire(import.meta.url);
const { getStateFromPath } = load("expo-router/build/fork/getStateFromPath");
const { useLocalSearchParams } = load("expo-router/build/hooks/useLocalSearchParams");
const { LocalRouteParamsContext } = load("expo-router/build/Route");
const { useRoute } = load("expo-router/build/react-navigation/core/useRoute");
const { NavigationRouteContext } = load(
  "expo-router/build/react-navigation/core/NavigationProvider",
);

const SCREENS = { "note/[id]": "note/:id", "task/[id]": "task/:id" };

export const routerHooks = { useLocalSearchParams, useRoute };

export function Routed({
  path,
  routeKey,
  children,
}: {
  path: string;
  routeKey?: string;
  children: React.ReactNode;
}) {
  let route = getStateFromPath(path, { screens: SCREENS }).routes.at(-1);
  while (route.state != null) {
    route = route.state.routes.at(-1);
  }
  return (
    <NavigationRouteContext.Provider value={{ ...route, key: routeKey }}>
      <LocalRouteParamsContext.Provider value={route.params}>
        {children}
      </LocalRouteParamsContext.Provider>
    </NavigationRouteContext.Provider>
  );
}

const ROOT = "content://com.android.externalstorage.documents/tree/primary%3Avault/document/";

export const AWKWARD_NAMES = [
  "Call the bank",
  "50% off",
  "50%25 off",
  "a%2Fb",
  "Fish & chips",
  "Issue #12",
  "1+1",
  "Monkey 🐒",
  "買い物メモ",
  "what=why; a,b @ home",
];

export function androidUri(path: string): string {
  return `${ROOT}${encodeURIComponent(`primary:vault/${path}`)}`;
}
