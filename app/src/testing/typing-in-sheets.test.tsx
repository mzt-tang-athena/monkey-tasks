import * as React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BottomBar } from "@/components/bottom-bar/bottom-bar";
import { CelebrationProvider } from "@/components/motion/celebration";
import { ReferencePicker } from "@/components/references/reference-picker";
import { CommandPane } from "@/components/ui/command-pane";
import { OverlayHost } from "@/components/ui/overlay-host";
import { PickerSheet } from "@/components/ui/picker-sheet";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { CaptureDock } from "@/features/capture/components/capture-dock";
import { SendsProvider } from "@/features/capture/sends-provider";
import { NoteDock } from "@/features/inbox-notes/components/note-dock";
import { NewEvergreenSheet } from "@/features/planner/components/new-evergreen-sheet";
import { EditorSheet } from "@/features/task-editor/components/editor-sheet";
import { ListPicker } from "@/features/task-editor/components/list-picker";
import { RepeatPicker } from "@/features/task-editor/components/repeat-picker";
import { keptDrafts } from "@/lib/drafts/draft-file";
import { useProgress } from "@/lib/motion/progress";
import { createMemoryVault } from "@/lib/vault/adapters/memory";
import { androidField } from "./android-text-input";
import { sharedFakeAppFiles } from "./fake-app-files";
import { sheetOn, type Sheet } from "./two-devices";

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  TextInput: (await import("./android-text-input")).AndroidTextInput,
}));

vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("./fake-app-files");
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock("expo-router", () => ({
  router: { navigate: vi.fn(), back: vi.fn() },
  usePathname: () => "/",
  useIsFocused: () => true,
}));

vi.mock("react-native-keyboard-controller", async () => {
  const { useSharedValue } = await import("react-native-reanimated");
  return {
    useReanimatedKeyboardAnimation: () => ({
      height: useSharedValue(0),
      progress: useSharedValue(0),
    }),
    useKeyboardState: () => 0,
  };
});

vi.mock("@/stores/references/use-references", () => ({
  useReferenceNotes: () => ({ notes: [], error: null }),
}));
vi.mock("@/stores/tasks/mutations/use-capture-task", () => ({ useCaptureTask: () => vi.fn() }));
vi.mock("@/stores/inbox-notes/mutations/use-create-note", () => ({ useCreateNote: () => vi.fn() }));

const nothing = () => {};
const today = new Date(2026, 9, 26);

function Task() {
  const progress = useProgress(true, { ms: 220 });
  return (
    <CelebrationProvider>
      <EditorSheet
        open
        progress={progress}
        draft={{
          name: "Walk",
          due: null,
          recurrence: null,
          list: null,
          reminders: [],
          alertWeight: "harsh",
          body: "\nWalk\n",
        }}
        done={false}
        today={today}
        lists={["Main"]}
        write={{ kind: "idle" }}
        onType={nothing}
        onChange={nothing}
        onRetry={nothing}
        onTakeTheirs={nothing}
        onClose={nothing}
        onDelete={nothing}
        onToggle={nothing}
      />
    </CelebrationProvider>
  );
}

function ClashingTask({ device }: { device: Sheet }) {
  const progress = useProgress(true, { ms: 220 });
  const [, redraw] = React.useReducer((count: number) => count + 1, 0);
  const show = (step: Promise<void>) => {
    redraw();
    void step.then(redraw);
  };
  const { draft, write } = device.session();
  return (
    <CelebrationProvider>
      <EditorSheet
        open
        progress={progress}
        draft={draft}
        done={false}
        today={today}
        lists={["Main"]}
        write={write}
        clash={device.asks()}
        onType={nothing}
        onChange={(patch) => show(device.change(patch))}
        onRetry={() => show(device.keepMine())}
        onTakeTheirs={() => show(device.useTheirs())}
        onClose={nothing}
        onDelete={nothing}
        onToggle={nothing}
      />
    </CelebrationProvider>
  );
}

const press = (name: string | RegExp) => () =>
  fireEvent.click(screen.getByRole("button", { name }));

