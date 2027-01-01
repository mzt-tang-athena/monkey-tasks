const sampleRate = 48_000;

type Partial = {
  hz: number;
  endHz?: number;
  glideMs?: number;
  level: number;
  decayMs: number;
  startMs?: number;
};

type Voice = {
  ms: number;
  attackMs: number;
  peak: number;
  partials: Partial[];
};

export const voices = {
  wood: {
    ms: 170,
    attackMs: 2,
    peak: 0.4,
    partials: [
      { hz: 587, level: 1, decayMs: 42 },
      { hz: 2342, level: 0.16, decayMs: 12 },
      { hz: 1174, level: 0.1, decayMs: 24 },
    ],
  },
  drop: {
    ms: 120,
    attackMs: 4,
    peak: 0.36,
    partials: [
      { hz: 480, endHz: 1080, glideMs: 70, level: 1, decayMs: 34 },
    ],
  },
  chime: {
    ms: 240,
    attackMs: 3,
    peak: 0.3,
    partials: [
      { hz: 784, level: 0.8, decayMs: 38 },
      { hz: 1175, level: 1, decayMs: 58, startMs: 65 },
      { hz: 2350, level: 0.12, decayMs: 24, startMs: 65 },
    ],
  },
} satisfies Record<string, Voice>;

function easeIn(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return 0.5 - 0.5 * Math.cos(Math.PI * p);
}

function renderPartial(partial: Partial, attackMs: number, length: number): number[] {
  const { hz, endHz = hz, glideMs = 1, level, decayMs, startMs = 0 } = partial;
  let phase = 0;
  return Array.from({ length }, (_, index) => {
    const ms = (index / sampleRate) * 1000 - startMs;
    if (ms < 0) {
      return 0;
    }
    const value =
      level * easeIn(ms / attackMs) * Math.exp(-ms / decayMs) * Math.sin(phase);
    const pitch = hz * Math.pow(endHz / hz, easeIn(ms / glideMs));
    phase += (2 * Math.PI * pitch) / sampleRate;
    return value;
  });
}

function render({ ms, attackMs, peak, partials }: Voice): number[] {
  const length = Math.round((ms / 1000) * sampleRate);
  const fade = length * 0.3;
  const layers = partials.map((partial) => renderPartial(partial, attackMs, length));
  const mixed = Array.from(
    { length },
    (_, index) =>
      layers.reduce((sum, layer) => sum + layer[index], 0) *
      easeIn((length - 1 - index) / fade),
  );
  const loudest = Math.max(...mixed.map(Math.abs));
  return mixed.map((value) => (value / loudest) * peak);
}

export function toWav(voice: Voice): Buffer {
  const samples = render(voice);
  const bytes = samples.length * 2;
  const wav = Buffer.alloc(44 + bytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + bytes, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(bytes, 40);
  samples.forEach((value, index) => {
    wav.writeInt16LE(Math.round(value * 32_767), 44 + index * 2);
  });
  return wav;
}
