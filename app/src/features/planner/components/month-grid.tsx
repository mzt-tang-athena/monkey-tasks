import * as React from "react";
import { StyleSheet, Text, View, type ViewProps } from "react-native";
import type { TaskItem } from "@/types/task";
import { Pressable } from "@/components/ui/pressable";
import { addDays, dayOfWeek, isoOf, isSameDay, weekOrder } from "@/utils/dates";
import { occurrencesBetween } from "@/lib/recurrence";
import { isDone, startOfMonth } from "@/features/planner/model";
import { PlanDrag } from "@/features/planner/lib/plan-drag";
import { MONTHS, WEEKDAYS, WEEKDAYS_FULL } from "@/features/planner/lib/labels";
import { isOptional } from "@/lib/work-rules";
import { useSetting } from "@/lib/settings-store";
import { fonts, radius, spacing, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";

/** The tapped day, tagged with the month it belongs to. The
    container holds it, so a new month from the strip invalidates the
    pick without an effect. */
export type PickedDay = { key: string; day: Date } | null;

/** One month: the title and the grid card. The pager keeps a live copy
    in its centre cell and a still copy in the cell the finger travels
    toward; only the live one takes taps and drops, so the still copy
    looks the same without owning the gesture. */
export function MonthGrid({
  viewMonth,
  tasks,
  today,
  picked,
  interactive,
  onPick,
}: {
  viewMonth: Date;
  tasks: TaskItem[];
  today: Date;
  /** The container owns the pick; the grid only renders it. */
  picked: PickedDay;
  /** False for a neighbour page: it shows the month, it does not
      answer taps or accept drops. */
  interactive: boolean;
  onPick?: (day: Date) => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const [weekStart] = useSetting("weekStart");
  const [showQuests] = useSetting("showQuests");
  const year = viewMonth.getFullYear();
  const monthIdx = viewMonth.getMonth();
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const lead = dayOfWeek(startOfMonth(viewMonth), weekStart);

  // One rule pass per task over the whole grid, lead blanks included.
  // The range ends at the close of the last week row, so trailing
  // cells keep their marks if the grid ever pads them. A cell keeps one
  // owed count and one quest count, never a third mark.
  const marks = React.useMemo(() => {
    const year = viewMonth.getFullYear();
    const monthIdx = viewMonth.getMonth();
    const lead = dayOfWeek(startOfMonth(viewMonth), weekStart);
    const days = new Date(year, monthIdx + 1, 0).getDate();
    const gridStart = addDays(startOfMonth(viewMonth), -lead);
    const gridEnd = addDays(gridStart, Math.ceil((lead + days) / 7) * 7 - 1);
    const tally: Record<string, { owed: number; quests: number }> = {};
    for (const task of tasks) {
      if (isDone(task)) {
        continue;
      }
      const optional = isOptional(task);
      for (const day of occurrencesBetween(task, gridStart, gridEnd)) {
        const key = isoOf(day);
        const mark = tally[key] ?? { owed: 0, quests: 0 };
        if (optional) {
          mark.quests += 1;
        } else {
          mark.owed += 1;
        }
        tally[key] = mark;
      }
    }
    return tally;
  }, [tasks, viewMonth, weekStart]);

  // Six rows, always: a month that needs five pads with trailing
  // blanks, so the card is the same height every month and the pane
  // below never jumps when the month changes.
  const cells: (Date | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from(
      { length: daysInMonth },
      (_, index) => new Date(year, monthIdx, index + 1),
    ),
  ];
  while (cells.length < 42) {
    cells.push(null);
  }

  return (
    <View style={styles.root}>
      {/* Only the live month carries the test id: the pager also draws
          the month beside it while a swipe travels. */}
      <Text testID={interactive ? "month-title" : undefined} style={styles.title}>
        {MONTHS[monthIdx]} {year}
      </Text>
      <View style={styles.card}>
        <View
          testID={interactive ? "month-weekdays" : undefined}
          style={styles.head}
        >
          {weekOrder(WEEKDAYS, weekStart).map((name) => (
            <Text key={name} style={styles.headCell}>
              {name[0]}
            </Text>
          ))}
        </View>
        <GridBody
          interactive={interactive}
          cells={cells}
          picked={picked}
          today={today}
          marks={marks}
          showQuests={showQuests === "on"}
          onPick={onPick}
          label={`${MONTHS[monthIdx]} ${year}`}
        />
      </View>
    </View>
  );
}

function GridBody({
  interactive,
  cells,
  picked,
  today,
  marks,
  showQuests,
  onPick,
  label,
}: {
  interactive: boolean;
  cells: (Date | null)[];
  picked: PickedDay;
  today: Date;
  marks: Record<string, { owed: number; quests: number }>;
  showQuests: boolean;
  onPick?: (day: Date) => void;
  label: string;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const rows: React.ReactNode[] = [];
  for (let start = 0; start < cells.length; start += 7) {
    const week = cells.slice(start, start + 7).map((day, offset) => {
      const index = start + offset;
      if (day == null) {
        return <View key={`blank-${index}`} style={styles.cell} />;
      }
      const selected = isSameDay(day, picked?.day ?? null);
      const cellStyle = [
        styles.cell,
        selected && styles.cellPicked,
        isSameDay(day, today) && styles.cellToday,
      ];
      const mark = marks[isoOf(day)] ?? { owed: 0, quests: 0 };
      const quests = showQuests ? mark.quests : 0;
      const parts: string[] = [];
      if (mark.owed > 0) {
        parts.push(mark.owed === 1 ? "1 task" : `${mark.owed} tasks`);
      }
      if (quests > 0) {
        parts.push(quests === 1 ? "1 quest" : `${quests} quests`);
      }
      const name = `${WEEKDAYS_FULL[day.getDay()]} ${day.getDate()}${
        parts.length === 0 ? "" : `, ${parts.join(", ")}`
      }`;
      const face = (
        <>
          <Text style={[styles.num, isSameDay(day, today) && styles.numToday]}>
            {day.getDate()}
          </Text>
          {/* The mark slot is always reserved, so every number sits on
              one baseline with or without a mark. One filled dot for
              owed work, one hollow ring for quests, at most. */}
          <View style={styles.dotSlot}>
            {mark.owed > 0 ? <View style={styles.dot} testID="month-dot" /> : null}
            {quests > 0 ? <View style={styles.ring} testID="month-ring" /> : null}
          </View>
        </>
      );
      if (!interactive) {
        return (
          <View key={day.getTime()} style={cellStyle}>
            {face}
          </View>
        );
      }
      return (
        <Pressable
          key={day.getTime()}
          style={({ pressed }) => [...cellStyle, pressed && styles.pressed]}
          onPress={() => onPick?.(day)}
          // React Native's Role type omits the grid roles. The browser
          // reads the name as given.
          role={"gridcell" as ViewProps["role"]}
          aria-selected={selected}
          accessibilityLabel={name}
        >
          {face}
        </Pressable>
      );
    });
    // A week with no day at all is padding, not a row of the grid. An
    // empty row would fail the grid's required-child rule.
    const empty = cells.slice(start, start + 7).every((day) => day == null);
    rows.push(
      <View key={`week-${start}`} role={empty ? undefined : "row"} style={styles.row}>
        {week}
      </View>,
    );
  }
  if (!interactive) {
    return (
      <View style={styles.grid} aria-hidden>
        {rows}
      </View>
    );
  }
  return (
    <PlanDrag.Grid
      columns={7}
      rows={6}
      cells={cells.map((day) => (day == null ? null : { kind: "day", iso: isoOf(day) }))}
      style={styles.grid}
      role="grid"
      aria-label={label}
    >
      {rows}
    </PlanDrag.Grid>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    // The page keeps its content height inside the pager's stretch.
    // The title sits one step over the card.
    root: {
      flexGrow: 1,
      flexShrink: 0,
      gap: spacing.s,
    },
    pressed: {
      backgroundColor: colors.pressed,
    },
    title: {
      fontSize: 13,
      lineHeight: 16,
      fontFamily: fonts.body,
      color: colors.inkMuted,
      textTransform: "uppercase",
      letterSpacing: 1.5,
    },
    card: {
      flexGrow: 1,
      backgroundColor: colors.surface,
      borderRadius: radius,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.hairline,
      paddingHorizontal: spacing.xs,
      paddingVertical: spacing.m,
    },
    head: {
      flexDirection: "row",
    },
    headCell: {
      flex: 1,
      textAlign: "center",
      fontSize: 11,
      lineHeight: 14,
      fontFamily: fonts.body,
      color: colors.inkMuted,
      fontWeight: "600",
    },
    grid: {
      flexDirection: "column",
      flexGrow: 1,
    },
    // A row is as tall as one of its square cells, and shares any spare
    // height a hidden task list leaves. The cell stays square and
    // centers in its row: an aspect ratio on the row would stretch its
    // width with its height on Android.
    row: {
      flexDirection: "row",
      flexGrow: 1,
      alignItems: "center",
    },
    cell: {
      flex: 1,
      aspectRatio: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
      borderRadius: radius,
    },
    cellPicked: {
      backgroundColor: colors.accentSoft,
    },
    cellToday: {
      backgroundColor: colors.accentSoft,
    },
    num: {
      fontSize: 14,
      lineHeight: 18,
      fontFamily: fonts.body,
      color: colors.inkMuted,
    },
    numToday: {
      color: colors.accent,
      fontWeight: "700",
    },
    dotSlot: {
      height: 5,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
    },
    dot: {
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.accent,
    },
    ring: {
      width: 5,
      height: 5,
      borderRadius: 3,
      borderWidth: 1,
      borderColor: colors.inkMuted,
      backgroundColor: "transparent",
    },
  }),
});
