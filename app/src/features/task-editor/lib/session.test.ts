import { describe, expect, it } from "vitest";
import type { TaskEdit, TaskItem } from "@/types/task";
import { draftOf, type SeenTask } from "@/lib/task-edit";
import {
  EMPTY_EDITOR,
  reduce,
  type EditorEvent,
  type EditorState,
  type WriteFailure,
  type WriteJob,
} from "./session";

function draft(overrides: Partial<TaskEdit> = {}): TaskEdit {
  return {
    name: "Call Mum",
    kind: "[[tasks]]",
    status: null,
    due: null,
    recurrence: null,
    list: null,
    reminders: [],
    alertWeight: "quiet",
    body: "",
    ...overrides,
  };
}

function note(version: string, overrides: Partial<TaskEdit> = {}): TaskItem {
  const { name, due, list, reminders, alertWeight, body } = draft(overrides);
  return {
    id: "a",
    uri: "a",
    fileName: `${name}.md`,
    name,
    text: `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\nversion: ${version}\n---\n${body}`,
    data: {
      kind: "[[tasks]]",
      created: "2026-10-20",
      "alert weight": alertWeight,
      ...(due == null ? {} : { due }),
      ...(list == null ? {} : { list: `[[${list}]]` }),
      ...(reminders.length === 0 ? {} : { reminders }),
    },
    body,
  };
}

const OPENED = note("file v1");

/** Run events in order and collect every write the editor starts. */
function run(events: EditorEvent[], from: EditorState = EMPTY_EDITOR) {
  let state = from;
  const jobs: WriteJob[] = [];
  for (const event of events) {
    const result = reduce(state, event);
    state = result.state;
    if (result.job != null) {
      jobs.push(result.job.job);
    }
  }
  return { state, jobs };
}

const open: EditorEvent = { type: "open", task: OPENED, expected: {} };
const change = (patch: Partial<TaskEdit>): EditorEvent => ({
  type: "session",
  id: "a",
  event: { type: "change", patch },
});
const written = (
  edit: TaskEdit,
  task: TaskItem,
  expected: Partial<TaskEdit> = {},
): EditorEvent => ({
  type: "session",
  id: "a",
  event: { type: "written", edit, task, expected },
});
const failed = (
  reason: WriteFailure,
  found?: Partial<SeenTask>,
  theirs: Partial<SeenTask> = {},
): EditorEvent => ({
  type: "session",
  id: "a",
  event: {
    type: "failed",
    reason,
    found,
    note: found && note("found", { ...theirs, ...found }),
    at: 1,
  },
});
const retry: EditorEvent = { type: "session", id: "a", event: { type: "retry" } };
const takeTheirs: EditorEvent = { type: "session", id: "a", event: { type: "takeTheirs" } };

