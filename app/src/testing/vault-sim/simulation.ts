import type { VaultWriter } from "@/lib/vault/adapter";
import { resetLane, runInLane } from "@/lib/vault/lane";
import { NoteChangedError } from "@/lib/vault/notes";
import { createDatabase, linesOf } from "./livesync";
import { createRng } from "./rng";
import { sharedSimSaf, type GateStep } from "./sim-saf";
import { surfaces, type Surface } from "./surfaces";

export type WriterName = "app" | "livesync";

export type SimConfig = {
  seed: number;
  surface?: "journal" | "inbox";
  initial?: { text: string };
  noteExists?: boolean;
  appLines?: readonly string[];
  obsidianLines?: readonly string[];
  desktopLines?: readonly string[];
  maxKills?: number;
  atomicWriters?: readonly WriterName[];
  livesync?: boolean;
  obsidianDeletes?: boolean;
  retries?: number;
  foldersExist?: boolean;
  killRate?: number;
  outsideRate?: number;
  maxSteps?: number;
};

export type Violation = { invariant: string; detail: string; step: number };

export type SimResult = {
  seed: number;
  trace: string[];
  violation: Violation | null;
  text: string | null;
  files: string[];
};

type Option = { actor: string; name: string; run: () => Promise<void> };

type Turn = { kind: "open" | "save"; done: boolean };

const SAVE_STEPS: Record<GateStep, string> = {
  read: "TheLaneChecksTheNote",
  list: "TheLaneFindsTheNote",
  makeFolder: "SafMakesTheFolder",
  create: "SafCreatesTheNote",
  truncate: "SafTruncatesTheNote",
  bytes: "SafWritesTheBytes",
  delete: "SafDeletesTheNote",
};

const OPEN_STEPS: Record<GateStep, string> = {
  ...SAVE_STEPS,
  read: "AppReadsThePage",
  list: "AppListsTheFolder",
};

const SETTLE_TURNS = 64;

function resolveConfig(config: SimConfig) {
  const surface: Surface = surfaces[config.surface ?? "journal"];
  return {
    seed: config.seed,
    surface,
    initialText: config.initial?.text ?? surface.defaultText,
    noteExists: config.noteExists ?? true,
    appLines: config.appLines ?? ["app-1", "app-2"],
    obsidianLines: config.obsidianLines ?? ["obsidian-1", "obsidian-2"],
    desktopLines: config.desktopLines ?? ["desktop-1"],
    maxKills: config.maxKills ?? 0,
    atomic: new Set<WriterName>(config.atomicWriters ?? []),
    livesync: config.livesync ?? true,
    deletes: config.obsidianDeletes ?? false,
    retries: config.retries ?? 4,
    foldersExist: config.foldersExist ?? true,
    killRate: config.killRate ?? 0.04,
    outsideRate: config.outsideRate ?? 0.2,
    maxSteps: config.maxSteps ?? 400,
  };
}

function appendLine(text: string, line: string): string {
  const lead = text === "" || text.endsWith("\n") ? "" : "\n";
  return `${text}${lead}${line}\n`;
}

