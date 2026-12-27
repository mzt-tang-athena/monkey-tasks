import * as React from "react";
import { router, usePathname } from "expo-router";
import { takeAlertResponse, type AlertResponse } from "@/lib/notifications";
import { selectList } from "@/lib/selected-list";
import { listOf, routeOf, startReturn } from "./returning";

export function useStart(): AlertResponse | null {
  const opened = usePathname();
  const [{ alert, route }] = React.useState(() => {
    const alert = takeAlertResponse();
    const userChose = alert != null || opened !== "/";
    const draft = userChose ? null : startReturn();
    const list = draft == null ? null : listOf(draft);
    if (list != null) {
      selectList(list);
    }
    return { alert, route: draft == null ? null : routeOf(draft) };
  });
  React.useEffect(() => {
    if (route != null) {
      router.navigate(route);
    }
  }, [route]);
  return alert;
}
