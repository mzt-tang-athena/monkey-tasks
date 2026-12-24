import { Platform } from "react-native";
import { defaultAdapter } from "./default-adapter";
import { runInLane } from "./lane";
import { healTornNotes } from "./planned-writes";

if (Platform.OS === "android") {
  void runInLane("heal torn notes", defaultAdapter(), healTornNotes);
}