async function run(
  adapter: VaultWriter,
  config: SimConfig,
  script?: readonly string[],
): Promise<SimResult> {
  const c = resolveConfig(config);
  const sim = sharedSimSaf;
  const { surface } = c;
  const rng = createRng(c.seed);
  sim.reset();
  resetLane();
  const root = await adapter.requestRoot();
  if (root == null) {
    throw new Error("the simulated vault granted no root");
  }
  if (c.noteExists) {
    sim.saf.put(surface.path, c.initialText);
  } else if (c.foldersExist) {
    sim.saf.put(surface.path, "");
    await sim.legacy.deleteAsync(sim.saf.uriOf(surface.path));
  }

  const read = () => sim.saf.text(surface.path);
  const write = (text: string) => sim.saf.put(surface.path, text);
  const has = (text: string | null, line: string) =>
    text != null && linesOf(text).includes(surface.render(line));

  const db = createDatabase(c.noteExists ? c.initialText : "");
  const acked = new Set<string>();
  const typed = new Set<string>();
  const deleted = new Set<string>();
  let initialPresent = c.noteExists;
  let kills = 0;
  const trace: string[] = [];

  const app = {
    page: null as string | null,
    uri: null as string | null,
    line: null as string | null,
    queue: [...c.appLines],
    tries: 0,
    turn: null as Turn | null,
    pending: null as { step: GateStep; release: () => void } | null,
  };

  let parked: (() => void) | null = null;
  function wakeTheScheduler(): void {
    parked?.();
  }

  function parkUntilWokenOrTurnEnds(): Promise<void> {
    return new Promise((resolve) => {
      const turnEnds = setImmediate(wake);
      function wake(): void {
        clearImmediate(turnEnds);
        parked = null;
        resolve();
      }
      parked = wake;
    });
  }

  const atomicApp = c.atomic.has("app");
  sim.setGate(async (step) => {
    if (atomicApp) {
      return;
    }
    await new Promise<void>((release) => {
      app.pending = { step, release };
      wakeTheScheduler();
    });
  });

  async function settle(turn: Turn): Promise<void> {
    for (let spins = 0; ; spins += 1) {
      if (turn.done || app.pending != null) {
        return;
      }
      if (spins === SETTLE_TURNS) {
        throw new Error("the app neither reached a gate nor finished");
      }
      await parkUntilWokenOrTurnEnds();
    }
  }

  function begin(kind: Turn["kind"], work: () => Promise<void>): Promise<void> {
    const turn: Turn = { kind, done: false };
    app.turn = turn;
    void work()
      .catch(() => undefined)
      .finally(() => {
        turn.done = true;
        if (app.turn === turn) {
          app.turn = null;
        }
        wakeTheScheduler();
      });
    return settle(turn);
  }

  function failTheLine(error: unknown): void {
    app.page = null;
    app.tries += 1;
    if (!(error instanceof NoteChangedError) || app.tries >= c.retries) {
      app.line = null;
      app.tries = 0;
    }
  }

  function startOpen(): Promise<void> {
    return begin("open", async () => {
      try {
        const opened = await surface.open(adapter, root!);
        app.page = opened.text;
        app.uri = opened.uri;
      } catch {
        app.page = null;
        app.line = null;
        app.queue.shift();
      }
    });
  }

  function startSave(): Promise<void> {
    const line = app.line ?? app.queue.shift()!;
    app.line = line;
    typed.add(line);
    return begin("save", async () => {
      try {
        const out = await runInLane("sim save", adapter, (writer) =>
          surface.save(writer, root!, {
            page: app.page ?? "",
            uri: app.uri,
            line,
          }),
        );
        if (out.written || has(out.text, line)) {
          acked.add(line);
        }
        app.page = out.text;
        app.line = null;
        app.tries = 0;
      } catch (error) {
        failTheLine(error);
      }
    });
  }

  async function release(): Promise<void> {
    const pending = app.pending!;
    const turn = app.turn!;
    app.pending = null;
    pending.release();
    await settle(turn);
  }

  async function kill(): Promise<void> {
    app.pending = null;
    app.turn = null;
    app.page = null;
    app.line = null;
    app.tries = 0;
    kills += 1;
    resetLane();
  }

  function appOptions(): Option[] {
    const options: Option[] = [];
    if (app.pending != null && app.turn != null) {
      const names = app.turn.kind === "open" ? OPEN_STEPS : SAVE_STEPS;
      options.push({
        actor: "app",
        name: names[app.pending.step],
        run: release,
      });
    } else if (app.turn == null && (app.line != null || app.queue.length > 0)) {
      if (app.page == null) {
        options.push({ actor: "app", name: "AppOpensThePage", run: startOpen });
      } else {
        options.push({
          actor: "app",
          name: `YouTypeALine(${app.line ?? app.queue[0]})`,
          run: startSave,
        });
      }
    }
    if (app.turn != null && kills < c.maxKills) {
      options.push({ actor: "kill", name: "TheAppIsKilled", run: kill });
    }
    return options;
  }

  function obsidianOptions(): Option[] {
    const options: Option[] = [];
    const file = read();
    if (file == null) {
      if (c.obsidianLines.length > 0 && !initialPresent) {
        options.push({
          actor: "obsidian",
          name: "YouCreateTheNoteInObsidian",
          run: async () => {
            write(c.initialText);
            initialPresent = true;
          },
        });
      }
      return options;
    }
    for (const line of c.obsidianLines) {
      if (!typed.has(line)) {
        options.push({
          actor: "obsidian",
          name: `YouEditInObsidian(${line})`,
          run: async () => {
            write(appendLine(file, surface.render(line)));
            acked.add(line);
            typed.add(line);
          },
        });
      } else if (c.deletes && has(file, line) && !deleted.has(line)) {
        options.push({
          actor: "obsidian",
          name: `YouDeleteInObsidian(${line})`,
          run: async () => {
            const gone = surface.render(line);
            write(linesOf(file).filter((each) => each !== gone).join("\n"));
            deleted.add(line);
            acked.delete(line);
          },
        });
      }
    }
    return options;
  }

  function desktopOptions(): Option[] {
    if (!c.livesync) {
      return [];
    }
    return c.desktopLines
      .filter((line) => !typed.has(line))
      .map((line) => ({
        actor: "desktop",
        name: `YouEditOnTheDesktop(${line})`,
        run: async () => {
          const heads = db.leaves();
          const head = heads[heads.length - 1];
          db.add([head.id], appendLine(head.text, surface.render(line)));
          acked.add(line);
          typed.add(line);
        },
      }));
  }

  function livesyncOptions(): Option[] {
    if (!c.livesync) {
      return [];
    }
    const options: Option[] = [];
    const file = read();
    const heads = db.leaves();
    if (db.phase.ph === "replay") {
      const to = db.phase.to;
      options.push({
        actor: "livesync",
        name: "LiveSyncWritesTheFile",
        run: async () => {
          write(db.content(to));
          db.lw = to;
          db.phase = { ph: "idle" };
        },
      });
    } else {
      if (file != null && file !== db.content(db.lw)) {
        options.push({
          actor: "livesync",
          name: "LiveSyncSavesTheFile",
          run: async () => {
            db.lw = db.add([db.lw], file);
          },
        });
      }
      if (heads.length === 1 && heads[0].id !== db.lw) {
        const incoming = heads[0].id;
        options.push({
          actor: "livesync",
          name: "LiveSyncChecksAnIncomingVersion",
          run: async () => {
            const now = read() ?? "";
            if (now !== db.content(db.lw)) {
              db.lw = db.add([db.lw], now);
            } else if (c.atomic.has("livesync")) {
              write(db.content(incoming));
              db.lw = incoming;
            } else {
              db.phase = { ph: "replay", to: incoming };
            }
          },
        });
      }
    }
    if (heads.length >= 2) {
      options.push({
        actor: "livesync",
        name: "LiveSyncMergesAConflict",
        run: async () => {
          const [a, b] = db.leaves();
          db.add([a.id, b.id], db.merge(a.id, b.id));
        },
      });
    }
    return options;
  }

  const allowed = new Set<string>([
    "",
    ...linesOf(c.initialText),
    ...surface.structure,
    ...[...c.appLines, ...c.obsidianLines, ...c.desktopLines].map(
      surface.render,
    ),
  ]);
  const everyLine = [...c.appLines, ...c.obsidianLines, ...c.desktopLines];
  const initialLines = linesOf(c.initialText).filter(
    (line) => line.trim() !== "",
  );

  function siblings(): string[] {
    const pattern = new RegExp(`^${surface.stem} \\(\\d+\\)\\.md$|^${surface.stem}\\.md$`);
    return sim.saf
      .paths()
      .filter((path) => path.startsWith(`${surface.folder}/`))
      .map((path) => path.slice(surface.folder.length + 1))
      .filter((name) => pattern.test(name));
  }

  function check(final: boolean, step: number): Violation | null {
    const fail = (invariant: string, detail: string): Violation => ({
      invariant,
      detail,
      step,
    });
    const names = siblings();
    if (names.length > 1) {
      return fail("NoDuplicateNote", names.join(", "));
    }
    const file = read();
    const fileLines = file == null ? [] : linesOf(file);
    const heads = db.leaves();
    for (const line of acked) {
      const inFile = has(file, line);
      const inHead =
        c.livesync &&
        heads.some((head) => linesOf(head.text).includes(surface.render(line)));
      if (!inFile && (final || !inHead)) {
        return fail("NoAcknowledgedLineLost", line);
      }
    }
    for (const line of deleted) {
      if (has(file, line)) {
        return fail("NoDeletedLineBack", line);
      }
    }
    if (initialPresent && file != null) {
      const missing = initialLines.find((line) => !fileLines.includes(line));
      if (missing != null) {
        return fail("NoUntouchedLineChanged", `lost "${missing}"`);
      }
    }
    for (const line of everyLine) {
      const count = fileLines.filter(
        (each) => each === surface.render(line),
      ).length;
      if (count > 1) {
        return fail("NoDuplicateLine", `${line} appears ${count} times`);
      }
    }
    if (final) {
      const foreign = fileLines.find((line) => !allowed.has(line));
      if (foreign != null) {
        return fail("NoUntouchedLineChanged", `foreign line "${foreign}"`);
      }
    }
    return null;
  }

  function choose(options: Option[], at: number): Option | null {
    if (script != null) {
      if (at < script.length) {
        const found = options.find((option) => option.name === script[at]);
        if (found == null) {
          throw new Error(
            `step ${at + 1} "${script[at]}" is not enabled; enabled: ${options.map((option) => option.name).join(", ")}`,
          );
        }
        return found;
      }
      return options.find((option) => option.actor !== "kill") ?? null;
    }
    const killing = options.find((option) => option.actor === "kill");
    if (killing != null && rng.chance(c.killRate)) {
      return killing;
    }
    const inside = options.filter((option) => option.actor === "app");
    const outside = options.filter(
      (option) => option.actor !== "app" && option.actor !== "kill",
    );
    if (inside.length > 0 && (outside.length === 0 || !rng.chance(c.outsideRate))) {
      return rng.pick(inside);
    }
    return rng.pick(outside.length > 0 ? outside : options);
  }

  let violation: Violation | null = null;
  try {
    for (let at = 0; ; at += 1) {
      const options = [
        ...appOptions(),
        ...obsidianOptions(),
        ...desktopOptions(),
        ...livesyncOptions(),
      ];
      if (options.length === 0) {
        violation = check(true, at);
        break;
      }
      if (at >= c.maxSteps) {
        throw new Error(`seed ${c.seed} ran past ${c.maxSteps} steps`);
      }
      const option = choose(options, at)!;
      trace.push(option.name);
      await option.run();
      if (app.turn == null) {
        violation = check(false, at + 1);
        if (violation != null) {
          break;
        }
      }
    }
  } finally {
    sim.setGate(null);
    resetLane();
  }
  return {
    seed: c.seed,
    trace,
    violation,
    text: read(),
    files: sim.saf.paths(),
  };
}

export function describeRun(result: SimResult): string {
  const steps = result.trace.map((name, index) => `  ${index + 1}. ${name}`);
  const head =
    result.violation == null
      ? `seed ${result.seed}: no violation`
      : `seed ${result.seed}: ${result.violation.invariant} (${result.violation.detail}) at step ${result.violation.step}`;
  return [head, ...steps].join("\n");
}

export function createSimulator(adapter: VaultWriter) {
  async function simulate(
    config: SimConfig,
    script?: readonly string[],
  ): Promise<SimResult> {
    return run(adapter, config, script);
  }

  async function findSeed(
    config: Omit<SimConfig, "seed">,
    seeds: Iterable<number>,
    wanted: (result: SimResult) => boolean = (result) =>
      result.violation != null,
  ): Promise<SimResult | null> {
    for (const seed of seeds) {
      const result = await simulate({ ...config, seed });
      if (wanted(result)) {
        return result;
      }
    }
    return null;
  }

  return { simulate, findSeed };
}
