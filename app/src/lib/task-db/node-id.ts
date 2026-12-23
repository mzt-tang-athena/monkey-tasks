import type { Db } from "@mzt-tang-athena/schemas";

export function ensureNodeId(
  db: Db,
  random: () => number = Math.random,
  prefix = "phone",
): string {
  const saved = db.get<{ v: string }>("SELECT v FROM meta WHERE k='node'");
  if (saved !== undefined) {
    return saved.v;
  }
  let suffix = "";
  while (suffix.length < 8) {
    suffix += Math.floor(random() * 16).toString(16);
  }
  const node = `${prefix}-${suffix}`;
  db.run(
    "INSERT INTO meta(k,v) VALUES('node',?) ON CONFLICT(k) DO NOTHING",
    node,
  );
  return db.get<{ v: string }>("SELECT v FROM meta WHERE k='node'")?.v ?? node;
}
