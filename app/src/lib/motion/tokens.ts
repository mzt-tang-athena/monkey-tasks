import { Easing } from "react-native-reanimated";

/** How a drag source waits before it lifts: a row inside a scroller, a
    pill in free space, or a grip that lifts at once. */
export type HoldKind = "row" | "pill" | "grip";

export const motion = {
  ms: {
    tap: 120,
    return: 180,
    settle: 220,
    landing: 220,
    tickWash: 320,
    celebrate: 520,
    landWash: 600,
    sheet: 220,
    menu: 140,
    longPress: 450,
    secondTap: 400,
  },
  /** Elements entering decelerate into place. One curve for the app. */
  easeOut: Easing.bezier(0.16, 1, 0.3, 1),
  /** A surface that slides into place settles on this spring. */
  spring: {
    pane: { damping: 22, stiffness: 240, mass: 0.9 },
  },
  /** The distance and the speed a pull must reach to act. */
  pull: {
    activate: 12,
    commit: 56,
    failX: 24,
  },
  swipe: {
    slop: 12,
    commit: 80,
    /** px/s. A release this fast turns the page under the threshold. */
    flick: 500,
    rubber: 0.28,
    rubberMax: 48,
  },
  /** The bar's Add button under a finger. It sits 44pt tall at the
      window's edge, so its commit fits the room below and beside it,
      and its own travel is a hint of motion rather than a drag. */
  addButton: {
    /** The travel a swipe needs to act, in points. */
    commit: 24,
    /** The furthest the button travels under a finger, in points. */
    nudge: 12,
    /** The share of the finger's travel it takes. */
    share: 0.28,
  },
  hold: {
    row: 300,
    pill: 120,
    grip: 0,
    /** The hold tint waits this long, so a scroll fails the pan first. */
    cue: 80,
    slop: 8,
  },
  split: {
    /** The shortest either pane may go: one 44pt row, which is also
        the list's section head and the grip's own target. It keeps a
        pane legible and the grip whole at either edge. */
    minPane: 44,
  },
} as const;

/** The browser keeps the pans a hold kind leaves free, so a row in a
    scroller still scrolls and a grip claims every touch. */
export const holds: Record<HoldKind, { ms: number; touchAction: "pan-y" | "none" }> = {
  row: { ms: motion.hold.row, touchAction: "pan-y" },
  pill: { ms: motion.hold.pill, touchAction: "pan-y" },
  grip: { ms: motion.hold.grip, touchAction: "none" },
};
