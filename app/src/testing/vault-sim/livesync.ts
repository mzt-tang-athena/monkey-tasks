export type Version = { id: number; par: number[]; text: string };

export type LiveSyncPhase = { ph: "idle" } | { ph: "replay"; to: number };

export function linesOf(text: string): string[] {
  return text.split("\n").map((line) => line.replace(/\r$/, ""));
}

export function createDatabase(root: string) {
  const versions: Version[] = [{ id: 1, par: [], text: root }];
  let nextId = 2;
  let lw = 1;
  let phase: LiveSyncPhase = { ph: "idle" };

  const byId = (id: number) => {
    const found = versions.find((version) => version.id === id);
    if (found == null) {
      throw new Error(`no version ${id}`);
    }
    return found;
  };

  const leaves = () =>
    versions.filter(
      (version) => !versions.some((other) => other.par.includes(version.id)),
    );

  const ancestors = (id: number): Set<number> => {
    const seen = new Set<number>();
    const walk = (at: number) => {
      if (seen.has(at)) {
        return;
      }
      seen.add(at);
      byId(at).par.forEach(walk);
    };
    walk(id);
    return seen;
  };

  const add = (par: number[], text: string): number => {
    const id = nextId;
    nextId += 1;
    versions.push({ id, par, text });
    return id;
  };

  const merge = (a: number, b: number): string => {
    const left = ancestors(a);
    const shared = [...ancestors(b)].filter((id) => left.has(id));
    const base = linesOf(byId(Math.max(...shared)).text);
    const mine = linesOf(byId(a).text);
    const theirs = linesOf(byId(b).text);
    const removed = new Set(
      base.filter((line) => !mine.includes(line) || !theirs.includes(line)),
    );
    const union = [...mine, ...theirs.filter((line) => !mine.includes(line))];
    return union.filter((line) => !removed.has(line)).join("\n");
  };

  return {
    versions,
    leaves,
    add,
    merge,
    content: (id: number) => byId(id).text,
    get lw() {
      return lw;
    },
    set lw(id: number) {
      lw = id;
    },
    get phase() {
      return phase;
    },
    set phase(next: LiveSyncPhase) {
      phase = next;
    },
  };
}

export type Database = ReturnType<typeof createDatabase>;
