import { vi } from "vitest";

export const tickFeedbackStub = {
  buzz: vi.fn<() => void>(),
  loadSounds: vi.fn<(files: readonly string[]) => void>(),
  playSound: vi.fn<(file: string) => void>(),
};

export default tickFeedbackStub;
