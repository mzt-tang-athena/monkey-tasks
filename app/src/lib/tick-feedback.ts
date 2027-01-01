import TickFeedback from "tick-feedback";
import { tickSounds, type TickSound } from "@/lib/tick-sounds";

function quietly(run: () => void): void {
  try {
    run();
  } catch {
    return;
  }
}

export function loadTickSounds(): void {
  quietly(() =>
    TickFeedback.loadSounds(tickSounds.flatMap(({ file }) => file ?? [])),
  );
}

export function playTickSound(sound: TickSound): void {
  const file = tickSounds.find(({ key }) => key === sound)?.file;
  if (file != null) {
    quietly(() => TickFeedback.playSound(file));
  }
}

export function buzzTick(): void {
  quietly(() => TickFeedback.buzz());
}
