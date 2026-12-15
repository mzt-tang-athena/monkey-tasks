import type { Db } from "@monkey-tasks/schemas";

/**
 * This install's name in the change log. It is made once, then kept in
 * the database, so a reinstall is a new device to the server.
 */
export function ensureNodeId(
  db: Db,
  random: () => number = Math.random,
): string {
  const saved = db.get<{ v: string }>("SELECT v FROM meta WHERE k='node'");
  if (saved !== undefined) {
    return saved.v;
  }
  let suffix = "";
  while (suffix.length < 8) {
    suffix += Math.floor(random() * 16).toString(16);
  }
  const node = `phone-${suffix}`;
  db.run(
    "INSERT INTO meta(k,v) VALUES('node',?) ON CONFLICT(k) DO NOTHING",
    node,
  );
  return db.get<{ v: string }>("SELECT v FROM meta WHERE k='node'")?.v ?? node;
}
