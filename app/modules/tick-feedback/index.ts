import { requireNativeModule } from "expo-modules-core";

type TickFeedback = {
  buzz(): void;
  loadSounds(files: readonly string[]): void;
  playSound(file: string): void;
};

export default requireNativeModule<TickFeedback>("TickFeedback");
