import * as React from "react";
import { NOTHING_UNSAVED, lastToFail, report } from "@/lib/unsaved/queue";
import { UnsavedContext, type ReportUnsaved } from "@/lib/unsaved/use-report-unsaved";

export function recordUnsaved() {
  let queue = NOTHING_UNSAVED;
  const add: ReportUnsaved = (owner, entries) => {
    queue = report(queue, owner, entries);
  };
  const shown = () => lastToFail(queue)?.entry ?? null;
  return {
    shown,
    press: (label: string) => shown()?.actions.find((action) => action.label === label)?.onPress(),
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <UnsavedContext.Provider value={add}>{children}</UnsavedContext.Provider>
    ),
  };
}
