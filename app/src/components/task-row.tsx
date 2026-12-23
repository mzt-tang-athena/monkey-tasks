import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import type { TaskItem } from "@/types/task";
import { useTickBurst } from "@/components/motion/celebration";
import { timing } from "@/lib/motion/progress";
import { motion } from "@/lib/motion/tokens";
import { taskIsDone } from "@mzt-tang-athena/schemas";
import { spacing, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import { Pressable } from "./ui/pressable";
import { TaskRowFace, taskRowLabel, useTaskRowFace } from "./task-row-face";

/**
 * The live task row: `TaskRowFace` with the toggle, the open press,
 * and the tick. A tick plays once per burst: a tap during the run
 * re-arms it from where it stands, so the wash keeps falling and its
 * completion (which ends the row's hold, ADR 0034) lands 320 ms after
 * the last tap. No two-way clock and no timer runs beside it. A row
 * already done at mount plays nothing.
 *
 * A press on the open circle also asks for a burst at the circle's
 * place (ADR 20261116-completion-celebration). The press decides, not
 * the data: an undo, a sync or a reload never presses, so it never
 * celebrates.
 */
function TaskRowBase({
  task,
  onToggle,
  onOpen,
  onTickSettled,
  grip,
  /** "under" puts the time below the name; "right" adds a planner gutter. */
  timeAlign = "under",
  copy = false,
  blockedBy,
}: {
  task: TaskItem;
  onToggle?: (task: TaskItem) => void;
  /** A press on the body opens the task; the circle stays the toggle. */
  onOpen?: (task: TaskItem) => void;
  /** The tick's animation ended, so the row's hold can let go. */
  onTickSettled?: (task: TaskItem) => void;
  /** The reorder handle, when the row can be picked up. */
  grip?: React.ReactNode;
  timeAlign?: "under" | "right";
  /** A still copy of a live row: a swipe preview or a drag ghost. A
      copy carries no test id, so the id finds the live row only. */
  copy?: boolean;
  /** The deed's first open blocker, named under the row. */
  blockedBy?: string | null;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const { faceStyles } = useTaskRowFace();
  const [hot, setHot] = React.useState(false);
  // The store is optimistic: a tap flips this row's data in the same
  // frame. The row reads that data and nothing else, so a fast tick,
  // untick, tick sequence has one source of truth.
  const done = task.data != null && taskIsDone(task.data);
  const { ref: tickRef, play: celebrate } = useTickBurst(done);

  // `active` gates the tick's styles: 1 while a run plays, 0 at rest.
  // It keeps an untick from playing the tick backwards, and keeps a row
  // that mounts done at rest. It is a shared value, so the commit does
  // not render for it.
  const active = useSharedValue(0);
  // The run's own clock, 0 to 1. A run only ever moves it forward, so
  // the wash falls until the burst ends.
  const tick = useSharedValue(0);
  const wasDone = React.useRef(done);
  const run = React.useRef<number | null>(null);
  const runs = React.useRef(0);
  // The completion can land after a later render, so it reads the task
  // and the callback current then.
  const latest = React.useRef({ task, onTickSettled });
  React.useLayoutEffect(() => {
    latest.current = { task, onTickSettled };
  });

  const finish = React.useCallback(
    (id: number) => {
      if (run.current !== id) {
        return;
      }
      run.current = null;
      active.set(0);
      // Clear the gate first, then the clock, so no frame shows the
      // wash at full strength.
      tick.set(0);
      latest.current.onTickSettled?.(latest.current.task);
    },
    [active, tick],
  );

  React.useLayoutEffect(() => {
    if (done && !wasDone.current) {
      runs.current += 1;
      const id = runs.current;
      run.current = id;
      active.set(1);
      // A run already playing gives way here: the clock starts from
      // where it stands, never from 0, so a fast second tap does not
      // replay the wash.
      tick.set(timing(1, motion.ms.tickWash, () => finish(id)));
    }
    if (!done) {
      active.set(0);
    }
    wasDone.current = done;
  }, [done, active, tick, finish]);

  // A row that leaves mid-tick still ends its hold, as `useProgress`
  // did.
  React.useEffect(
    () => () => {
      if (run.current !== null) {
        run.current = null;
        active.set(0);
        tick.set(0);
        latest.current.onTickSettled?.(latest.current.task);
      }
    },
    [active, tick],
  );

  // The tick acknowledges the tap; it is not a colour change.
  const pop = useAnimatedStyle(() => ({
    transform: [
      {
        scale:
          active.value === 1
            ? 0.9 + 0.1 * Math.min(1, tick.value / 0.375)
            : 1,
      },
    ],
  }));
  const glyph = useAnimatedStyle(() => ({
    transform: [
      {
        scale:
          active.value === 1
            ? 0.6 + 0.4 * Math.min(1, tick.value / 0.375)
            : 1,
      },
    ],
  }));
  const wash = useAnimatedStyle(() => ({
    opacity: active.value === 1 ? 0.9 * (1 - tick.value) : 0,
  }));

  const press = () => {
    celebrate();
    onToggle?.(task);
  };

  // The circle is the ONLY toggle. It top-anchors to the FIRST text
  // line: 24pt circle on a 24pt line box, so wrapped lines flow
  // beneath without moving it (Google Tasks' rule).
  const toggle = (
    <Animated.View style={pop}>
      <View ref={tickRef} style={styles.tickSlot}>
        <Pressable
        style={({ pressed }) => [
          styles.tickBox,
          pressed && styles.tickBoxPressed,
        ]}
        onPress={press}
        disabled={onToggle == null}
        onHoverIn={() => setHot(true)}
        onHoverOut={() => setHot(false)}
        accessibilityLabel={
          blockedBy == null ? task.name : `${task.name}, blocked by ${blockedBy}`
        }
        accessibilityRole="checkbox"
        aria-checked={done}
      >
        {/* The box is the 44pt target; the circle inside keeps its 24pt
            mark, and the negative margin keeps the row's layout. */}
        <View
          style={[
            faceStyles.circle,
            done && faceStyles.circleDone,
            hot && !done && styles.circleHot,
          ]}
        >
          {/* The glyph travels on its own, so it lands on a circle that
              is already filling rather than riding it. */}
          {done ? (
            <Animated.View style={glyph}>
              <Text style={faceStyles.check}>{"✓"}</Text>
            </Animated.View>
          ) : null}
        </View>
        </Pressable>
      </View>
    </Animated.View>
  );

  // The text beside the circle opens the task when the caller wants
  // that.
  const renderText =
    onOpen == null
      ? undefined
      : (content: React.ReactNode) => (
          <Pressable
            style={({ pressed }) => [
              faceStyles.text,
              styles.bodyTarget,
              pressed && styles.bodyPressed,
            ]}
            onPress={() => onOpen(task)}
            accessibilityRole="button"
            accessibilityLabel={taskRowLabel(task, done, blockedBy)}
          >
            {content}
          </Pressable>
        );

  return (
    <View
      testID={copy ? undefined : `task-row:${task.name}`}
      style={styles.row}
    >
      <View style={styles.body}>
        <Animated.View
          pointerEvents="none"
          style={[styles.wash, wash]}
        />
        <TaskRowFace
          task={task}
          done={done}
          timeAlign={timeAlign}
          toggle={toggle}
          renderText={renderText}
          blockedBy={blockedBy}
        />
      </View>
      {grip}
    </View>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
    },
    body: {
      flex: 1,
    },
    wash: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.accentSoft,
    },
    // The circle's 24pt slot in the row, and the 44pt press box that
    // centers on it without widening the row.
    tickSlot: {
      width: 24,
      height: 24,
      position: "relative",
    },
    tickBox: {
      position: "absolute",
      left: -10,
      top: -10,
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    tickBoxPressed: {
      opacity: 0.7,
    },
    circleHot: {
      backgroundColor: colors.pressed,
    },
    // The row's vertical padding moves here, so the press box is 44 tall
    // for a one-line name and the row keeps its height.
    bodyTarget: {
      minHeight: 44,
      paddingVertical: spacing.m,
      justifyContent: "center",
    },
    bodyPressed: {
      opacity: 0.6,
    },
  }),
});

/**
 * Rows are pure over their task. A tick replaces one row, so the rest
 * must not re-render; the store keeps every other row's identity.
 */
export const TaskRow = React.memo(TaskRowBase);