describe("the editor's write queue", () => {
  it("writes a change at once, from the note the task opened with", () => {
    const { state, jobs } = run([open, change({ due: "2026-10-27" })]);

    expect(jobs).toEqual([
      { edit: draft({ due: "2026-10-27" }), base: OPENED, expected: {}, taken: [] },
    ]);
    expect(state.sessions.a?.write).toEqual({ kind: "writing" });
  });

  it("writes a change of the alert weight alone", () => {
    const { jobs } = run([open, change({ alertWeight: "harsh" })]);

    expect(jobs).toEqual([
      { edit: draft({ alertWeight: "harsh" }), base: OPENED, expected: {}, taken: [] },
    ]);
  });

  it("starts no write for a change that changes nothing", () => {
    const { jobs } = run([open, change({ due: null, name: "Call Mum" })]);

    expect(jobs).toEqual([]);
  });

  it("holds later changes behind the write in flight and sends only the last", () => {
    const first = draft({ due: "2026-10-27" });
    const v2 = note("file v2", { due: "2026-10-27" });
    const { state, jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      change({ due: "2026-10-28" }),
      change({ alertWeight: "harsh" }),
      written(first, v2),
    ]);

    // Two writes, not three: the queued changes go as one, built on the
    // text the first write left.
    expect(jobs).toEqual([
      { edit: first, base: OPENED, expected: {}, taken: [] },
      {
        edit: draft({ due: "2026-10-28", alertWeight: "harsh" }),
        base: v2,
        expected: { alertWeight: "quiet" },
        taken: [],
      },
    ]);
    expect(state.sessions.a?.write).toEqual({ kind: "writing" });
  });

  it("goes idle and keeps the written note as the next base", () => {
    const edit = draft({ due: "2026-10-27" });
    const v2 = note("file v2", { due: "2026-10-27" });
    const { state, jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      written(edit, v2),
      change({ due: "2026-10-29" }),
    ]);

    expect(jobs[1]).toEqual({
      edit: draft({ due: "2026-10-29" }),
      base: v2,
      expected: {},
      taken: [],
    });
    expect(state.sessions.a?.base).toBe(v2);
  });

  it("shows what another device changed once a write lands", () => {
    const { state } = run([
      open,
      change({ name: "Call Dad" }),
      written(draft({ name: "Call Dad" }), note("v2", { name: "Call Dad", due: "2026-10-27" })),
    ]);

    expect(state.sessions.a?.draft).toEqual(draft({ name: "Call Dad", due: "2026-10-27" }));
  });

  it("still expects the old value of a field changed behind a write", () => {
    const { jobs } = run([
      open,
      change({ name: "Call Dad" }),
      change({ due: "2026-10-30" }),
      written(draft({ name: "Call Dad" }), note("v2", { name: "Call Dad", due: "2026-10-27" })),
    ]);

    expect(jobs[1].edit.due).toBe("2026-10-30");
    expect(jobs[1].expected).toEqual({ due: null });
  });

  it("starts no second write when the queued draft equals the one written", () => {
    const edit = draft({ due: "2026-10-27" });
    const { state, jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      change({ due: "2026-10-28" }),
      change({ due: "2026-10-27" }),
      written(edit, note("file v2", { due: "2026-10-27" })),
    ]);

    expect(jobs).toHaveLength(1);
    expect(state.sessions.a?.write).toEqual({ kind: "idle" });
  });

  it("keeps the new value on screen when a write fails", () => {
    const { state } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("failed"),
    ]);

    expect(state.sessions.a?.draft.due).toBe("2026-10-27");
    expect(state.sessions.a?.write).toEqual({
      kind: "failed",
      reason: "failed",
      found: {},
      at: 1,
    });
  });

  it("retries the current draft and expects what the refusal found", () => {
    const { state, jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("failed"),
      change({ list: "Focus" }),
      failed("changed", { due: "2026-10-30" }),
      retry,
    ]);

    expect(jobs.at(-1)).toMatchObject({
      edit: draft({ due: "2026-10-27", list: "Focus" }),
      base: OPENED,
      expected: { due: "2026-10-30" },
      taken: [],
    });
    expect(state.sessions.a?.write).toEqual({ kind: "writing" });
  });

  it("keeps a clash on screen while the user changes that field and another", () => {
    const clash = [open, change({ due: "2026-10-27" }), failed("changed", { due: "2026-10-30" })];
    const { state, jobs } = run([...clash, change({ due: "2026-10-28" }), change({ list: "Home" })]);

    expect(jobs).toHaveLength(1);
    expect(state.sessions.a?.write).toMatchObject({ found: { due: "2026-10-30" } });
    expect(run([retry], state).jobs[0].edit).toEqual(draft({ due: "2026-10-28", list: "Home" }));
  });

  it.each([
    ["the value of the other device", { due: "2026-10-30" }],
    ["the value from before", { due: null }],
  ])("saves again when the user changes the field to %s", (_what, patch) => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30" }),
      change(patch),
    ]);

    expect(jobs).toHaveLength(2);
    expect(jobs[1].expected).toEqual({});
  });

  it("saves again when the user takes back the last edit while a close waits", () => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { end: "done" }),
      change({ due: null }),
    ]);

    expect(jobs).toHaveLength(2);
    expect(jobs[1].edit).toEqual(draft());
  });

  it("saves again when only one of two clashing fields still differs", () => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("failed"),
      change({ list: "Home" }),
      failed("changed", { due: "2026-10-30", list: "Away" }),
      change({ due: null }),
    ]);

    expect(jobs).toHaveLength(3);
  });

  it("writes the next edit of a field after Use theirs has landed", () => {
    const theirs = note("v2", { due: "2026-10-30" });
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30" }),
      takeTheirs,
      written(draft({ due: "2026-10-27" }), theirs),
      change({ list: "Home" }),
    ]);

    expect(jobs.at(-1)).toEqual({
      edit: draft({ due: "2026-10-30", list: "Home" }),
      base: theirs,
      expected: {},
      taken: [],
    });
  });

  it.each([
    ["Retry", retry],
    ["an edit of another field", change({ list: "Home" })],
  ])("keeps the answer for %s when its save failed for another reason", (_what, next) => {
    const answered = [
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30" }),
      retry,
      failed("failed"),
    ];
    const { jobs } = run([...answered, next]);

    expect(jobs.at(-1)).toMatchObject({
      expected: { due: "2026-10-30" },
      shown: { found: { due: "2026-10-30" } },
    });
  });

  it("expects the kind that the question showed when the user picks one behind the answer", () => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30", kind: "[[quests]]" }),
      takeTheirs,
      change({ kind: "[[deeds]]" }),
      written(draft({ due: "2026-10-27" }), note("v2", { due: "2026-10-30" })),
    ]);

    expect(jobs.at(-1)?.expected).toEqual({ kind: "[[quests]]" });
  });

  it("keeps Reference text of the other device in an edit made behind the write", () => {
    const refs = (...lines: string[]) => ["", "## Reference", "", ...lines, ""].join("\n");
    const mine = draft({ body: refs("[[Gran]]") });
    const running = run([open, change({ body: mine.body }), change({ body: refs("[[Gran]]", "[[Dad]]") })]);
    const landed = note("v2", { body: refs("[[Gran]]", "door code 4411") });

    expect(run([written(mine, landed)], running.state).jobs[0].edit.body).toBe(
      refs("[[Gran]]", "[[Dad]]", "door code 4411"),
    );
  });

  it("leaves the clashing field to the note and still sends the other changes", () => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30" }),
      change({ list: "Home" }),
      takeTheirs,
    ]);

    expect(jobs[1]).toMatchObject({
      edit: draft({ due: "2026-10-27", list: "Home" }),
      base: OPENED,
      expected: { due: "2026-10-30" },
      taken: ["due"],
    });
  });

  it("leaves every change to the note when the task closed", () => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("failed"),
      change({ list: "Home" }),
      failed("changed", { end: "done" }),
      takeTheirs,
    ]);

    expect(jobs.at(-1)?.taken).toEqual(["due", "list"]);
  });

  it("remembers an answer while it asks about another field", () => {
    const answered = [
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30" }),
      change({ list: "Home" }),
      takeTheirs,
      failed("changed", { list: "Away" }, { due: "2026-10-30" }),
      retry,
    ];

    expect(run(answered).jobs.at(-1)).toMatchObject({
      expected: { due: "2026-10-30", list: "Away" },
      taken: ["due"],
    });
  });

  it("keeps every change when the task reopens after Use theirs", () => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { end: "done" }),
      takeTheirs,
      failed("changed", { end: "open" }),
      retry,
    ]);

    expect(jobs.at(-1)).toMatchObject({ expected: { end: "open" }, taken: [] });
  });

  it("does not bring back a field given up before the task closed", () => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30" }),
      change({ list: "Home" }),
      takeTheirs,
      failed("changed", { end: "done" }),
      retry,
    ]);

    expect(jobs.at(-1)?.taken).toEqual(["due"]);
  });

  it("asks afresh about a field that moved after Use theirs", () => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30" }),
      takeTheirs,
      failed("changed", { due: "2026-10-31" }),
      retry,
    ]);

    expect(jobs.at(-1)).toMatchObject({
      edit: draft({ due: "2026-10-27" }),
      expected: { due: "2026-10-31" },
      taken: [],
    });
  });

  it("writes a field that the user changes after Use theirs failed to save", () => {
    const { jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30" }),
      takeTheirs,
      failed("failed"),
      change({ due: "2026-10-28" }),
    ]);

    expect(jobs.at(-1)).toMatchObject({ edit: draft({ due: "2026-10-28" }), taken: [] });
  });

  it("writes a field that the user changes after Use theirs", () => {
    const taking = run([
      open,
      change({ due: "2026-10-27" }),
      failed("changed", { due: "2026-10-30" }),
      takeTheirs,
      change({ due: "2026-10-28" }),
    ]);
    const theirs = note("v2", { due: "2026-10-30" });
    const { state, jobs } = run([written(draft({ due: "2026-10-27" }), theirs)], taking.state);

    expect(jobs[0]).toMatchObject({ edit: draft({ due: "2026-10-28" }), base: theirs, taken: [] });
    expect(state.sessions.a?.draft.due).toBe("2026-10-28");
  });

  it("ignores a retry when nothing failed", () => {
    const { jobs } = run([open, retry]);

    expect(jobs).toEqual([]);
  });
});

