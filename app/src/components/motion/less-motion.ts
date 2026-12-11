import { useReducedMotion } from "react-native-reanimated";

export function useLessMotion(): boolean {
  return useReducedMotion();
}
