export const tickSounds = [
  { key: "wood", label: "Wood", file: "tick_wood" },
  { key: "drop", label: "Drop", file: "tick_drop" },
  { key: "chime", label: "Chime", file: "tick_chime" },
  { key: "off", label: "Off", file: null },
] as const;

export type TickSound = (typeof tickSounds)[number]["key"];
