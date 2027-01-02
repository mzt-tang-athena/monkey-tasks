import * as React from "react";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useProgress } from "@/lib/motion/progress";
import { motion } from "@/lib/motion/tokens";
import { Icon } from "./icon";

export function FoldChevron({ open, size }: { open: boolean; size?: number }) {
  const turn = useProgress(open, { ms: motion.ms.settle });
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${-90 + 90 * turn.value}deg` }],
  }));
  return (
    <Animated.View style={style}>
      <Icon name="chevron-down" color="inkMuted" size={size} />
    </Animated.View>
  );
}
