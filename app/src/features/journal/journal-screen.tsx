import * as React from "react";
import {
  Platform,
  RefreshControl,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useIsFocused } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeyboardState } from "react-native-keyboard-controller";
import { AddButton } from "@/components/bottom-bar/add-button";
import { Pressable } from "@/components/ui/pressable";
import { BottomBar } from "@/components/bottom-bar/bottom-bar";
import { useBarSpace } from "@/components/bottom-bar/bar-space";
import { useLessMotion } from "@/components/motion/less-motion";
import { MotionScrollView, type MotionScrollRef } from "@/components/motion/scroll-view";
import { ErrorState, LoadingState } from "@/components/ui/list-states";
import { Toast } from "@/components/ui/toast";
import { VaultPrompt } from "@/components/ui/vault-prompt";
import { useToday } from "@/hooks/use-today";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { doneLog } from "@/lib/journal/done";
import { journalPage } from "@/lib/journal/format";
import { useVault } from "@/lib/vault/vault-provider";
import { useReferenceNotes } from "@/stores/references/use-references";
import {
  useGrantFolder,
  useJournalNote,
  useRefreshJournal,
} from "@/stores/journal/use-journal-note";
import { useTaskList } from "@/stores/tasks/task-state";
import { journal, measure, pageGutter, spacing, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import { isoOf } from "@/utils/dates";
import { JournalHeader } from "./components/journal-header";
import { JournalHeading } from "./components/journal-heading";
import { JournalPaper } from "./components/journal-paper";
import { ReferenceSheet } from "./components/reference-sheet";
import { useJournalWriting } from "./hooks/use-journal-writing";
import { growthScroll } from "./lib/follow";
import { STICK_SLOP } from "./lib/page-grid";

/** The heading's height, so the page knows where its rules start. */
const HEADING = journal.line * 3;

/**
 * The Journal tab. Today's note as a ruled page under a fixed header.
 * A tap on the blank rules raises the keyboard on a new bottom line,
 * and a tap on an old line edits it where it sits (ADR
 * 20261127-journal-tap-to-write). There is no sheet and no Send: the
 * keyboard going down saves the rest.
 *
 * The screen is a column: header, the page, the bar. The header holds
 * the month and the day's food count. The day is the page's serif title,
 * so it scrolls with the writing. The page opens at its newest line and
 * follows a written line down, but a reader who scrolled up keeps their
 * place.
 *
 * It writes the note and reads the task store. Today's ticks come from
 * the store, so an untick leaves the page at once and the daily note
 * never holds a copy (ADR 20261127-journal-tap-to-write).
 */
export default function JournalScreen() {
  const { styles, colors } = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const day = isoOf(useToday());
  const read = useJournalNote(day);
  const refresh = useRefreshJournal(day);
  const grantFolder = useGrantFolder(day);
  const { root, booted } = useVault();
  const tasks = useTaskList();
  const taskEditor = useTaskEditor();
  const references = useReferenceNotes();
  const foodNames = React.useMemo(
    () =>
      new Set(
        (references.notes ?? [])
          .filter((note) => note.food)
          .map((note) => note.name.toLowerCase()),
      ),
    [references.notes],
  );
  const isFood = React.useCallback(
    (name: string) => foodNames.has(name.trim().toLowerCase()),
    [foodNames],
  );
  const writing = useJournalWriting(day, isFood);
  const bar = useBarSpace();
  const focused = useIsFocused();
  const keyboard = useKeyboardState((state) => state.height);

  // The page is derived from the note's text on every read of it, so
  // there is no second copy of the journal anywhere.
  const page = React.useMemo(
    () => journalPage(day, read.text),
    [day, read.text],
  );
  // Today's ticks are derived from the store's rows, so a tick or an
  // untick shows on the page without a write to the daily note.
  const done = React.useMemo(() => doneLog(tasks, day), [tasks, day]);

  const [refreshing, setRefreshing] = React.useState(false);
  const [reference, setReference] = React.useState<string | null>(null);

  const reload = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  // The page follows its end only while the reader is there. A page no
  // line has touched lands at its end in one frame, so a log that lands
  // after it lays out without a slide (`growthScroll`). A reader who
  // scrolled up is never yanked by a read that landed behind them.
  const scroller = React.useRef<MotionScrollRef>(null);
  const stick = React.useRef(true);
  const size = React.useRef({ height: 0, view: 0 });
  const reduced = useLessMotion();
  const line = writing.editor != null;

  const scrollToEnd = React.useCallback((animated: boolean) => {
    scroller.current?.scrollToEnd({ animated });
  }, []);

  const onContentSizeChange = React.useCallback(
    (_width: number, height: number) => {
      size.current.height = height;
      const growth = growthScroll({
        stick: stick.current,
        line,
        reduced,
      });
      if (growth !== "none") {
        scrollToEnd(growth === "slide");
      }
    },
    [scrollToEnd, line, reduced],
  );

  const onScroll = React.useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      stick.current =
        size.current.height - y - size.current.view <= STICK_SLOP;
    },
    [],
  );

  // The keyboard covers the bar and the page's bottom. The content takes
  // that room back, so the line being written can scroll clear of it.
  const hidden = Math.max(0, keyboard - (bar?.height ?? 0));
  const [editorY, setEditorY] = React.useState(0);
  React.useEffect(() => {
    if (keyboard <= 0) {
      return;
    }
    const y = Math.max(0, HEADING + editorY - journal.line * 2);
    scroller.current?.scrollTo({ y, animated: !reduced });
  }, [keyboard, editorY, reduced]);

  // The keyboard going down ends the session and saves the rest. A
  // field that grows can read the keyboard as gone for a frame, so a
  // close waits for it to stay down. On the web there is no soft
  // keyboard, and the field's blur is the end.
  const wasUp = React.useRef(false);
  const close = writing.close;
  React.useEffect(() => {
    if (keyboard > 0) {
      wasUp.current = true;
      return;
    }
    if (!wasUp.current) {
      return;
    }
    const timer = setTimeout(() => {
      wasUp.current = false;
      close();
    }, 250);
    return () => clearTimeout(timer);
  }, [keyboard, close]);

  // A tab switch ends the session too: its field is leaving the screen.
  React.useEffect(() => {
    if (!focused) {
      close();
    }
  }, [focused, close]);

  return (
    <View testID="journal-screen" style={styles.screen}>
      <View style={[styles.statusStrip, { height: insets.top }]} />
      <Pressable onPress={writing.close} accessible={false}>
        <JournalHeader day={day} foodCount={page.food.length} />
      </Pressable>
      <View style={styles.body}>
        {root == null && booted ? (
          <VaultPrompt
            onGrant={() => void grantFolder()}
            hint="Pick the Obsidian vault to keep a journal in."
          />
        ) : null}
        <MotionScrollView
          ref={scroller}
          style={styles.scroll}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: journal.line + hidden },
          ]}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={onContentSizeChange}
          onLayout={(event) => {
            size.current.view = event.nativeEvent.layout.height;
          }}
          onScroll={onScroll}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void reload()}
              tintColor={colors.inkMuted}
            />
          }
        >
          <JournalHeading day={day} />
          {read.status === "loading" ? (
            <LoadingState label="Reading today's note" />
          ) : read.status === "error" ? (
            <ErrorState
              message={read.error ?? "Something went wrong."}
              onRetry={() => void reload()}
              retryLabel="retry journal read"
            />
          ) : (
            <JournalPaper
              page={page}
              editor={writing.editor}
              session={writing.session}
              caret={writing.caret}
              clock={writing.clock}
              references={references.notes}
              done={done}
              onStart={writing.start}
              onEdit={writing.edit}
              onText={writing.setText}
              onReturn={writing.save}
              onBlur={Platform.OS === "web" ? writing.close : undefined}
              onEditorLayout={setEditorY}
              onReference={setReference}
              onOpenTask={taskEditor.open}
            />
          )}
        </MotionScrollView>
      </View>
      <BottomBar
        action={<AddButton label="add entry" onPress={writing.startMention} />}
      />
      {writing.toast != null ? (
        <Toast
          message={writing.toast.message}
          bottom={(bar?.height ?? 0) + spacing.s}
          actions={[
            {
              label: "Retry",
              accessibilityLabel: "retry the line",
              onPress: writing.toast.retry,
            },
            {
              label: "Dismiss",
              accessibilityLabel: "dismiss the failure",
              onPress: writing.toast.dismiss,
            },
          ]}
        />
      ) : null}
      <ReferenceSheet name={reference} onClose={() => setReference(null)} />
    </View>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.paper,
    },
    statusStrip: {
      backgroundColor: colors.surface,
    },
    body: {
      flex: 1,
    },
    scroll: {
      flex: 1,
    },
    // The content holds to the reading measure, and ends on one ruled
    // line so the page never stops between rules.
    content: {
      flexGrow: 1,
      maxWidth: measure,
      width: "100%",
      alignSelf: "center",
      paddingHorizontal: pageGutter,
    },
  }),
});
