import "@/testing/reduced-motion";
import * as React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { KeyboardAwareScrollViewProps } from "react-native-keyboard-controller";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayHost } from "@/components/ui/overlay-host";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { pressWhenReady } from "@/testing/press";
import { keptDrafts } from "@/lib/drafts/draft-file";
import { useStart } from "@/lib/drafts/use-start";
import { fieldText } from "@/lib/inbox-notes/body-text";
import { noteRoute, splitNote } from "@/lib/inbox-notes/model";
import { makeQueryClient } from "@/lib/react-query";
import { MEMORY_ROOT, createMemoryVault, type MemoryVault } from "@/lib/vault/adapters/memory";
import { VaultProvider, useVault } from "@/lib/vault/vault-provider";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { FakeScreens, fakeRouter } from "@/testing/fake-router";
import { spacing } from "@/theme/tokens";
import InboxNotesScreen from "./inbox-notes-screen";
import NoteEditorScreen from "./note-editor-screen";
import { NoteEditsProvider } from "./note-edits-provider";

const phone = vi.hoisted(() => ({
  copied: [] as string[],
  copyFails: false,
  alert: null as { uri: string } | null,
  keyboard: 0,
  appStates: new Set<(state: string) => void>(),
}));

vi.mock("expo-router", async () => (await import("@/testing/fake-router")).fakeExpoRouter);
vi.mock("expo-clipboard", () => ({
  setStringAsync: async (text: string) => {
    if (phone.copyFails) {
      throw new Error("no clipboard");
    }
    phone.copied.push(text);
    return true;
  },
}));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  BackHandler: (await import("@/testing/fake-router")).fakeBackHandler,
  Platform: { OS: "android", select: () => undefined },
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      phone.appStates.add(listener);
      return { remove: () => void phone.appStates.delete(listener) };
    },
  },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("react-native-keyboard-controller", () => ({
  KeyboardAwareScrollView: ({ bottomOffset, children }: KeyboardAwareScrollViewProps) => (
    <div data-testid="page" data-offset={bottomOffset}>
      {children}
    </div>
  ),
  useKeyboardState: (pick: (state: { height: number }) => number) =>
    pick({ height: phone.keyboard }),
}));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});
vi.mock("@/components/bottom-bar/bottom-bar", () => ({ BottomBar: () => null }));
vi.mock("@/lib/notifications", () => ({
  takeAlertResponse: () => {
    const taken = phone.alert;
    phone.alert = null;
    return taken;
  },
}));

const PATH = "Inbox/Idea.md";
const OTHER_PATH = "Inbox/Other.md";
const HEAD = "---\nkind: resource\n---\n";
const NOTE = `${HEAD}First line\nSecond line\n`;
const OTHER = "Another note\n";
const TYPED = "First line\nSecond line\nTyped";
const THEIRS = `${HEAD}Their text\n`;
const uriOf = (path: string) => `${MEMORY_ROOT}/${path}`;

let vault: MemoryVault;
let writes: string[];
let grantRoot: () => Promise<unknown>;

const flush = async (turns = 10) => {
  await act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
};
const settle = () =>
  waitFor(() => expect(keptDrafts().map(({ place }) => place)).toEqual(["open"]), {
    timeout: 2000,
  });

function Grant() {
  const { grant } = useVault();
  React.useEffect(() => {
    grantRoot = grant;
  });
  return null;
}

function App() {
  useStart();
  const [client] = React.useState(() => {
    const made = makeQueryClient();
    const defaults = made.getDefaultOptions();
    made.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false } });
    return made;
  });
  return (
    <QueryClientProvider client={client}>
      <VaultProvider adapter={vault}>
        <Grant />
        <OverlayHost>
          <UnsavedProvider>
            <NoteEditsProvider>
              <FakeScreens
                draw={(path) =>
                  path === "/inbox" ? (
                    <InboxNotesScreen dock={null} />
                  ) : path.startsWith("/note/") ? (
                    <NoteEditorScreen />
                  ) : (
                    <p>{path}</p>
                  )
                }
              />
            </NoteEditsProvider>
          </UnsavedProvider>
        </OverlayHost>
      </VaultProvider>
    </QueryClientProvider>
  );
}

