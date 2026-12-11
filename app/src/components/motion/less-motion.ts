import { useReducedMotion } from "react-native-reanimated";

/**
 * The system's ask for less motion, as one boolean. Reanimated reads
 * the switch once, at load, so a feature reads what every motion
 * surface reads. Features write no worklet (ADR 0046), so they read
 * this instead of the platform hook.
 */
export function useLessMotion(): boolean {
  return useReducedMotion();
}
