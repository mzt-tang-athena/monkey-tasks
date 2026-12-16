import type { Db } from "@monkey-tasks/schemas";
import type { Press } from "@/lib/alerts/actions";
import type { FaultPoint } from "@/stores/tasks/db-store";
import { captureDraft } from "@/stores/tasks/capture-draft";
import type { TaskStore } from "@/stores/tasks/task-store";
import type { TaskItem } from "@/types/task";

export type DbOp = {
  seeds: string[];
  prepare?: (store: TaskStore, db: Db) => Promise<void>;
  run: (store: TaskStore, db: Db) => Promise<unknown>;
  points: FaultPoint[];
};

export const AT = new Date(2026, 9, 26, 19, 5);

async function named(store: TaskStore, name: string): Promise<TaskItem> {
  const found = (await store.load()).tasks.find((task) => task.name === name);
  if (found == null) {
    throw new Error(`no task named ${name}`);
  }
  return found;
}

export type PressCase = { name: string; action: Press["action"] };

export const pressCases = {
  pressDone: { name: "Supplements", action: { kind: "done" } },
  pressDrop: { name: "Supplements", action: { kind: "drop" } },
  pressReschedule: {
    name: "Pay water bill",
    action: { kind: "reschedule", target: "2026-10-30T09:00" },
  },
} satisfies Record<string, PressCase>;

export const pressFor = (taskId: string, { action }: PressCase): Press => ({
  taskId,
  action,
  name: "x",
  at: AT.getTime(),
});

async function pressed(store: TaskStore, which: PressCase) {
  return store.press(pressFor((await named(store, which.name)).id, which));
}

const DEFAULT = ["default"];

export const dbOps: Record<string, DbOp> = {
  tick: {
    seeds: DEFAULT,
    run: async (store) =>
      store.tick((await named(store, "Supplements")).id, {
        to: "done",
        spawn: true,
        at: AT,
      }),
    points: ["after-next", "after-complete", "before-commit"],
  },
  untick: {
    seeds: DEFAULT,
    prepare: async (store) => {
      await store.tick((await named(store, "Supplements")).id, {
        to: "done",
        spawn: true,
        at: AT,
      });
    },
    run: async (store) =>
      store.tick((await named(store, "Supplements")).id, {
        to: "open",
        spawn: false,
        at: AT,
      }),
    points: ["before-commit"],
  },
  patch: {
    seeds: DEFAULT,
    run: async (store) =>
      store.patch((await named(store, "Pay water bill")).id, {
        due: "2026-11-02",
        reminders: ["2026-11-02T09:00"],
      }),
    points: ["before-commit"],
  },
  kindChange: {
    seeds: DEFAULT,
    prepare: async (store) => {
      await store.tick((await named(store, "Supplements")).id, {
        to: "done",
        spawn: true,
        at: AT,
      });
    },
    run: async (store) =>
      store.patch((await named(store, "Supplements")).id, {
        kind: "[[deeds]]",
        status: "[[dropped]]",
      }),
    points: ["after-row", "before-commit"],
  },
  reorder: {
    seeds: DEFAULT,
    run: async (store) =>
      store.reorder([
        { id: (await named(store, "Pay water bill")).id, order: 1 },
        { id: (await named(store, "Read the meter")).id, order: 2 },
      ]),
    points: ["after-row", "before-commit"],
  },
  create: {
    seeds: DEFAULT,
    run: async (store) =>
      store.create(
        captureDraft({ name: "Water the herbs", due: "2026-10-28" }, { kind: "main" }),
      ),
    points: ["before-commit"],
  },
  placeOccurrence: {
    seeds: ["evergreens"],
    run: async (store) =>
      store.placeOccurrence(
        (await named(store, "Read a novel")).id,
        "2026-10-29",
        "2026-10-26T10:00",
      ),
    points: ["before-commit"],
  },
  saveEdit: {
    seeds: DEFAULT,
    run: async (store) => {
      const item = await named(store, "Pay water bill");
      return store.saveEdit(
        item.id,
        {
          name: "Pay the water bill",
          kind: item.data?.kind,
          due: "2026-11-03",
          recurrence: null,
          list: "Focus",
          reminders: [],
          alertWeight: "quiet",
          body: "",
        },
        item.rev,
      );
    },
    points: ["before-commit"],
  },
  remove: {
    seeds: DEFAULT,
    run: async (store) => store.remove((await named(store, "Pay water bill")).id),
    points: ["before-commit"],
  },
  restore: {
    seeds: DEFAULT,
    prepare: async (store) => {
      await store.remove((await named(store, "Pay water bill")).id);
    },
    run: async (store, db) => {
      const row = db.get<{ id: string; name: string }>(
        "SELECT id, name FROM tasks WHERE name='Pay water bill'",
      );
      return store.restore({
        row: { id: row!.id, rev: "", name: row!.name, body: "", data: null },
        snapshot: { id: row!.id, name: row!.name },
      });
    },
    points: ["before-commit"],
  },
  clearCompleted: {
    seeds: DEFAULT,
    prepare: async (store) => {
      for (const name of ["Pay water bill", "Read the meter"]) {
        await store.tick((await named(store, name)).id, {
          to: "done",
          spawn: false,
          at: AT,
        });
      }
    },
    run: async (store) =>
      store.clearCompleted([
        await named(store, "Pay water bill"),
        await named(store, "Read the meter"),
      ]),
    points: ["after-row", "before-commit"],
  },
  pressDone: {
    seeds: DEFAULT,
    run: (store) => pressed(store, pressCases.pressDone),
    points: ["after-next", "after-complete", "before-commit"],
  },
  pressDrop: {
    seeds: DEFAULT,
    run: (store) => pressed(store, pressCases.pressDrop),
    points: ["after-row", "before-commit"],
  },
  pressReschedule: {
    seeds: DEFAULT,
    run: (store) => pressed(store, pressCases.pressReschedule),
    points: ["before-commit"],
  },
};