async function start(at = "/") {
  cleanup();
  fakeRouter.reset(at);
  render(<App />);
  await flush();
}

const setVault = (files: Record<string, string>) => {
  const memory = createMemoryVault(files);
  writes = [];
  vault = {
    ...memory,
    write: (uri, text) => {
      writes.push(uri);
      return memory.write(uri, text);
    },
    create: (folder, name, text) => {
      writes.push(name);
      return memory.create(folder, name, text);
    },
  };
};
const comeBack = async () => {
  act(() => {
    phone.appStates.forEach((listener) => listener("background"));
    phone.appStates.forEach((listener) => listener("active"));
  });
  await flush();
};
const does = async (action: () => unknown) => {
  await act(async () => void (await action()));
  await flush();
};
const press = async (name: string) => {
  await pressWhenReady(name);
  await flush();
};
const fields = () => screen.queryAllByLabelText<HTMLTextAreaElement>("note body");
const field = () => fields().at(-1)!;
const shownText = () => field()?.value ?? null;
const type = async (value: string) =>
  does(() => fireEvent.change(field(), { target: { value } }));
const file = (path = PATH) => vault.hooks.read(path);
const asks = () => screen.queryByText("This note changed") != null;
const offersText = () => screen.queryByRole("button", { name: "copy the unsaved text" }) != null;
const holdWrites = () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const { write } = vault;
  vault.write = async (uri, text) => {
    await promise;
    return write(uri, text);
  };
  return async () => {
    vault.write = write;
    resolve();
    await flush();
  };
};

const openings = {
  "a tap on its card": async () => {
    await start("/inbox");
    await does(() => fireEvent.click(screen.getByText("Idea")));
  },
  "a link with the app shut": () => start(noteRoute(uriOf(PATH))),
  "a link with the app on Lists": async () => {
    await start("/");
    await does(() => fakeRouter.navigate(noteRoute(uriOf(PATH))));
  },
  "a link from another note": async () => {
    await start("/inbox");
    await does(() => fireEvent.click(screen.getByText("Other")));
    await does(() => fakeRouter.navigate(noteRoute(uriOf(PATH))));
  },
};
type Opening = keyof typeof openings;
const leftFor: Record<Opening, string> = {
  "a tap on its card": "/inbox",
  "a link with the app shut": "/inbox",
  "a link with the app on Lists": "/",
  "a link from another note": noteRoute(uriOf(OTHER_PATH)),
};
const OPENINGS = Object.keys(openings) as Opening[];

const openByCard = async (text = NOTE) => {
  setVault({ [PATH]: text, [OTHER_PATH]: OTHER });
  await openings["a tap on its card"]();
};
const openAndType = async (text = NOTE, typed = TYPED) => {
  await openByCard(text);
  await type(typed);
};

beforeEach(() => {
  sharedFakeAppFiles.reset();
  phone.copied = [];
  phone.copyFails = false;
  phone.alert = null;
  phone.keyboard = 0;
});

const backs = {
  "the system Back": () => does(fakeRouter.systemBack),
  "the browser's Back": () => does(fakeRouter.browserBack),
  "the Save button": () => press("save note"),
};
const departures = {
  "a link to another note": () => does(() => fakeRouter.navigate(noteRoute(uriOf(OTHER_PATH)))),
  "a link to the Planner tab": () => does(() => fakeRouter.navigate("/planner")),
  "a link to Settings": () => does(() => fakeRouter.navigate("/settings")),
  "a stay in the background": comeBack,
};
const restart = { "a restart": () => start() };
const underneath: Record<string, string> = {
  "its text": THEIRS,
  "its frontmatter": NOTE.replace("resource", "idea"),
  "its line endings": NOTE.replaceAll("\n", "\r\n"),
  "its byte order mark": `\uFEFF${NOTE}`,
  "its last line break": NOTE.slice(0, -1),
};
const vanish = {
  "is deleted": () => void vault.remove(uriOf(PATH)),
  "moves to another folder": async () => {
    vault.hooks.write("Notes/Idea.md", NOTE);
    await vault.remove(uriOf(PATH));
  },
  "gets a new name": async () => {
    vault.hooks.write("Inbox/Renamed.md", NOTE);
    await vault.remove(uriOf(PATH));
  },
};

