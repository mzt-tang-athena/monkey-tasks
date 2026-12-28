import * as React from "react";
import { StyleSheet, View } from "react-native";
import { MotionScrollView } from "@/components/motion/scroll-view";
import { useClampedHeight } from "@/hooks/use-clamped-height";
import { sheetGap } from "@/theme/tokens";

export function SheetScroll({ room, children }: { room: number; children: React.ReactNode }) {
  const { height, onLayout } = useClampedHeight(room);
  return (
    <MotionScrollView
      testID="task-scroll"
      style={{ height, maxHeight: room }}
      scrollEnabled={height === room}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.content} onLayout={onLayout}>
        {children}
      </View>
    </MotionScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: sheetGap,
  },
});
