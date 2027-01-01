import * as React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toInboxNote, type InboxNote } from "@/lib/inbox-notes/model";
import { androidUri, AWKWARD_NAMES, Routed } from "@/testing/routed";
import InboxNotesScreen from "./inbox-notes-screen";
import NoteEditorScreen from "./note-editor-screen";
import { NoteEditsProvider } from "./note-edits-provider";

const state = vi.hoisted(() => ({
  notes: [] as InboxNote[],
  pushed: [] as string[],
}));

vi.mock("expo-router", async () => ({
  ...(await import("@/testing/routed")).routerHooks,
  router: {
    push: (href: string) => state.pushed.push(href),
    canGoBack: () => true,
    back: () => {},
    replace: () => {},
  },
  Stack: { Screen: () => null },
  useIsFocused: () => true,
  useNavigation: () => ({ isFocused: () => true }),
  usePreventRemove: () => () => {},
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("react-native-keyboard-controller", async () => ({
  KeyboardAwareScrollView: (await import("react-native")).ScrollView,
  useKeyboardState: () => 0,
}));
vi.mock("@/components/bottom-bar/bottom-bar", () => ({ BottomBar: () => null }));
vi.mock("@/lib/vault/vault-provider", () => {
  const adapter = {
    read: async (uri: string) => `Body of ${uri}`,
  };
  return { useVault: () => ({ adapter }) };
});
vi.mock("@/stores/inbox-notes/mutations/use-create-note", () => ({
  useCreateNote: () => async () => {},
}));
vi.mock("@/stores/inbox-notes/mutations/use-save-note", () => ({
  useSaveNote: () => async () => {},
}));
vi.mock("@/stores/inbox-notes/use-inbox-notes", () => ({
  useInboxNotes: () => ({
    notes: state.notes,
    status: "ready",
    folder: "Inbox",
    unreadable: [],
    readError: null,
    refresh: async () => {},
    grant: async () => {},
  }),
}));

function noteNamed(name: string): InboxNote {
  const uri = androidUri(`Inbox/${name}.md`);
  return toInboxNote({ uri, fileName: `${name}.md` }, "");
}

const client = new QueryClient();

function renderRoute(path: string) {
  return render(
    <QueryClientProvider client={client}>
      <NoteEditsProvider>
        <Routed path={path}>
          <NoteEditorScreen />
        </Routed>
      </NoteEditsProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.notes = [];
  state.pushed = [];
});

describe("the note route", () => {
  it.each(AWKWARD_NAMES)("a tap on the card of %s opens that note", async (name) => {
    state.notes = [noteNamed(name)];
    const list = render(<InboxNotesScreen dock={null} />);
    fireEvent.click(screen.getByText(name));
    list.unmount();

    renderRoute(state.pushed[0]);

    await waitFor(() =>
      expect(screen.getByLabelText("note body")).toHaveProperty(
        "value",
        `Body of ${state.notes[0].uri}`,
      ),
    );
  });
});