describe.each(OPENINGS)("a note opened by %s", (opening) => {
  const backsInApp = Object.entries(backs).filter(
    ([way]) => opening !== "a link with the app shut" || way !== "the browser's Back",
  );
  const open = async () => {
    setVault({ [PATH]: NOTE, [OTHER_PATH]: OTHER });
    await openings[opening]();
    expect(shownText()).toBe("First line\nSecond line\n");
  };
  const typeInto = async () => {
    await open();
    await type(TYPED);
  };

  it.each(backsInApp)("saves its text on %s, and leaves", async (_way, back) => {
    await typeInto();
    await back();

    expect(file()).toBe(HEAD + TYPED);
    expect(writes).toEqual([uriOf(PATH)]);
    expect(keptDrafts()).toEqual([]);
    expect(fakeRouter.path() === noteRoute(uriOf(PATH)) && fakeRouter.exits() === 0).toBe(false);
  });

  it.each(
    Object.entries({ ...backs, ...departures, ...restart }).filter(
      ([way]) => way !== "the Save button",
    ),
  )(
    "writes nothing on %s with nothing typed",
    async (_way, leave) => {
      await open();
      await leave();

      expect(writes).toEqual([]);
      expect(file()).toBe(NOTE);
      expect(keptDrafts()).toEqual([]);
    },
  );

  it.each(Object.entries(departures))("keeps its text over %s, unsaved", async (_way, leave) => {
    await typeInto();
    await leave();
    expect(screen.queryByRole("alert")).toBeNull();
    await start();

    expect(writes).toEqual([]);
    expect(file()).toBe(NOTE);
    expect(fakeRouter.path()).toBe(noteRoute(uriOf(PATH)));
    expect(shownText()).toBe(TYPED);
    await backs["the system Back"]();
    expect(fakeRouter.path()).toBe("/inbox");
    expect(file()).toBe(HEAD + TYPED);
  });

  it("drops its text on Cancel", async () => {
    await typeInto();
    await press("cancel editing");

    expect(shownText()).not.toBe(TYPED);
    expect(file()).toBe(NOTE);
    expect(keptDrafts()).toEqual([]);
    expect(fakeRouter.path()).toBe(leftFor[opening]);
    await start();
    expect(fakeRouter.path()).toBe("/");
  });

  describe.each(Object.entries(underneath))("when another app changes %s", (_what, theirs) => {
    it.each(backsInApp)("asks on %s, and keeps both", async (_way, back) => {
      await typeInto();
      vault.hooks.write(PATH, theirs);
      await back();
      await back();

      expect(asks()).toBe(true);
      expect(shownText()).toBe(TYPED);
      expect(file()).toBe(theirs);
      expect(writes).toEqual([]);
      expect(fakeRouter.exits()).toBe(0);
    });

    it.each(Object.entries(departures))("asks after %s and a restart", async (_way, leave) => {
      await typeInto();
      vault.hooks.write(PATH, theirs);
      await leave();
      await start();
      expect(shownText()).toBe(TYPED);
      await backs["the system Back"]();

      expect(asks()).toBe(true);
      expect(shownText()).toBe(TYPED);
      expect(file()).toBe(theirs);
      expect(writes).toEqual([]);
    });

    it("leaves theirs alone on Back with nothing typed", async () => {
      await open();
      vault.hooks.write(PATH, theirs);
      await backs["the system Back"]();

      expect(file()).toBe(theirs);
      expect(writes).toEqual([]);
    });
  });

  describe.each(Object.entries(vanish))("when the note %s", (_what, go) => {
    it.each(Object.entries({ ...backs, ...departures, ...restart }))(
      "offers the text after %s",
      async (_way, leave) => {
        await typeInto();
        await does(go);
        const before = vault.hooks.files();
        await leave();
        await comeBack();

        expect(offersText()).toBe(true);
        const { textContent } = screen.getByRole("alert");
        expect(textContent).toContain("The app cannot find the note you were editing.");
        expect(textContent).toContain(TYPED);
        expect(vault.hooks.files()).toEqual(before);
      },
    );
  });
});

