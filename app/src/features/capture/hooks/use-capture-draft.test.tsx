import * as React from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { targetLabel } from "@/features/capture/lib/chip-labels";
import {
  dropDraft,
  keepDraft,
  keptDrafts,
  type CaptureKind,
} from "@/lib/drafts/draft-file";
import { SendsProvider } from "@/features/capture/sends-provider";
import { startReturn } from "@/lib/drafts/returning";
import { recordUnsaved } from "@/testing/unsaved";
import type { CaptureTarget, ParsedCapture } from "@/types/task";
import { useCaptureDraft } from "./use-capture-draft";

// The hook's contract: the draft and its send lifecycle, with no
// view attached. A successful send clears the draft, a failed one
// keeps it and reports the message.

let targets: CaptureTarget[] = [];
let defaultTargetIndex = 0;
let onSend: (
  parsed: ParsedCapture,
  target: CaptureTarget,
  dueDay: string | undefined,
  references: string[],
) => void | Promise<void> = () => undefined;

vi.mock("@/stores/tasks/mutations/use-capture-task", () => ({
  useCaptureTask:
    () =>
    (...sent: Parameters<typeof onSend>) =>
      onSend(...sent),
}));
vi.mock("expo-router", async () => (await import("@/testing/fake-router")).fakeExpoRouter);
vi.mock("@/stores/inbox-notes/mutations/use-create-note", () => ({
  useCreateNote: () => vi.fn(),
}));

let unsaved: ReturnType<typeof recordUnsaved>;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <unsaved.wrapper>
    <SendsProvider>{children}</SendsProvider>
  </unsaved.wrapper>
);

function mount() {
  return renderHook(() => useCaptureDraft({ kind: "capture-lists", targets, defaultTargetIndex }), {
    wrapper,
  });
}

beforeEach(() => {
  unsaved = recordUnsaved();
  defaultTargetIndex = 0;
  targets = [{ kind: "main" }, { kind: "list", name: "Work" }];
  onSend = () => undefined;
});

