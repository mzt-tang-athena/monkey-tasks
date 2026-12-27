import type { ParkedChange } from "./state";

export function describeLastSync(lastSync: number | null, now: number): string {
  if (lastSync === null) {
    return "Never";
  }
  const seconds = Math.max(0, Math.floor((now - lastSync) / 1000));
  if (seconds < 45) {
    return "Just now";
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} h ago`;
  }
  return `${Math.floor(hours / 24)} d ago`;
}

export function describeUnsent(unsent: number): string {
  if (unsent === 0) {
    return "Nothing waiting";
  }
  return unsent === 1 ? "1 change waiting" : `${unsent} changes waiting`;
}

const parkReasons: Record<string, Record<ParkedChange["source"], string>> = {
  ahead: {
    pull: "The server sent it stamped too far ahead",
    push: "This phone's change is stamped too far ahead",
  },
  rule: {
    pull: "The server sent it, and it breaks a task rule",
    push: "This phone's change breaks a task rule",
  },
  schema: {
    pull: "This app cannot read the server's change yet",
    push: "Sync cannot read this phone's change",
  },
};

const otherReason: Record<ParkedChange["source"], string> = {
  pull: "This app refused the server's change",
  push: "This phone's change was refused",
};

export function describeParkedItem(change: ParkedChange): string {
  const field = change.field ?? "A change";
  return change.item === null ? field : `${field} of ${change.item}`;
}

const settleHints = {
  push: "Retry sends it again. Drop gives up this phone's change, and the item goes back to the server's value.",
  pullTheItemRefuses:
    "Retry reads it again. Drop stops asking. The server keeps its change, and this phone takes it once the item allows it, which can be right away.",
  pullThisAppRefuses:
    "Retry reads it again. Drop stops asking. The server keeps its change, and this phone goes without it.",
};

export function describeParkedSettle(change: ParkedChange): string {
  if (change.source === "push") {
    return settleHints.push;
  }
  return change.reason === "rule"
    ? settleHints.pullTheItemRefuses
    : settleHints.pullThisAppRefuses;
}

export function describeParkedReason(change: ParkedChange): string {
  const reason = parkReasons[change.reason]?.[change.source] ?? otherReason[change.source];
  return `${reason}: ${change.message}`;
}