describe("a text the app cannot place", () => {
  const lose = async () => {
    await openAndType();
    await does(vanish["is deleted"]);
    await comeBack();
  };

  it.each(["copy", "discard"])("never comes back after %s", async (way) => {
    await lose();
    await press(`${way} the unsaved text`);

    expect(phone.copied).toEqual(way === "copy" ? [TYPED] : []);
    expect(offersText()).toBe(false);
    vault.hooks.write(PATH, NOTE);
    await comeBack();
    expect(shownText()).toBe("First line\nSecond line\n");
    await start("/inbox");
    expect(keptDrafts()).toEqual([]);
    await does(() => fireEvent.click(screen.getByText("Idea")));
    expect(shownText()).toBe("First line\nSecond line\n");
  });

  it.each(Object.entries(backs))("is offered as soon as %s finds no note", async (_way, back) => {
    await openAndType();
    await does(vanish["is deleted"]);
    await back();

    expect(offersText()).toBe(true);
    expect(vault.hooks.files()).toEqual({ [OTHER_PATH]: OTHER });
  });

  it("stays when the copy fails", async () => {
    await lose();
    phone.copyFails = true;
    await press("copy the unsaved text");

    expect(offersText()).toBe(true);
    expect(keptDrafts()).toHaveLength(1);
  });

  it("goes back into its note when the note returns", async () => {
    await lose();
    vault.hooks.write(PATH, NOTE);
    await comeBack();

    expect(offersText()).toBe(false);
    expect(shownText()).toBe(TYPED);
  });

  it.each([
    ["the note cannot be read", () => vault.hooks.failNext("read", "Idea.md")],
    ["the folder cannot be listed", () => vault.hooks.failNext("list", "Inbox")],
  ])("waits in its field while %s", async (_what, fail) => {
    await openAndType();
    fail();
    await comeBack();

    expect(offersText()).toBe(false);
    expect(shownText()).toBe(TYPED);
  });

  it.each([
    ["the note cannot be read", () => vault.hooks.failNext("read", "Idea.md")],
    ["the folder cannot be listed", () => vault.hooks.failNext("list", "Inbox")],
  ])("shows in its field after a restart while %s", async (_what, fail) => {
    await openAndType();
    fail();
    await start();

    expect(offersText()).toBe(false);
    expect(shownText()).toBe(TYPED);
  });

  it("waits, in silence, for its own vault folder", async () => {
    await openAndType();
    const memory = vault;
    const other = `${MEMORY_ROOT}/Second`;
    vault = { ...memory, savedRoot: async () => other, requestRoot: async () => MEMORY_ROOT };
    await memory.makeFolder(MEMORY_ROOT, "Second");
    await start("/inbox");
    expect(offersText()).toBe(false);
    await does(() => grantRoot());
    await does(() => fireEvent.click(screen.getByText("Idea")));

    expect(shownText()).toBe(TYPED);
  });
});