const sheets: [string, React.ReactNode, string, (() => void)[]][] = [
  ["a task's name", <Task key="name" />, "Task name", []],
  ["a task's note", <Task key="note" />, "Note", [press(/edit note/)]],
  [
    "a new task",
    <BottomBar
      key="task"
      action={
        <CaptureDock
          kind="capture-planner"
          targets={[{ kind: "main" }]}
          defaultTargetIndex={0}
          dueDay="2026-10-27"
        />
      }
    />,
    "Add a task",
    [press("add task")],
  ],
  [
    "a new Inbox note",
    <BottomBar key="body" action={<NoteDock />} />,
    "note text",
    [press("add note")],
  ],
  [
    "a new Inbox note's title",
    <BottomBar key="title" action={<NoteDock />} />,
    "Title",
    [press("add note"), press("Add title")],
  ],
  [
    "a new evergreen",
    <NewEvergreenSheet key="evergreen" open onAdd={nothing} onClose={nothing} />,
    "Evergreen name",
    [],
  ],
  [
    "the reference search",
    <ReferencePicker
      key="reference"
      open
      notes={[]}
      attached={[]}
      onAttach={nothing}
      onClose={nothing}
    />,
    "Find a reference",
    [],
  ],
  [
    "the command search",
    <CommandPane key="command" open label="Commands" commands={[]} onClose={nothing} />,
    "Search commands",
    [],
  ],
  [
    "the list search",
    <PickerSheet key="list" open title="List" onClose={nothing}>
      <ListPicker lists={[]} current={null} onPick={nothing} onClose={nothing} />
    </PickerSheet>,
    "Find a list",
    [],
  ],
  [
    "a repeat rule",
    <PickerSheet key="repeat" open title="Repeat" onClose={nothing}>
      <RepeatPicker
        recurrence={null}
        due={null}
        today={today}
        onPick={nothing}
        onClose={nothing}
      />
    </PickerSheet>,
    "Repeat rule",
    [press(/Advanced/)],
  ],
];

beforeEach(() => {
  sharedFakeAppFiles.reset();
});

describe("letters typed before the end of a sheet's field, on Android", () => {
  it.each(sheets)("keep their order in %s", (_what, sheet, name, steps) => {
    render(
      <GestureHandlerRootView>
        <OverlayHost>
          <UnsavedProvider>
            <SendsProvider>{sheet}</SendsProvider>
          </UnsavedProvider>
        </OverlayHost>
      </GestureHandlerRootView>,
    );
    for (const step of steps) {
      act(step);
    }
    const field = androidField(name);
    field.paste(field.text() === "" ? "Walk" : "");
    field.tap(3);
    field.type("would");
    expect(field.text()).toBe("Walwouldk");
    expect(field.cursor()).toBe(8);
  });

  it("give way to the other device's name after Use theirs", async () => {
    const note = (title: string) => `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: ${title}\n---\n`;
    const device = sheetOn(createMemoryVault, note("Walk"));
    device.otherDevice(note("Walk the dog"));
    await device.change({ name: "Walk home" });
    render(
      <GestureHandlerRootView>
        <OverlayHost>
          <ClashingTask device={device} />
        </OverlayHost>
      </GestureHandlerRootView>,
    );
    const field = androidField("Task name");
    field.tap(4);
    field.type("ing");
    expect(field.text()).toBe("Walking home");

    await act(async () => press(/^use theirs/)());
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    expect(field.text()).toBe("Walk the dog");
    expect(device.note()).toBe(note("Walk the dog"));
    field.tap(4);
    field.type("ed");
    expect(field.text()).toBe("Walked the dog");
  });

  it.each([
    ["letters", "would", "Walwouldk"],
    ["an emoji and letters", "😀ok", "Wal😀okk"],
  ])("reach the draft on disk as the field shows them: %s", (_what, typed, kept) => {
    render(
      <GestureHandlerRootView>
        <OverlayHost>
          <UnsavedProvider>
            <SendsProvider>
              <BottomBar action={<NoteDock />} />
            </SendsProvider>
          </UnsavedProvider>
        </OverlayHost>
      </GestureHandlerRootView>,
    );
    act(press("add note"));
    const field = androidField("note text");
    field.paste("Walk");
    field.tap(3);
    field.type(typed);
    expect(keptDrafts().map(({ fields }) => fields)).toEqual([
      { title: "", body: kept },
    ]);
  });
});
