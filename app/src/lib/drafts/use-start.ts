import * as React from "react";
import { router, usePathname } from "expo-router";
import { takeAlertResponse, type AlertResponse } from "@/lib/notifications";
import { selectList } from "@/lib/selected-list";
import { listOf, putDraftsAway, routesOf, startReturn } from "./returning";

type Start = { alert: AlertResponse | null; routes: string[] };

let uncommitted: Start | null = null;

function start(opened: string): Start {
  const alert = takeAlertResponse();
  if (alert != null) {
    putDraftsAway();
    return { alert, routes: [] };
  }
  const draft = opened === "/" ? startReturn() : null;
  const list = draft == null ? null : listOf(draft);
  if (list != null) {
    selectList(list);
  }
  return { alert, routes: draft == null ? [] : routesOf(draft) };
}

function startOncePerCommit(opened: string): Start {
  uncommitted ??= start(opened);
  return uncommitted;
}

export function useStart(): AlertResponse | null {
  const opened = usePathname();
  const [{ alert, routes }] = React.useState(() => startOncePerCommit(opened));
  React.useEffect(() => {
    uncommitted = null;
    routes.forEach((route) => router.navigate(route));
  }, [routes]);
  return alert;
}
