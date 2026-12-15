import * as React from "react";
import { StyleSheet, View } from "react-native";
import type { TaskItem } from "@/types/task";
import { TaskRow } from "@/components/task-row";
import { SectionHeader } from "@/components/ui/section-header";
import { PlanDrag } from "@/features/planner/lib/plan-drag";
import { spacing } from "@/theme/tokens";
import { usePlannerList } from "./planner-list-context";
import { RowSeparator } from "./row-separator";
import { TaskPills } from "./task-pills";
import { rowKey } from "@/stores/tasks/rows";

/**
 * The optional rows under a day's owed rows: a quiet header, then the
 * quests. It is the one place the planner groups an optional item, so
 * Day, the picked month day and Today all read the same rule.
 */
export function OptionalGroup({ tasks }: { tasks: TaskItem[] }) {
  const { toggle, open, taskForm } = usePlannerList();
  if (tasks.length === 0) {
    return null;
  }
  return (
    <View testID="optional-group" style={styles.group}>
      <SectionHeader label="Optional" count={tasks.length} tone="muted" />
      {taskForm === "pills" ? (
        <TaskPills tasks={tasks} />
      ) : (
        <View>
          {tasks.map((task, index) => (
            <React.Fragment key={rowKey(task.id)}>
              {index > 0 ? <RowSeparator /> : null}
              <PlanDrag.Source
                payload={task}
                hold="row"
                testID={`task-source:${task.name}`}
              >
                <TaskRow task={task} onToggle={toggle} onOpen={open} />
              </PlanDrag.Source>
            </React.Fragment>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: spacing.xs,
  },
});
