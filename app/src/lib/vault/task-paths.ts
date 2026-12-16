export function ownsPath(path: string): boolean {
  return (
    path.startsWith("Dock/") ||
    path.startsWith("Tasks/") ||
    path.startsWith("Deeds/")
  );
}
