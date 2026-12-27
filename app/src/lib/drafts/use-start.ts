import * as React from "react";
import { router, usePathname } from "expo-router";
import { takeAlertResponse, type AlertResponse } from "@/lib/notifications";
import { selectList } from "@/lib/selected-list";
import { endReturn, listOf, routeOf, startReturn } from "./returning";

type Start = { alert: AlertResponse | null; route: string | null };

let uncommitted: Start | null = null;

function start(opened: string): Start {
  const alert = takeAlertResponse();
  const draft = opened === "/" ? startReturn() : null;
  if (alert != null) {
    endReturn();
    return { alert, route: null };
  }
  const list = draft == null ? null : listOf(draft);
  if (list != null) {
    selectList(list);
  }
  return { alert, route: draft == null ? null : routeOf(draft) };
}

function startOncePerCommit(opened: string): Start {
  uncommitted ??= start(opened);
  return uncommitted;
}

export function useStart(): AlertResponse | null {
  const opened = usePathname();
  const [{ alert, route }] = React.useState(() => startOncePerCommit(opened));
  React.useEffect(() => {
    uncommitted = null;
    if (route != null) {
      router.navigate(route);
    }
  }, [route]);
  return alert;
}
