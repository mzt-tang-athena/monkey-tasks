import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/ui/pressable";
import type { DoneLog, DoneTask, Layout } from "@/lib/journal/done";
import {
  keptTimeline,
  layoutOf,
  splitTimeline,
  timelineOf,
} from "@/lib/journal/done";
import type { DoneRun, PageItem } from "@/lib/journal/fold";
import type { JournalBlock, JournalPage } from "@/lib/journal/format";
import type { EditorState } from "@/lib/journal/writing";
import { fieldPlace, foreignLines } from "@/lib/journal/writing";
import { journal, spacing, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import type { ReferenceNote } from "@/types/reference";
import { useFolds } from "@/features/journal/hooks/use-folds";
import { foldWords } from "@/features/journal/lib/labels";
import { BlockEditor } from "./block-editor";
import { DoneRow } from "./done-row";
import { EntryRow } from "./entry-row";
import { FoldLine } from "./fold-line";
import { PaperRules } from "./paper-rules";

/**
 * The ruled page. It fills the space under the heading, so the rules
 * reach the bottom on a quiet day, and it draws them behind the text.
 *
 * Blocks sit one `journal.line` apart, which reads as one blank ruled
 * line. The session's field takes the place of the block it edits, or
 * the bottom line for a new one, so the page never shows the same line
 * twice. The blank rules under the last block are the page's own tap
 * target: a tap starts writing, and the first empty rule says so.
 *
 * Today's ticks join the page without becoming part of the note. A
 * tick with a time sits in the timeline by its clock, and one with a
 * date alone sits in the "Done today" group under the day's title. A
 * tick never owns a block target, so it moves no edit (ADR
 * 20261127-journal-tap-to-write).
 */
export function JournalPaper({
  page,
  editor,
  session,
  caret,
  clock,
  references,
  done,
  inView,
  onFold,
  onStart,
  onEdit,
  onText,
  onReturn,
  onBlur,
  onEditorLayout,
  onReference,
  onOpenTask,
}: {
  page: JournalPage;
  editor: EditorState | null;
  /** Bumped when a session opens, so the field takes focus. */
  session: number;
  /** Where the caret lands when the session opens. */
  caret: number | null;
  /** The live clock, for a new block's rail. */
  clock: string;
  /** The References folder's notes, for the `@` list. */
  references: ReferenceNote[] | null;
  /** Today's ticked tasks, read from the task store. */
  done: DoneLog;
  inView: boolean;
  onFold: () => void;
  onStart: () => void;
  onEdit: (blocks: JournalBlock[], ordinal: number, line: number) => void;
  onText: (text: string) => void;
  onReturn: (text: string) => void;
  onBlur?: () => void;
  onEditorLayout?: (y: number) => void;
  onReference: (name: string) => void;
  /** Opens the task editor for a ticked task. */
  onOpenTask: (id: string) => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const [height, setHeight] = React.useState(0);

  const open = editor != null;
  const log = useHeldWhile(done, open, page.day);
  const live = React.useMemo(
    () => timelineOf(page.blocks, log.timed),
    [page.blocks, log.timed],
  );
  // A line that is open never has a row above it move. The order the
  // page had when the line opened holds until it closes, so a save that
  // lands a block cannot send the line past a tick. The page settles
  // into the real order once no thumb is on a field.
  const [kept, setKept] = React.useState<{ day: string; layout: Layout } | null>(null);
  if (open && kept?.day !== page.day) {
    setKept({ day: page.day, layout: layoutOf(live) });
  } else if (!open && kept != null) {
    setKept(null);
  }
  const timeline = React.useMemo(
    () => (kept == null ? live : keptTimeline(kept.layout, page.blocks)),
    [kept, live, page.blocks],
  );
  const editing = React.useMemo(
    () => fieldPlace(editor, page.blocks),
    [editor, page.blocks],
  );
  const visit = inView ? page.day : null;
  const timed = useFolds(timeline, visit);
  const dateOnly = React.useMemo(
    () => log.dateOnly.map((row) => ({ kind: "done" as const, row })),
    [log.dateOnly],
  );
  const doneToday = useFolds(dateOnly, visit);
  const [firstUnderLine, setFirstUnderLine] = React.useState<string | null>(null);
  const { above, below } = React.useMemo(() => {
    if (open) {
      return splitTimeline(timed.page, editing);
    }
    const at = timed.page.findIndex((item) => keyOf(item) === firstUnderLine);
    return at < 0
      ? { above: timed.page, below: [] }
      : { above: timed.page.slice(0, at), below: timed.page.slice(at) };
  }, [open, timed.page, editing, firstUnderLine]);
  const underLine = below.length > 0 ? keyOf(below[0]) : null;
  if (open && underLine !== firstUnderLine) {
    setFirstUnderLine(underLine);
  }
  // The block the field edits can hold lines the session does not: a
  // line another app wrote while the line is open. Those show as rows
  // beside the field, so the operator sees them and the save keeps
  // them. A tap on one opens the block, as a tap on any old line does.
  const extras = React.useMemo(() => {
    const block = editing == null ? undefined : page.blocks[editing];
    if (editor == null || block == null) {
      return null;
    }
    const left = [...block.entries];
    const rows = foreignLines(editor, block).flatMap((line) => {
      const at = left.findIndex((entry) => entry.text === line);
      return at < 0 ? [] : [left.splice(at, 1)[0]];
    });
    return rows.length === 0 ? null : { block, rows };
  }, [editor, editing, page.blocks]);

  // A tick or the group never touches a field. A line below the log
  // starts a new block, and a tick's reach runs 8 pt past its box, so
  // the one blank rule that sits between blocks keeps the two apart.
  const logAbove =
    above.length > 0
      ? above[above.length - 1].kind !== "block"
      : log.dateOnly.length > 0;
  const logBelow = below.length > 0 && below[0].kind !== "block";
  const endsOnTick =
    timeline.length > 0
      ? timeline[timeline.length - 1].kind === "done"
      : log.dateOnly.length > 0;
  const gap = <BlankRule testID="journal-gap" />;
  const fieldTime =
    editor?.target.kind === "block"
      ? editor.target.at.block.time
      : (editor?.target.time ?? null);
  const openAt = (_block: JournalBlock, ordinal: number, line: number) =>
    onEdit(page.blocks, ordinal, line);

  const field = (time: string, ticking: boolean) => (
    <View
      key="editor"
      onLayout={(event) => onEditorLayout?.(event.nativeEvent.layout.y)}
    >
      <BlockEditor
        text={editor?.text ?? ""}
        time={time}
        live={ticking}
        caret={caret}
        session={session}
        label="journal line"
        references={references}
        onChangeText={onText}
        onReturn={onReturn}
        onBlur={onBlur}
      />
    </View>
  );

  // The rows above the field, the field, then the rows below it, in
  // three stable slots. In one flat list a tap on another line moves the
  // field's index, and React unmounts it and mounts a new one, which
  // drops the native input and the keys typed before the new one takes
  // focus. A fixed index keeps the one field mounted, so the keyboard
  // never leaves it.
  const tick = (row: DoneTask) => (
    <DoneRow key={row.id} row={row} onPress={() => onOpenTask(row.id)} />
  );
  const row = (item: PageItem) => {
    switch (item.kind) {
      case "block":
        return (
          <View key={keyOf(item)}>
            <BlockRows
              block={item.block}
              ordinal={item.ordinal}
              onEdit={openAt}
              onReference={onReference}
            />
          </View>
        );
      case "done":
        return tick(item.row);
      case "run":
        return [
          <FoldLine
            key={keyOf(item)}
            words={foldWords(item.run.rows)}
            open={item.run.open}
            onPress={() => {
              onFold();
              timed.turn(item.run.key);
            }}
          />,
          ...(item.run.open ? item.run.rows.map(tick) : []),
        ];
    }
  };

  return (
    <View
      style={styles.paper}
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
    >
      <PaperRules height={height} />
      <View pointerEvents="none" style={styles.hairline} />
      <View style={styles.slot}>
        {log.dateOnly.length === 0 ? null : (
          <DoneToday
            rows={log.dateOnly}
            run={runIn(doneToday.page)}
            onTurn={(run) => {
              onFold();
              doneToday.turn(run.key);
            }}
            onOpenTask={onOpenTask}
          />
        )}
        {above.flatMap(row)}
      </View>
      {(open ? logAbove : below.length > 0 && above.length + log.dateOnly.length > 0) ? gap : null}
      {editor == null
        ? null
        : field(fieldTime ?? clock, fieldTime == null)}
      {extras == null
        ? null
        : extras.rows.map((entry) => (
            <EntryRow
              key={entry.id}
              blockTime={null}
              entry={entry}
              onPress={() =>
                onEdit(
                  page.blocks,
                  page.blocks.indexOf(extras.block),
                  extras.block.entries.indexOf(entry),
                )
              }
              onReference={onReference}
            />
          ))}
      {open && logBelow ? gap : null}
      <View style={styles.slot}>{below.flatMap(row)}</View>
      {!open && endsOnTick ? gap : null}
      <Pressable
        style={styles.blank}
        onPress={onStart}
        accessibilityRole="button"
        accessibilityLabel="Tap to write"
      >
        <View style={styles.rail} />
        <View style={styles.gutter} />
        <View style={styles.line}>
          {editor == null ? (
            <Text style={styles.hint}>Tap to write</Text>
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

/**
 * The value, except that it stays as it was while `hold` is true. The
 * log reads the task store, which can land after the note, so a row
 * joining the page would push the open field and its caret down under
 * the thumb. The page takes the new log when the session ends.
 */
function useHeldWhile<T>(value: T, hold: boolean, day: string): T {
  const [held, setHeld] = React.useState({ day, value });
  const holds = hold && held.day === day;
  if (!holds && (held.value !== value || held.day !== day)) {
    setHeld({ day, value });
  }
  return holds ? held.value : value;
}

function keyOf(item: PageItem): string {
  switch (item.kind) {
    case "block":
      return item.block.id;
    case "done":
      return item.row.id;
    case "run":
      return `run:${item.run.key}`;
  }
}

function runIn(page: PageItem[]): DoneRun | null {
  return page[0]?.kind === "run" ? page[0].run : null;
}

function BlankRule({ testID }: { testID?: string }) {
  const { styles } = useThemedStyles(makeStyles);
  return <View pointerEvents="none" style={styles.blankRule} testID={testID} />;
}

/** Today's ticks that hold a date alone, under the day's title. */
function DoneToday({
  rows,
  run,
  onTurn,
  onOpenTask,
}: {
  rows: DoneTask[];
  run: DoneRun | null;
  onTurn: (run: DoneRun) => void;
  onOpenTask: (id: string) => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const shown = run == null || run.open ? rows : [];
  return (
    <View testID="journal-done-today">
      {run == null ? (
        <View style={styles.groupRow}>
          <View style={styles.rail} />
          <View style={styles.gutter} />
          <Text style={styles.groupLabel} accessibilityRole="header">
            Done today
          </Text>
        </View>
      ) : (
        <FoldLine
          words={foldWords(rows)}
          open={run.open}
          onPress={() => onTurn(run)}
        />
      )}
      {run?.open === true ? <BlankRule /> : null}
      {shown.map((row, index) => (
        <DoneRow
          key={row.id}
          row={row}
          reach={{ above: index === 0, below: index === rows.length - 1 }}
          onPress={() => onOpenTask(row.id)}
        />
      ))}
    </View>
  );
}

/** A time line with its bullets. A block with no bullets shows its time
    alone: the note said it, so the page says it. */
function BlockRows({
  block,
  ordinal,
  onEdit,
  onReference,
}: {
  block: JournalBlock;
  ordinal: number;
  onEdit: (block: JournalBlock, ordinal: number, line: number) => void;
  onReference: (name: string) => void;
}) {
  if (block.entries.length === 0) {
    return (
      <EntryRow
        blockTime={block.time}
        entry={null}
        onPress={() => onEdit(block, ordinal, 0)}
        onReference={onReference}
      />
    );
  }
  return (
    <>
      {block.entries.map((entry, index) => (
        <EntryRow
          key={entry.id}
          blockTime={index === 0 ? block.time : null}
          entry={entry}
          onPress={() => onEdit(block, ordinal, index)}
          onReference={onReference}
        />
      ))}
    </>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    // The page fills its slot, so the rules reach the bottom of the
    // screen on a day with one line in it.
    paper: {
      flexGrow: 1,
    },
    // The page's rhythm is one `journal.line` between every row, and the
    // rows above the field, the field and the rows below it are the only
    // children between the rules, so each one owns its own gaps.
    slot: {
      gap: journal.line,
    },
    blankRule: {
      height: journal.line,
    },
    groupRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: spacing.s,
      minHeight: journal.line,
    },
    groupLabel: {
      ...type.eyebrow,
      lineHeight: journal.line,
      color: colors.inkMuted,
    },
    hairline: {
      position: "absolute",
      top: 0,
      bottom: 0,
      left: journal.rail + spacing.s,
      width: StyleSheet.hairlineWidth,
      backgroundColor: colors.accentSoft,
    },
    // The blank rules under the last block are the page's tap target.
    // The hint sits in the same three columns as a row, so it starts
    // with the text and never crosses the margin's hairline.
    blank: {
      flexGrow: 1,
      minHeight: journal.line * 2,
      flexDirection: "row",
      alignItems: "flex-start",
      gap: spacing.s,
    },
    // The margin's room in a row: the same hairline, in flow.
    gutter: {
      width: StyleSheet.hairlineWidth,
    },
    rail: {
      width: journal.rail,
    },
    line: {
      flex: 1,
    },
    hint: {
      ...type.body,
      lineHeight: journal.line,
      color: colors.inkMuted,
    },
  }),
});