describe("useCaptureDraft", () => {
  it("clears the draft after a successful send", async () => {
    const sent: {
      parsed: ParsedCapture;
      target: CaptureTarget;
      references: string[];
    }[] = [];
    onSend = (parsed, target, _dueDay, references) => {
      sent.push({ parsed, target, references });
    };
    const { result } = mount();

    await act(async () => {
      result.current.setText("Buy milk");
    });
    await act(async () => {
      result.current.send();
      await Promise.resolve();
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].parsed.name).toBe("Buy milk");
    expect(sent[0].target).toEqual({ kind: "main" });
    expect(sent[0].references).toEqual([]);
    expect(result.current.text).toBe("");
    expect(unsaved.shown()).toBeNull();
    expect(result.current.sending).toBe(false);
  });

  it("keeps the draft and reports the message after a rejected send", async () => {
    onSend = async () => {
      throw new Error("the vault is read only");
    };
    const { result } = mount();

    await act(async () => {
      result.current.setText("Buy milk");
      result.current.addReference("oatmeal");
    });
    await act(async () => {
      result.current.send();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.text).toBe("Buy milk");
    expect(result.current.references).toEqual(["oatmeal"]);
    expect(unsaved.shown()).toMatchObject({
      message: "Buy milk is not saved.",
      reason: "the vault is read only",
    });
    expect(result.current.sending).toBe(false);

    await act(async () => {
      result.current.open();
    });
    expect(result.current.text).toBe("Buy milk");
    expect(unsaved.shown()).not.toBeNull();
  });

  it("retries to the list it was sent to, after the screen's list changed", async () => {
    const sent: CaptureTarget[] = [];
    onSend = async (_parsed, target) => {
      sent.push(target);
      if (sent.length === 1) {
        throw new Error("the vault is read only");
      }
    };
    const { result, rerender } = mount();
    await act(async () => result.current.setText("Buy milk"));
    await act(async () => result.current.send());
    defaultTargetIndex = 1;
    rerender();
    await act(async () => unsaved.press("Retry"));

    expect(sent).toEqual([{ kind: "main" }, { kind: "main" }]);
  });

  it("writes once when Retry is pressed twice", async () => {
    const gate = Promise.withResolvers<void>();
    const write = vi.fn().mockRejectedValueOnce(new Error("no space")).mockReturnValue(gate.promise);
    onSend = write;
    const { result } = mount();
    await act(async () => result.current.setText("Buy milk"));
    await act(async () => result.current.send());
    const [retry] = unsaved.shown()!.actions;
    await act(async () => {
      retry.onPress();
      retry.onPress();
    });

    expect(write).toHaveBeenCalledTimes(2);
    expect(unsaved.shown()).toBeNull();
    await act(async () => gate.resolve());
    expect(keptDrafts()).toEqual([]);
  });

  it("links a reference once, and takes it off", async () => {
    const { result } = mount();
    await act(async () => result.current.addReference("oatmeal"));
    await act(async () => result.current.addReference("oatmeal"));
    expect(result.current.references).toEqual(["oatmeal"]);

    await act(async () => result.current.removeReference("oatmeal"));
    expect(result.current.references).toEqual([]);
  });

  it("wraps the target when cycling", async () => {
    const { result } = mount();
    expect(result.current.target).toEqual({ kind: "main" });

    await act(async () => {
      result.current.cycleTarget();
    });
    expect(result.current.target).toEqual({ kind: "list", name: "Work" });

    await act(async () => {
      result.current.cycleTarget();
    });
    expect(result.current.target).toEqual({ kind: "main" });
  });

  it("resets the target when the default index changes", async () => {
    targets = [
      { kind: "main" },
      { kind: "list", name: "Work" },
      { kind: "list", name: "Home" },
    ];
    const { result, rerender } = mount();
    expect(result.current.target).toEqual({ kind: "main" });

    // Cycle away from the default: Home, two steps on.
    await act(async () => {
      result.current.open();
      result.current.cycleTarget();
    });
    await act(async () => {
      result.current.cycleTarget();
    });
    expect(result.current.target).toEqual({ kind: "list", name: "Home" });

    defaultTargetIndex = 1;
    rerender();
    await act(async () => {
      result.current.putAway();
      result.current.open();
    });
    expect(result.current.target).toEqual({ kind: "list", name: "Work" });
  });

  it("does not allow a send while blank or already sending", async () => {
    const gate = Promise.withResolvers<void>();
    onSend = () => gate.promise;
    const { result } = mount();

    expect(result.current.canSend).toBe(false);

    await act(async () => {
      result.current.setText("Buy milk");
    });
    expect(result.current.canSend).toBe(true);

    await act(async () => {
      result.current.send();
    });
    expect(result.current.sending).toBe(true);
    expect(result.current.canSend).toBe(false);

    await act(async () => {
      gate.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.sending).toBe(false);
  });
});

const today: CaptureTarget = { kind: "today" };
const main: CaptureTarget = { kind: "main" };
const board: CaptureTarget = { kind: "board" };
const work: CaptureTarget = { kind: "list", name: "Work" };
const focus: CaptureTarget = { kind: "list", name: "Focus" };
const gone: CaptureTarget = { kind: "list", name: "Gone" };

type Screen = { kind: CaptureKind; offered: CaptureTarget[]; plannerDays: (string | undefined)[] };

const screens: Screen[] = [
  { kind: "capture-lists", offered: [today, board, main, work], plannerDays: [undefined] },
  { kind: "capture-lists", offered: [main, work, focus], plannerDays: [undefined] },
  { kind: "capture-lists", offered: [today, main], plannerDays: [undefined] },
  {
    kind: "capture-planner",
    offered: [focus, main],
    plannerDays: ["2026-10-26", "2026-10-27", "2026-12-30"],
  },
];

const typedOn = "2026-10-26";

function everyDraft() {
  return screens.flatMap(({ kind, offered, plannerDays }) =>
    plannerDays.flatMap((plannerDay) =>
      offered.flatMap((screen, defaultIndex) =>
        [null, today, main, board, work, focus, gone].flatMap((kept) =>
          [typedOn, "2026-10-27"].flatMap((now) =>
            (["open", "closed"] as const).map((place) => ({
              kind,
              offered,
              screenDay: screen === today ? now : plannerDay,
              onToday: screen === today,
              defaultIndex,
              kept,
              now,
              place,
            })),
          ),
        ),
      ),
    ),
  );
}

describe("where a kept capture goes", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves to the list on the pill, on its screen's day, for every draft", async () => {
    const drafts = everyDraft();
    expect(drafts.length).toBeGreaterThan(300);
    const covers = (screen: CaptureTarget, kept: CaptureTarget) =>
      drafts.some((each) => each.offered[each.defaultIndex] === screen && each.kept === kept);
    expect(covers(today, work)).toBe(true);
    expect(covers(main, today)).toBe(true);
    for (const each of drafts) {
      vi.setSystemTime(`${each.now}T09:00:00`);
      keepDraft({
        kind: each.kind,
        id: 1,
        place: each.place,
        fields: { text: "Buy milk", references: [], target: each.kept, day: typedOn },
      });
      startReturn();
      const saved: [CaptureTarget, string | undefined][] = [];
      onSend = (_parsed, target, dueDay) => {
        saved.push([target, dueDay]);
      };
      const { result, unmount } = renderHook(
        () =>
          useCaptureDraft({
            kind: each.kind,
            targets: each.offered,
            defaultTargetIndex: each.defaultIndex,
            dueDay: each.screenDay,
          }),
        { wrapper },
      );
      if (each.place === "closed") {
        await act(async () => result.current.open());
      }
      const pill = targetLabel(result.current.target);
      await act(async () => result.current.send());

      const keptLabel = each.kept == null ? null : targetLabel(each.kept);
      const offers = each.offered.map(targetLabel);
      const expected =
        keptLabel != null && offers.includes(keptLabel) ? keptLabel : offers[each.defaultIndex];
      const onPlanner = each.kind === "capture-planner" ? each.screenDay : undefined;
      const day = each.onToday || pill === "Today" ? each.now : onPlanner;
      expect({ each, pill }).toEqual({ each, pill: expected });
      expect({ each, saved: saved.map(([target, due]) => [targetLabel(target), due]) }).toEqual({
        each,
        saved: [[pill, day]],
      });
      unmount();
      keptDrafts().forEach(dropDraft);
    }
  });

  describe("sent the day before its Retry", () => {
    const sent: [string | undefined, string | undefined][] = [];
    const failOnMonday = async (text: string, target: CaptureTarget) => {
      sent.length = 0;
      onSend = async (parsed, _target, dueDay) => {
        sent.push([parsed.due, dueDay]);
        if (sent.length === 1) {
          throw new Error("no space");
        }
      };
      targets = [target];
      vi.setSystemTime("2026-10-26T23:50:00");
      const view = mount();
      await act(async () => view.result.current.setText(text));
      await act(async () => view.result.current.send());
      return view;
    };

    it.each([
      ["a typed tomorrow", "Buy milk tomorrow", main, ["2026-10-27", undefined]],
      ["the Today list", "Buy milk", today, [undefined, "2026-10-26"]],
    ] as const)("keeps %s on the day it meant, after a restart", async (_what, text, to, day) => {
      const { unmount } = await failOnMonday(text, to);
      unmount();
      vi.setSystemTime("2026-10-27T08:00:00");
      mount();
      await act(async () => unsaved.press("Retry"));

      expect(sent).toEqual([day, day]);
    });

    it("dates newer text by the day that text is sent", async () => {
      const { result } = await failOnMonday("Buy milk tomorrow", main);
      vi.setSystemTime("2026-10-27T08:00:00");
      await act(async () => result.current.open());
      await act(async () => result.current.setText("Buy oat milk tomorrow"));
      await act(async () => result.current.send());

      expect(sent.at(-1)).toEqual(["2026-10-28", undefined]);
      expect(unsaved.shown()?.message).toBe("Buy milk tomorrow is not saved.");
    });
  });

  it("stays the pick for the next capture after a restart", async () => {
    keepDraft({
      kind: "capture-lists",
      id: 1,
      place: "open",
      fields: { text: "Buy milk", references: [], target: work, day: null },
    });
    startReturn();
    targets = [today, main, work];
    const { result } = mount();
    await act(async () => result.current.send());
    await act(async () => result.current.open());

    expect(result.current.text).toBe("");
    expect(result.current.target).toEqual(work);
  });

  it("keeps a pick on its list when a new list lands before it", async () => {
    targets = [main, work];
    const { result, rerender } = mount();
    await act(async () => result.current.cycleTarget());
    await act(async () => result.current.putAway());
    targets = [main, focus, work];
    rerender();
    await act(async () => result.current.open());

    expect(result.current.target).toEqual(work);
  });

  it("gives way to the list of an older draft that Add shows", async () => {
    keepDraft({
      kind: "capture-lists",
      id: 7,
      place: "closed",
      fields: { text: "Buy milk", references: [], target: focus, day: null },
    });
    targets = [main, work, focus];
    const { result } = mount();
    await act(async () => result.current.cycleTarget());
    expect(result.current.target).toEqual(work);
    await act(async () => result.current.putAway());
    await act(async () => result.current.open());

    expect(result.current.text).toBe("Buy milk");
    expect(result.current.target).toEqual(focus);
  });

  it("waits for a list the first read has not found yet", async () => {
    keepDraft({
      kind: "capture-lists",
      id: 1,
      place: "open",
      fields: { text: "Buy milk", references: [], target: work, day: null },
    });
    startReturn();
    targets = [main];
    const { result, rerender } = mount();
    expect(result.current.target).toEqual(main);
    await act(async () => result.current.setText("Buy oat milk"));

    targets = [main, work];
    rerender();

    expect(result.current.target).toEqual(work);
  });

  it("comes back on the Planner day that Add opened it on last", async () => {
    const onDay = (dueDay: string) =>
      renderHook(
        () =>
          useCaptureDraft({
            kind: "capture-planner",
            targets: [focus, main],
            defaultTargetIndex: 1,
            dueDay,
          }),
        { wrapper },
      );
    const wednesday = onDay("2026-10-28");
    await act(async () => wednesday.result.current.setText("Buy milk"));
    await act(async () => wednesday.result.current.putAway());
    wednesday.unmount();
    const thursday = onDay("2026-10-29");
    await act(async () => thursday.result.current.open());

    expect(startReturn()?.fields).toMatchObject({ text: "Buy milk", day: "2026-10-29" });
  });
});

