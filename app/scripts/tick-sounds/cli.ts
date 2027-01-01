import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { toWav, voices } from "./synth";

const folder = join(
  import.meta.dirname,
  "../../modules/tick-feedback/android/src/main/res/raw",
);

for (const [name, voice] of Object.entries(voices)) {
  writeFileSync(join(folder, `tick_${name}.wav`), toWav(voice));
}
