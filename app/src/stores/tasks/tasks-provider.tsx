import * as React from "react";
import {
  QueryClientContext,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { makeQueryClient } from "@/lib/react-query";
import { onTaskDbPull } from "@/lib/task-db/open";
import type { BrokenList, ListItem, TaskItem } from "@/types/task";
import { tasksKey, tasksQueryOptions } from "./query";
import { syncReminders, useReminderSync } from "./reminder-sync";
import { onTaskPress, openTaskStore } from "./open-store";
import { TaskStoreContext } from "./store-context";
import type { TaskStore } from "./task-store";
import { messageOf } from "./mutations/use-vault-mutation";
import {
  StoreMetaContext,
  TaskListContext,
  type StoreMeta,
  type StoreStatus,
} from "./task-state";

/**
 * The one task store both tabs consume. Every read and write goes
 * through the task database (ADR 20261214-tasks-live-in-sqlite).
 *
 * The list lives in the query cache. The read hydrates it. Each write
 * is a mutation hook under `mutations/`, which a screen calls directly:
 * it changes its rows in the same frame as the tap and writes the rows
 * behind it. The database is read on boot, on refresh, when the app
 * returns to the foreground, after a sync pull brings rows, and after
 * a press runs outside the screen. Never after a write. See ADR 0017.
 *
 * The first frame draws the rows the database already holds, when it
 * opens without waiting (ADR 20261126-a-cached-first-frame).
 */

/** The empty list, shared so a store with no rows keeps one identity. */
const NO_TASKS: TaskItem[] = [];

/** The empty list-note set, shared for the same reason. */
const NO_LISTS: ListItem[] = [];

/** The empty broken-note set, shared for the same reason. */
const NO_BROKEN: BrokenList[] = [];

export function TasksProvider({
  children,
  store,
}: {
  children: React.ReactNode;
  /** A test passes its own store. The app uses the runtime's one. */
  store?: TaskStore;
}) {
  // The app mounts one client above the store; a tree that mounts the
  // store on its own (a test, a preview) gets one of its own rather
  // than reading rows from a client nobody provided.
  const inherited = React.useContext(QueryClientContext);
  if (inherited != null) {
    return <TaskStore_ store={store}>{children}</TaskStore_>;
  }
  return <OwnedTaskStore store={store}>{children}</OwnedTaskStore>;
}

function OwnedTaskStore({
  children,
  store,
}: {
  children: React.ReactNode;
  store?: TaskStore;
}) {
  const [client] = React.useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      <TaskStore_ store={store}>{children}</TaskStore_>
    </QueryClientProvider>
  );
}

function TaskStore_({
  children,
  store: given,
}: {
  children: React.ReactNode;
  store?: TaskStore;
}) {
  const client = useQueryClient();
  const store = React.useMemo(() => given ?? openTaskStore(), [given]);

  const [first] = React.useState(() => {
    const rows = store.peek();
    if (rows != null && client.getQueryData(tasksKey()) === undefined) {
      client.setQueryData(tasksKey(), rows);
      return rows;
    }
    return null;
  });

  const tasksRead = useQuery(tasksQueryOptions(store, client));

  // A read from the database rebuilds every alarm. A write moves only
  // its own task's alarms.
  useReminderSync();

  React.useEffect(() => {
    if (first != null) {
      void syncReminders(first.tasks);
    }
  }, [first]);

  // Rows arrive from the server, and a press runs outside the screen's
  // write queue. Neither goes through a mutation, so each asks for a
  // read, which waits for the writes still pending.
  React.useEffect(() => {
    const read = () => {
      void client.refetchQueries({ queryKey: tasksKey(), exact: true });
    };
    const stopPull = onTaskDbPull(read);
    const stopPress = onTaskPress(read);
    return () => {
      stopPull();
      stopPress();
    };
  }, [client]);

  const tasks = tasksRead.data?.tasks ?? NO_TASKS;
  const lists = tasksRead.data?.lists ?? NO_LISTS;
  const broken = tasksRead.data?.broken ?? NO_BROKEN;

  const status: StoreStatus = tasksRead.isError
    ? "error"
    : tasksRead.isPending
      ? "loading"
      : "ready";

  const readError =
    tasksRead.error == null
      ? null
      : `task database: ${messageOf(tasksRead.error)}`;

  const listNames = React.useMemo(
    () => lists.map((item) => item.name),
    [lists],
  );

  const meta = React.useMemo<StoreMeta>(
    () => ({
      status,
      readError,
      lists: listNames,
      listNotes: lists,
      brokenLists: broken,
    }),
    [status, readError, listNames, lists, broken],
  );

  return (
    <TaskStoreContext.Provider value={store}>
      <TaskListContext.Provider value={tasks}>
        <StoreMetaContext.Provider value={meta}>{children}</StoreMetaContext.Provider>
      </TaskListContext.Provider>
    </TaskStoreContext.Provider>
  );
}