describe("a save that does not land", () => {
  it.each(Object.entries(backs))("stays on the page and says so, by %s", async (_way, back) => {
    await openAndType();
    vault.hooks.failNext("write", "Idea.md");
    await back();

    expect(screen.getByText("write failed: Idea.md")).toBeTruthy();
    expect(shownText()).toBe(TYPED);
    expect(file()).toBe(NOTE);
    await press("retry saving the note");
    expect(file()).toBe(HEAD + TYPED);
    expect(fakeRouter.path()).toBe("/inbox");
  });

  it.each([
    ["fails", () => vault.hooks.failNext("write", "Idea.md")],
    ["clashes", () => vault.hooks.write(PATH, THEIRS)],
  ])("is told on the next screen when a link leaves before it %s", async (_how, spoil) => {
    await openAndType();
    spoil();
    const land = holdWrites();
    const { read } = vault;
    const gate = Promise.withResolvers<void>();
    vault.read = async (uri) => {
      await gate.promise;
      return read(uri);
    };
    await press("save note");
    await departures["a link to the Planner tab"]();
    expect(fakeRouter.path()).toBe("/planner");
    vault.read = read;
    gate.resolve();
    await land();

    expect(screen.getByRole("alert").textContent).toContain("“Idea”did not save");
    await press("open the unsaved note");
    expect(shownText()).toBe(TYPED);
    expect(screen.getByRole("alert").textContent).toMatch(/This note changed|write failed/);
    expect(screen.queryByRole("button", { name: "open the unsaved note" })).toBeNull();
  });

  it("says that newer text waits when the user typed on during the save", async () => {
    await openAndType();
    vault.hooks.failNext("write", "Idea.md");
    const land = holdWrites();
    await press("save note");
    await does(() => fireEvent.change(field(), { target: { value: "Later words" } }));
    await departures["a link to the Planner tab"]();
    await land();

    expect(screen.getByRole("alert").textContent).toContain("You typed more since");
    await press("open the unsaved note");
    expect(shownText()).toBe("Later words");
  });

  it("opens from the message on the page that is already open", async () => {
    await openAndType();
    vault.hooks.failNext("write", "Idea.md");
    const land = holdWrites();
    await press("save note");
    await departures["a link to Settings"]();
    await land();
    await press("open the unsaved note");
    expect(fakeRouter.paths()).toEqual(["/inbox", noteRoute(uriOf(PATH))]);
    expect(screen.getAllByLabelText("note body")).toHaveLength(1);

    await press("retry saving the note");
    expect(file()).toBe(HEAD + TYPED);
    expect(fakeRouter.paths()).toEqual(["/inbox"]);
    await does(() => fireEvent.click(screen.getByText("Idea")));
    expect(shownText()).toBe(TYPED);
  });

  it("opens from the message over the page it was read on when its own page is gone", async () => {
    await openAndType();
    vault.hooks.failNext("write", "Idea.md");
    const land = holdWrites();
    await press("save note");
    await departures["a link to the Planner tab"]();
    await land();
    await does(() => fakeRouter.navigate("/inbox"));
    await departures["a link to another note"]();
    await departures["a link to Settings"]();
    const under = ["/inbox", noteRoute(uriOf(OTHER_PATH)), "/settings"];
    expect(fakeRouter.paths()).toEqual(under);
    await press("open the unsaved note");
    expect(fakeRouter.paths()).toEqual([...under, noteRoute(uriOf(PATH))]);
    expect(screen.getAllByLabelText("note body").at(-1)).toHaveProperty("value", TYPED);
  });

  describe.each([
    ["another note", ["a link to another note"]],
    ["Settings and another note", ["a link to another note", "a link to Settings"]],
  ] as const)("under %s", (_what, leaves) => {
    const cover = async () => {
      await openAndType();
      vault.hooks.failNext("write", "Idea.md");
      const land = holdWrites();
      await press("save note");
      for (const leave of leaves) {
        await departures[leave]();
      }
      await land();
      await does(() => fireEvent.change(fields()[1], { target: { value: "Other text" } }));
      expect(fakeRouter.paths().slice(0, 3)).toEqual([
        "/inbox",
        noteRoute(uriOf(PATH)),
        noteRoute(uriOf(OTHER_PATH)),
      ]);
    };

    it("opens on its own page, and saves the note it closes", async () => {
      await cover();
      await press("open the unsaved note");

      expect(fakeRouter.paths()).toEqual(["/inbox", noteRoute(uriOf(PATH))]);
      expect(fields().map(({ value }) => value)).toEqual([TYPED]);
      expect(file(OTHER_PATH)).toBe("Other text");
      expect(file()).toBe(NOTE);
      await press("retry saving the note");
      expect(file()).toBe(HEAD + TYPED);
      expect(fakeRouter.paths()).toEqual(["/inbox"]);
    });

    it("tells of the note it closes when that save fails too, and keeps its text", async () => {
      await cover();
      vault.hooks.failNext("write", "Other.md");
      await press("open the unsaved note");

      expect(fakeRouter.paths()).toEqual(["/inbox", noteRoute(uriOf(PATH))]);
      expect(screen.getAllByRole("alert").map(({ textContent }) => textContent).join()).toContain(
        "“Other”did not save",
      );
      await press("open the unsaved note");
      expect(fakeRouter.path()).toBe(noteRoute(uriOf(OTHER_PATH)));
      expect(shownText()).toBe("Other text");
    });
  });

  it("keeps the line being written clear of another note's message", async () => {
    phone.keyboard = 300;
    const room = () => Number(screen.getAllByTestId("page").at(-1)!.dataset.offset);
    await openAndType();
    const alone = room();
    vault.hooks.failNext("write", "Idea.md");
    const land = holdWrites();
    await press("save note");
    await departures["a link to another note"]();
    await land();

    expect(room()).toBe(alone + 2 * spacing.s);
  });

  it("does not leave the screen that a link opened during it", async () => {
    await openAndType();
    const land = holdWrites();
    await backs["the system Back"]();
    await departures["a link to another note"]();
    await land();

    expect(file()).toBe(HEAD + TYPED);
    expect(fakeRouter.path()).toBe(noteRoute(uriOf(OTHER_PATH)));
    expect(shownText()).toBe(OTHER);
    expect(keptDrafts()).toEqual([]);
  });

  it("shows the saved text when a link covered the note during it", async () => {
    await openAndType();
    const land = holdWrites();
    await backs["the system Back"]();
    await departures["a link to Settings"]();
    expect(screen.queryByRole("alert")).toBeNull();
    await land();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(fakeRouter.path()).toBe("/settings");
    await does(fakeRouter.browserBack);

    expect(shownText()).toBe(TYPED);
    await type(`${TYPED} more`);
    await backs["the system Back"]();
    expect(asks()).toBe(false);
    expect(file()).toBe(`${HEAD}${TYPED} more`);
  });

  it("shows the saved text when a key typed during it is taken back", async () => {
    await openAndType();
    const land = holdWrites();
    await press("save note");
    await type(`${TYPED} late`);
    await land();
    await type(TYPED);

    expect(shownText()).toBe(TYPED);
    expect(keptDrafts()).toEqual([]);
    await backs["the system Back"]();
    expect(file()).toBe(HEAD + TYPED);
    expect(writes).toEqual([uriOf(PATH)]);
  });

  it("writes once when Back is pressed twice", async () => {
    await openAndType();
    const land = holdWrites();
    await backs["the system Back"]();
    await backs["the system Back"]();
    await land();

    expect(writes).toEqual([uriOf(PATH)]);
    expect(fakeRouter.path()).toBe("/inbox");
  });

  it.each([
    ["newer text", `${TYPED} late`],
    ["the text it opened with", "First line\nSecond line\n"],
  ])("keeps %s typed during it, and saves that next", async (_what, late) => {
    await openAndType();
    const land = holdWrites();
    await backs["the system Back"]();
    await type(late);
    await land();

    expect(file()).toBe(HEAD + TYPED);
    expect(shownText()).toBe(late);
    expect(keptDrafts()).toHaveLength(1);
    await backs["the system Back"]();
    expect(asks()).toBe(false);
    expect(file()).toBe(HEAD + late);
    expect(fakeRouter.path()).toBe("/inbox");
  });

  it("shows the saved text when a new activity starts during it", async () => {
    await openAndType();
    const land = holdWrites();
    await backs["the system Back"]();
    await start();
    await land();

    expect(file()).toBe(HEAD + TYPED);
    expect(shownText()).toBe(TYPED);
    expect(keptDrafts()).toEqual([]);
    expect(writes).toEqual([uriOf(PATH)]);
    await backs["the system Back"]();
    expect(writes).toEqual([uriOf(PATH)]);
  });
});

