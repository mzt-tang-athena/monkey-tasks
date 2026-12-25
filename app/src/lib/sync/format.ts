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
    push: "The server refused its stamp, too far ahead",
  },
  rule: {
    pull: "The server sent it, and it breaks a task rule",
    push: "The server refused it. It breaks a task rule",
  },
  schema: {
    pull: "This app cannot read the server's change yet",
    push: "The server cannot read it",
  },
};

const otherReason: Record<ParkedChange["source"], string> = {
  pull: "This app refused the server's change",
  push: "The server refused it",
};

export function describeParkedItem(change: ParkedChange): string {
  const field = change.field ?? "A change";
  return change.item === null ? field : `${field} of ${change.item}`;
}

const settleHints: Record<ParkedChange["source"], string> = {
  pull: "Retry reads it again. Drop ignores the server's change, and this phone keeps its value.",
  push: "Retry sends it again. Drop gives up this phone's change, and the next sync takes the server's value.",
};

export function describeParkedSettle(change: ParkedChange): string {
  return settleHints[change.source];
}

export function describeParkedReason(change: ParkedChange): string {
  const reason = parkReasons[change.reason]?.[change.source] ?? otherReason[change.source];
  return `${reason}: ${change.message}`;
}
