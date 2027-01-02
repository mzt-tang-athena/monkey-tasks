import * as React from "react";
import {
  Keyboard,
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
import { BottomBar } from "@/components/bottom-bar/bottom-bar";
import { useBarSpace } from "@/components/bottom-bar/bar-space";
import { useLessMotion } from "@/components/motion/less-motion";
import { MotionScrollView, type MotionScrollRef } from "@/components/motion/scroll-view";
import { TapArea } from "@/components/motion/tap-area";
import { ErrorState, LoadingState } from "@/components/ui/list-states";
import { Toast, ToastFloor } from "@/components/ui/toast";
import type { UnsavedEntry } from "@/lib/unsaved/queue";
import { useReportUnsaved } from "@/lib/unsaved/use-report-unsaved";
import { VaultPrompt } from "@/components/ui/vault-prompt";
import { useToday } from "@/hooks/use-today";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { doneLog } from "@/lib/journal/done";
import { journalPage } from "@/lib/journal/format";
import { drawWaiting } from "@/lib/journal/writing";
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
import { useJournalWriting, type JournalFailure } from "./hooks/use-journal-writing";
import { grewFromFold, growthScroll, type FoldTap } from "./lib/follow";
import { STICK_SLOP } from "./lib/page-grid";

function unsavedLine({ retry, dismiss, ...failure }: JournalFailure): UnsavedEntry {
  return {
    ...failure,
    key: "journal",
    actions: [
      { label: "Retry", accessibilityLabel: "retry the line", onPress: retry },
      { label: "Dismiss", accessibilityLabel: "dismiss the failure", onPress: dismiss },
    ],
  };
}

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
  const today = isoOf(useToday());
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
  const writing = useJournalWriting(today, isFood);
  const { day, failure } = writing;
  useReportUnsaved("journal", failure == null ? [] : [unsavedLine(failure)]);
  useJournalNote(today);
  const read = useJournalNote(day);
  const refresh = useRefreshJournal();
  const grantFolder = useGrantFolder(day);
  const bar = useBarSpace();
  const focused = useIsFocused();
  const keyboard = useKeyboardState((state) => state.height);
  const toastFloor = React.useContext(ToastFloor);

  // The page is derived from the note's text on every read of it, so
  // there is no second copy of the journal anywhere.
  const page = React.useMemo(
    () => journalPage(day, read.text),
    [day, read.text],
  );
  const follow = writing.follow;
  React.useEffect(() => {
    follow(page.blocks);
  }, [follow, page.blocks]);
  const { waiting } = writing;
  const shown = React.useMemo(
    () => drawWaiting(page, read.text, waiting, isFood),
    [isFood, page, read.text, waiting],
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

  const scroller = React.useRef<MotionScrollRef>(null);
  const stick = React.useRef(true);
  const foldTap = React.useRef<FoldTap | null>(null);
  const size = React.useRef({ height: 0, view: 0, y: 0 });
  const reduced = useLessMotion();
  const line = writing.editor != null;
  const session = writing.session;

  const scrollToEnd = React.useCallback((animated: boolean) => {
    scroller.current?.scrollToEnd({ animated });
  }, []);

  const readStick = React.useCallback(() => {
    const { height, view, y } = size.current;
    stick.current = height - y - view <= STICK_SLOP;
  }, []);

  const onContentSizeChange = React.useCallback(
    (_width: number, height: number) => {
      size.current.height = height;
      const folded = grewFromFold(foldTap.current, { done, session });
      foldTap.current = null;
      const growth = growthScroll({
        atEnd: stick.current,
        lineOpen: line,
        reducedMotion: reduced,
        folded,
      });
      if (growth !== "none") {
        scrollToEnd(growth === "slide");
      } else if (folded) {
        readStick();
      }
    },
    [scrollToEnd, readStick, done, session, line, reduced],
  );

  const onScroll = React.useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      size.current.y = event.nativeEvent.contentOffset.y;
      readStick();
    },
    [readStick],
  );

  // The keyboard covers the bar and the page's bottom. The content takes
  // that room back, so the line being written can scroll clear of it.
  const hidden = Math.max(0, Math.max(keyboard, toastFloor) - (bar?.height ?? 0));
  const [editorY, setEditorY] = React.useState(0);
  const leavesLine = React.useRef(false);
  React.useEffect(() => {
    leavesLine.current = false;
  }, [session]);
  React.useEffect(() => {
    if (keyboard <= 0) {
      leavesLine.current = false;
      return;
    }
    if (leavesLine.current) {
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
  const onFold = React.useCallback(() => {
    close();
    Keyboard.dismiss();
    leavesLine.current = true;
    foldTap.current = {
      done,
      session,
      overflowed: size.current.height > size.current.view,
    };
  }, [close, done, session]);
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
      <TapArea onTap={writing.close} testID="journal-header">
        <JournalHeader day={day} foodCount={shown.food.length} />
      </TapArea>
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
              page={shown}
              editor={writing.editor}
              session={writing.session}
              caret={writing.caret}
              clock={writing.clock}
              references={references.notes}
              done={done}
              inView={focused}
              onFold={onFold}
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
      {writing.toast != null && !taskEditor.showing ? (
        <Toast
          message={writing.toast.message}
          quote={writing.toast.quote}
          bottom={(bar?.height ?? 0) + spacing.s}
          actions={[
            {
              label: "Dismiss",
              accessibilityLabel: "dismiss the message",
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