describe("the choices on a clash", () => {
  const clash = async () => {
    await openAndType();
    vault.hooks.write(PATH, THEIRS);
    await backs["the system Back"]();
  };

  it("Save a copy writes a new note, leaves theirs, and goes back", async () => {
    await clash();
    await press("save a copy of the draft");

    const copies = Object.entries(vault.hooks.files()).filter(
      ([path]) => ![PATH, OTHER_PATH].includes(path),
    );
    expect(copies.map(([, text]) => text)).toEqual([TYPED]);
    expect(file()).toBe(THEIRS);
    expect(fakeRouter.path()).toBe("/inbox");
    expect(keptDrafts()).toEqual([]);
  });

  it("a copy that fails keeps the text and says so", async () => {
    await clash();
    const { create } = vault;
    vault.create = async () => {
      throw new Error("no room");
    };
    await press("save a copy of the draft");
    vault.create = create;

    expect(screen.getByText("no room")).toBeTruthy();
    expect(shownText()).toBe(TYPED);
    await press("retry saving the note");
    expect(asks()).toBe(true);
  });

  it("Reload shows theirs, and the text does not come back", async () => {
    await clash();
    await press("reload the note, discarding the draft");

    expect(shownText()).toBe("Their text\n");
    expect(asks()).toBe(false);
    expect(keptDrafts()).toEqual([]);
    await backs["the system Back"]();
    expect(file()).toBe(THEIRS);
  });

  it("a Reload that fails keeps the text", async () => {
    await clash();
    vault.hooks.failNext("read", "Idea.md");
    await press("reload the note, discarding the draft");

    expect(screen.getByText("read failed: Idea.md")).toBeTruthy();
    expect(shownText()).toBe(TYPED);
    expect(keptDrafts()).toHaveLength(1);
  });

  it("Keep editing hides the question until the next save", async () => {
    await clash();
    await press("keep editing the draft");
    expect(asks()).toBe(false);
    expect(shownText()).toBe(TYPED);
    await press("save note");

    expect(asks()).toBe(true);
    expect(file()).toBe(THEIRS);
  });

  it("Cancel drops the text and leaves theirs", async () => {
    await clash();
    await press("cancel editing");

    expect(file()).toBe(THEIRS);
    expect(keptDrafts()).toEqual([]);
    expect(fakeRouter.path()).toBe("/inbox");
  });
});

