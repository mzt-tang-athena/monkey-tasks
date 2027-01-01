import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tickSounds } from "@/lib/tick-sounds";

const folder = join(
  import.meta.dirname,
  "../../modules/tick-feedback/android/src/main/res/raw",
);

const files = tickSounds.flatMap(({ file }) => file ?? []);

describe.each(files)("%s.wav", (file) => {
  const wav = readFileSync(join(folder, `${file}.wav`));
  const rate = wav.readUInt32LE(24);
  const samples = Array.from({ length: (wav.length - 44) / 2 }, (_, index) =>
    wav.readInt16LE(44 + index * 2),
  );

  it("lasts under a quarter of a second", () => {
    expect(samples.length / rate).toBeLessThan(0.25);
  });

  it("starts and ends in silence, so neither edge clicks", () => {
    const edge = Math.round(rate / 4000);
    const loudest = Math.max(...samples.map(Math.abs));
    for (const sample of [...samples.slice(0, edge), ...samples.slice(-edge)]) {
      expect(Math.abs(sample)).toBeLessThan(loudest * 0.05);
    }
  });
});
