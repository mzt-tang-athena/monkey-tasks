import { Platform } from "react-native";

const on =
  process.env.EXPO_PUBLIC_TASK_DB_PROBE === "1" && Platform.OS !== "web";

function timed<T>(run: () => T): [T, string] {
  const start = performance.now();
  const result = run();
  return [result, (performance.now() - start).toFixed(1)];
}

// Times the task database for the cold-start script. Only a build made with
// EXPO_PUBLIC_TASK_DB_PROBE=1 runs it, and only then does the driver load.
// The screen reads all rows first, so its read-all is cold. The headless
// task reads one row first, so its one is cold: the read a press needs.
export async function probeTaskDb(where: "screen" | "headless"): Promise<void> {
  if (!on) {
    return;
  }
  try {
    if (where === "screen") {
      await new Promise((resolve) => setTimeout(resolve, 4000));
    }
    const loadStart = performance.now();
    const { openTaskDb } = await import("@/lib/task-db/open");
    const { createTaskRepository } = await import("./db-repository");
    const load = (performance.now() - loadStart).toFixed(1);
    const [db, open] = timed(openTaskDb);
    const [ids, idsMs] = timed(() =>
      db.all<{ id: string }>("SELECT id FROM tasks"),
    );
    const repo = createTaskRepository(db);
    const readOne = () => (ids[0] == null ? null : repo.task(ids[0].id));
    const readAll = () => repo.tasks();
    const fields =
      where === "headless"
        ? (([one, oneMs], [all, allMs]) => ({ one, oneMs, all, allMs }))(
            timed(readOne),
            timed(readAll),
          )
        : (([all, allMs], [one, oneMs]) => ({ one, oneMs, all, allMs }))(
            timed(readAll),
            timed(readOne),
          );
    console.log(
      `task-db-probe where=${where} load=${load} open=${open} ids=${idsMs} ` +
        `one=${fields.oneMs} read-all=${fields.allMs} ` +
        `rows=${fields.all.length} first=${fields.one?.id ?? "none"}`,
    );
  } catch (error) {
    console.log(`task-db-probe where=${where} failed=${String(error)}`);
  }
}
