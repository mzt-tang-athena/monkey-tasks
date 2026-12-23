import * as React from "react";
import { View } from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import { motion } from "@/lib/motion/tokens";
import { toJS } from "./internal/bridge";
import { withTouchAction } from "./internal/gesture";

/**
 * A stretch of screen that a tap acts on but that is no control, such
 * as the Journal header, where a tap ends the writing session. It is a
 * plain view under a tap gesture, so it takes no keyboard focus and has
 * no role. A keyboard skips it, and TalkBack reads what it holds.
 *
 * A `Pressable` would not do. On Android its native button is always
 * focusable, whatever `accessible` says, and Android draws its default
 * focus highlight on it. On the web it takes a tab stop. A real control
 * keeps `Pressable` (ADR 20261112-control-focus-ring).
 *
 * The tap fails once the finger travels past the hold's slop, so a
 * drag that starts here does nothing. A hold past gesture handler's
 * tap limit, half a second, is no tap either. A vertical pan stays
 * with the page on the web.
 */
export function TapArea({
  onTap,
  testID,
  children,
}: {
  onTap: () => void;
  testID?: string;
  children: React.ReactNode;
}) {
  const tap = useTapGesture(
    withTouchAction("pan-y", {
      maxDistance: motion.hold.slop,
      onActivate: () => {
        "worklet";
        toJS(onTap);
      },
    }),
  );
  return (
    <GestureDetector gesture={tap}>
      <View testID={testID}>{children}</View>
    </GestureDetector>
  );
}