const SHAPES: Record<string, string> = {
  "plain text": "One\nTwo\nThree\n",
  frontmatter: `${HEAD}One\nTwo\nThree\n`,
  "Windows line endings": "---\r\nkind: resource\r\n---\r\nOne\r\nTwo\r\nThree\r\n",
  "mixed line endings": "One\r\nTwo\nThree\r\nFour\n",
  "old Mac line endings": "One\rTwo\rThree",
  "a byte order mark": "\uFEFFOne\nTwo\nThree\n",
  "a byte order mark and frontmatter": `\uFEFF${HEAD}One\nTwo\nThree`,
  "no last line break": "One\nTwo\nThree",
  "blank lines and spaces": `${HEAD}\n\n  One  \n\t\nTwo\n\n\n`,
  "frontmatter alone": "---\nkind: resource\n---",
  "no text at all": "",
};

describe.each(Object.entries(SHAPES))("a note with %s", (_shape, text) => {
  const shown = fieldText(splitNote(text).body);

  it("keeps every byte on Back", async () => {
    await openByCard(text);
    expect(shownText()).toBe(shown);
    await backs["the system Back"]();

    expect(writes).toEqual([]);
    expect(file()).toBe(text);
    expect(fakeRouter.path()).toBe("/inbox");
  });

  it("keeps every byte when the text is typed and taken back", async () => {
    await openAndType(text, `${shown}x`);
    await type(shown);
    expect(keptDrafts()).toEqual([]);
    await backs["the system Back"]();

    expect(writes).toEqual([]);
    expect(file()).toBe(text);
  });

  it("changes only the line that was typed", async () => {
    await openAndType(text, shown.replace("Two", "Two and a half"));
    await start();
    await backs["the system Back"]();

    expect(file()).toBe(text.replace("Two", "Two and a half"));
  });

  it("saves an emptied body and keeps the frontmatter", async () => {
    await openAndType(text, "");
    await start();
    await backs["the system Back"]();

    const { head, body } = splitNote(text);
    expect(file()).toBe(head + (body.startsWith("\uFEFF") ? "\uFEFF" : ""));
  });
});