describe("a capture's references", () => {
  it("carries the attached names to the send and once each", async () => {
    const sent: string[][] = [];
    onSend = (_parsed, _target, _dueDay, references) => {
      sent.push(references);
    };
    const { result } = mount();

    await act(async () => {
      result.current.setText("Buy oats");
      result.current.addReference("oatmeal");
      result.current.addReference("oatmeal");
      result.current.addReference("miso-soup");
    });
    expect(result.current.references).toEqual(["oatmeal", "miso-soup"]);

    await act(async () => {
      result.current.send();
      await Promise.resolve();
    });

    expect(sent).toEqual([["oatmeal", "miso-soup"]]);
    expect(result.current.references).toEqual([]);
  });

  it("keeps two failed sends apart when only their references differ", async () => {
    const sent: string[][] = [];
    onSend = async (_parsed, _target, _dueDay, references) => {
      sent.push(references);
      if (sent.length <= 2) {
        throw new Error("no space");
      }
    };
    const { result } = mount();
    await act(async () => result.current.setText("Read this"));
    await act(async () => result.current.addReference("oatmeal"));
    await act(async () => result.current.send());
    await act(async () => result.current.removeReference("oatmeal"));
    await act(async () => result.current.addReference("rice"));
    await act(async () => result.current.send());
    await act(async () => unsaved.press("Retry"));
    await act(async () => unsaved.press("Retry"));

    expect(sent.slice(2).sort()).toEqual([["oatmeal"], ["rice"]]);
    expect(unsaved.shown()).toBeNull();
  });

  it("takes a name off again", async () => {
    const { result } = mount();

    await act(async () => {
      result.current.addReference("oatmeal");
      result.current.addReference("miso-soup");
      result.current.removeReference("oatmeal");
    });

    expect(result.current.references).toEqual(["miso-soup"]);
  });
});
