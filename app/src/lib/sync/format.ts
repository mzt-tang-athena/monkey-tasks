/** "Never", "Just now", "3 min ago", "2 h ago" or "4 d ago". */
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

/** "Nothing waiting", "1 change waiting" or "12 changes waiting". */
export function describeUnsent(unsent: number): string {
  if (unsent === 0) {
    return "Nothing waiting";
  }
  return unsent === 1 ? "1 change waiting" : `${unsent} changes waiting`;
}
