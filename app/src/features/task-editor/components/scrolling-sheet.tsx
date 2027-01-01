import * as React from "react";
import { StyleSheet, View } from "react-native";
import { MotionScrollView, type MotionScrollRef } from "@/components/motion/scroll-view";
import { Sheet } from "@/components/ui/sheet";
import { useClampedHeight } from "@/hooks/use-clamped-height";
import { sheetGap } from "@/theme/tokens";
import type { WriteState } from "../lib/session";

export function ScrollingSheet({
  room,
  write,
  children,
  ...sheet
}: React.ComponentProps<typeof Sheet> & { room: number; write: WriteState }) {
  const { height, onLayout } = useClampedHeight(room);
  const scroller = React.useRef<MotionScrollRef>(null);
  React.useEffect(() => {
    if (write.kind === "failed") {
      scroller.current?.scrollTo({ y: 0, animated: false });
    }
  }, [write]);

  return (
    <Sheet {...sheet}>
      <MotionScrollView
        ref={scroller}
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
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: sheetGap,
  },
});
