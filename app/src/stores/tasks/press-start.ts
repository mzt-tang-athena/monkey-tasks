import { Platform } from "react-native";
import { defaultAdapter } from "@/lib/vault/default-adapter";
import { resumePresses } from "./alert-actions";

/**
 * Every JavaScript start runs the presses a kill left waiting. A
 * killed app starts a host with no screen for the press, and a live
 * host runs this once as its scripts load, so both cover a press that
 * was killed mid-write. Press files exist on Android alone.
 */
if (Platform.OS === "android") {
  void resumePresses(defaultAdapter());
}