describe("a draft that comes back", () => {
  it("comes back on each restart until it is saved", async () => {
    await openAndType();
    for (let restarts = 1; restarts <= 3; restarts += 1) {
      await start();
      expect(shownText()).toBe(TYPED);
      await settle();
    }
  });

  it("opens once when the start after it is cut short", async () => {
    await openAndType();
    await start();
    await start();

    expect(fakeRouter.path()).toBe("/");
    await does(() => fakeRouter.navigate(noteRoute(uriOf(PATH))));
    expect(shownText()).toBe(TYPED);
  });

  it("gives way to a tapped alert, and waits in its note", async () => {
    await openAndType();
    phone.alert = { uri: uriOf("Tasks/Call.md") };
    await start();

    expect(fakeRouter.path()).toBe("/");
    await does(() => fakeRouter.navigate(noteRoute(uriOf(PATH))));
    expect(shownText()).toBe(TYPED);
  });

  it("ends when the note already holds its text", async () => {
    await openAndType();
    vault.hooks.write(PATH, HEAD + TYPED);
    await start();

    expect(shownText()).toBe(TYPED);
    expect(keptDrafts()).toEqual([]);
    await backs["the system Back"]();
    expect(writes).toEqual([]);
  });

  it("takes more text before it saves", async () => {
    await openAndType();
    await start();
    await type(`${TYPED} more`);
    await start();
    await backs["the system Back"]();

    expect(file()).toBe(`${HEAD}${TYPED} more`);
  });

  it("keeps two notes' texts apart", async () => {
    await openAndType();
    await departures["a link to another note"]();
    await type("Other text");
    await start();

    expect(shownText()).toBe("Other text");
    await backs["the system Back"]();
    expect(file(OTHER_PATH)).toBe("Other text");
    expect(file()).toBe(NOTE);
    await start();
    await press("open the unsaved note");
    expect(shownText()).toBe(TYPED);
  });
});

it("saves its text on a native swipe back", async () => {
  await openAndType();
  await does(fakeRouter.swipeBack);

  expect(file()).toBe(HEAD + TYPED);
  expect(fakeRouter.path()).toBe("/inbox");
  expect(keptDrafts()).toEqual([]);
});

it("offers Save only while the text differs", async () => {
  await openByCard();
  const canSave = () =>
    screen.getByRole("button", { name: "save note" }).getAttribute("aria-disabled") !== "true";
  expect(canSave()).toBe(false);
  await type(TYPED);
  expect(canSave()).toBe(true);
  await type("First line\nSecond line\n");
  expect(canSave()).toBe(false);
});

it("keeps the note still while its save runs", async () => {
  await openAndType();
  const land = holdWrites();
  await press("save note");

  expect(field().readOnly).toBe(true);
  expect(screen.getByRole("button", { name: "save note" }).textContent).toBe("Saving");
  await land();
});

it("says why a note cannot open, and Retry opens it", async () => {
  setVault({ [PATH]: NOTE, [OTHER_PATH]: OTHER });
  await start("/inbox");
  vault.hooks.failNext("read", "Idea.md");
  await does(() => fireEvent.click(screen.getByText("Idea")));
  expect(screen.getByText("read failed: Idea.md")).toBeTruthy();
  expect(shownText()).toBeNull();
  await press("retry opening the note");

  expect(shownText()).toBe("First line\nSecond line\n");
});