describe("the editor's sessions", () => {
  it("keeps a closed task while its write runs, then forgets it", () => {
    const edit = draft({ due: "2026-10-27" });
    const closed = run([open, change({ due: "2026-10-27" }), { type: "close" }]);
    expect(closed.state.openId).toBeNull();
    expect(closed.state.sessions.a).toBeDefined();

    const landed = run([written(edit, note("v2", { due: "2026-10-27" }))], closed.state);
    expect(landed.state.sessions.a).toBeUndefined();
  });

  it("keeps a queued draft when the task closes behind the write in flight", () => {
    // The first write lands after the close. The queued draft still goes
    // next, so a title typed and closed at once is never lost.
    const first = draft({ due: "2026-10-27" });
    const v2 = note("file v2", { due: "2026-10-27" });
    const closed = run([
      open,
      change({ due: "2026-10-27" }),
      change({ name: "Call Mum about Sunday" }),
      { type: "close" },
    ]);
    expect(closed.state.sessions.a).toBeDefined();

    const landed = run([written(first, v2)], closed.state);
    const queued = {
      edit: draft({ due: "2026-10-27", name: "Call Mum about Sunday" }),
      base: v2,
      expected: { name: "Call Mum" },
      taken: [],
    };
    expect(landed.jobs).toEqual([queued]);
    expect(landed.state.sessions.a).toBeDefined();

    // The queued write lands, and the task is then forgotten.
    const done = run([written(queued.edit, note("file v3", queued.edit))], landed.state);
    expect(done.state.sessions.a).toBeUndefined();
  });

  it("forgets an idle task when it closes", () => {
    const { state } = run([open, { type: "close" }]);

    expect(state).toEqual(EMPTY_EDITOR);
  });

  it("keeps a failed task after it closes, and reopens it with its draft", () => {
    const { state } = run([
      open,
      change({ due: "2026-10-27" }),
      failed("failed"),
      { type: "close" },
      { type: "open", task: note("fresh"), expected: {} },
    ]);

    expect(state.openId).toBe("a");
    expect(state.sessions.a?.draft.due).toBe("2026-10-27");
    expect(state.sessions.a?.base).toBe(OPENED);
  });

  it("drops a task and closes it when it shows", () => {
    const { state } = run([open, { type: "drop", id: "a" }]);

    expect(state).toEqual(EMPTY_EDITOR);
  });

  it("ignores a write that lands after its task was dropped", () => {
    const { state, jobs } = run([
      open,
      change({ due: "2026-10-27" }),
      change({ due: "2026-10-28" }),
      { type: "drop", id: "a" },
      written(draftOf(OPENED), note("file v2")),
    ]);

    expect(jobs).toHaveLength(1);
    expect(state).toEqual(EMPTY_EDITOR);
  });
});
