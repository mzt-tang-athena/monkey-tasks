import * as React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, vi } from "vitest";
import { useToday } from "@/hooks/use-today";
import { useJournalWriting } from "@/features/journal/hooks/use-journal-writing";
import { dailyPath } from "@/lib/journal/daily-note";
import { journalPage } from "@/lib/journal/format";
import { drawWaiting, type FoodCheck } from "@/lib/journal/writing";
import { resetLane } from "@/lib/vault/lane";
import { useJournalNote, useRefreshJournal } from "@/stores/journal/use-journal-note";
import { isoOf } from "@/utils/dates";
import { boot, bootFromDisk, device, kill, type Notes } from "@/lib/vault/killable-device";

const noFood: FoodCheck = () => false;

export type JournalApp = Awaited<ReturnType<typeof openJournal>>;

export async function openJournal(isFood: FoodCheck = noFood) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, unmount, rerender } = renderHook(
    () => {
      const today = isoOf(useToday());
      const writing = useJournalWriting(today, isFood);
      const { day, follow, waiting } = writing;
      const read = useJournalNote(day);
      const page = React.useMemo(() => journalPage(day, read.text), [day, read.text]);
      React.useEffect(() => {
        follow(page.blocks);
      }, [follow, page.blocks]);
      const shown = React.useMemo(
        () => drawWaiting(page, read.text, waiting, isFood),
        [page, read.text, waiting],
      );
      return { writing, read, page: shown, pullToRefresh: useRefreshJournal() };
    },
    { wrapper },
  );
  const { memory } = device;
  const app = {
    writing: () => result.current.writing,
    page: () => result.current.page,
    drawn: () =>
      result.current.page.blocks.map((block) =>
        [block.time, ...block.entries.map((entry) => entry.text)].join(" / "),
      ),
    note: (day: string) => memory.hooks.read(dailyPath(day)) ?? "",
    outside: (day: string, text: string) => memory.hooks.write(dailyPath(day), text),
    refresh: () => app.step(() => void result.current.pullToRefresh()),
    resume: () =>
      app.step(() => {
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      }),
    nextReads: (...answers: (string | Error)[]) => {
      const vault = device.vault!;
      const read = vault.read;
      vault.read = async (...args) => {
        const answer = answers.shift() ?? (await read(...args));
        if (answer instanceof Error) {
          throw answer;
        }
        return answer;
      };
    },
    failWrites: (day: string, times = 1) => {
      for (let count = 0; count < times; count += 1) {
        memory.hooks.failNext("write", `${day}.md`);
      }
    },
    failSilentlyAfterLanding: (times = 1) => {
      const vault = device.vault!;
      const write = vault.write;
      let left = times;
      vault.write = async (...args) => {
        await write(...args);
        if (left > 0) {
          left -= 1;
          throw new Error("answered late");
        }
      };
    },
    dieAfterLanding: () => {
      const vault = device.vault!;
      const write = vault.write;
      vault.write = async (...args) => {
        await write(...args);
        kill();
        throw new Error("killed");
      };
    },
    failReads: (times: number) => {
      const vault = device.vault!;
      const read = vault.read;
      let left = times;
      vault.read = async (...args) => {
        if (left > 0) {
          left -= 1;
          throw new Error("no answer");
        }
        return read(...args);
      };
      return () => {
        left = 0;
      };
    },
    holdWrites: () => {
      const vault = device.vault!;
      const write = vault.write;
      const started: ((outcome: "lands" | "fails") => void)[] = [];
      vault.write = (...args) =>
        new Promise((resolve, reject) => {
          started.push((outcome) => {
            if (outcome === "fails") {
              reject(new Error("disk full"));
            } else {
              write(...args).then(resolve, reject);
            }
          });
        });
      return {
        waiting: () => started.length,
        next: async (outcome: "lands" | "fails") => {
          await waitFor(() => expect(started.length).toBeGreaterThan(0));
          await act(async () => started.shift()?.(outcome));
        },
        release: async () => {
          vault.write = write;
          await act(async () => started.splice(0).forEach((end) => end("lands")));
        },
      };
    },
    act: (step: () => void) => act(async () => step()),
    settle: () =>
      waitFor(async () => {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(client.isMutating()).toBe(0);
        expect(client.isFetching()).toBe(0);
      }),
    step: async (step: () => void) => {
      await app.act(step);
      await app.settle();
    },
    openFolder: async (root: string) => {
      device.root = root;
      await app.step(() => rerender());
    },
    rerender: () => rerender(),
    unmount,
  };
  return app;
}

export async function startApp(notes: Notes, isFood?: FoodCheck) {
  boot(notes);
  resetLane();
  const app = await openJournal(isFood);
  await app.settle();
  return app;
}

export type Restart = {
  change?: (notes: Notes) => Notes;
  at?: string;
  failedWrites?: string[];
  failedReads?: string[];
  isFood?: FoodCheck;
};

export async function restartApp(
  app: JournalApp,
  { change, at, failedWrites = [], failedReads = [], isFood }: Restart = {},
) {
  kill();
  await app.settle();
  app.unmount();
  bootFromDisk(change);
  for (const day of failedWrites) {
    device.memory.hooks.failNext("write", `${day}.md`);
  }
  for (const day of failedReads) {
    device.memory.hooks.failNext("read", `${day}.md`);
  }
  resetLane();
  if (at != null) {
    vi.setSystemTime(new Date(at));
  }
  const next = await openJournal(isFood);
  await next.settle();
  return next;
}
