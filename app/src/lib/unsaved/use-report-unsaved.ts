import * as React from "react";
import type { UnsavedEntry } from "./queue";

export type ReportUnsaved = (owner: string, entries: readonly UnsavedEntry[]) => void;

export const UnsavedContext = React.createContext<ReportUnsaved>(() => {});

export function useReportUnsaved(owner: string, entries: readonly UnsavedEntry[]): void {
  const report = React.useContext(UnsavedContext);
  React.useEffect(() => report(owner, entries));
  React.useEffect(() => () => report(owner, []), [owner, report]);
}
