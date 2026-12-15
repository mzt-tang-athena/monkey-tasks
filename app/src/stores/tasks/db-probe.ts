const on = process.env.EXPO_PUBLIC_TASK_DB_PROBE === "1";

function timed<T>(run: () => T): [T, string] {
  const start = performance.now();
  const result = run();
  return [result, (performance.now() - start).toFixed(1)];
}

/**
 * Times the task database for the measure script. A build made with
 * `EXPO_PUBLIC_TASK_DB_PROBE=1` opens the database, reads every row
 * and reads one, and logs one line with the milliseconds each step
 * took. A release APK has no flag, so this does nothing and the driver
 * never loads. Expo inlines the variable at build time, so it must be
 * read by its full name.
 *
 * `where` says who asked: the root screen, or the headless task that a
 * reminder button starts. The screen waits four seconds, so the rows
 * the cold start measures are on screen first. Then it reads every row
 * first, so its `read-all` is cold. The headless task reads one row
 * first, so its `one` is cold, and that is the read a press needs.
 */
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
