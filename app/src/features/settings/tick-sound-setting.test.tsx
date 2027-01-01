import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { tickFeedbackStub as phone } from "@/testing/tick-feedback-stub";
import { ThemeProvider } from "@/theme/theme-provider";
import SettingsScreen from "./settings-screen";

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "android", select: () => undefined },
}));
vi.mock("@/components/ui/pressable", async () => ({
  Pressable: (await import("react-native")).Pressable,
}));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Paths: { document: files.document } };
});
vi.mock("expo-router", () => ({
  router: { push: vi.fn(), back: vi.fn() },
  Stack: { Screen: () => null },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("@/lib/vault/vault-provider", () => ({
  useVault: () => ({ root: "content://vault" }),
}));
vi.mock("@/lib/notifications", () => ({
  askExactAlarms: vi.fn(),
  exactAlarmState: async () => true,
}));
vi.mock("expo-constants", () => ({
  default: { expoConfig: { version: "1.0.0" } },
}));
vi.mock("./components/sync-card", () => ({ SyncCard: () => null }));
vi.mock("./components/crash-log-card", () => ({ CrashLogCard: () => null }));

const settingsFile = "file:///documents/monkey-tasks-settings.json";

const open = () =>
  render(
    <ThemeProvider>
      <SettingsScreen />
    </ThemeProvider>,
  );

const choice = (name: string) => screen.getByRole("tab", { name });

const chosen = () =>
  ["Wood", "Drop", "Chime", "Off"].filter(
    (name) => choice(name).getAttribute("aria-selected") === "true",
  );

beforeEach(() => {
  sharedFakeAppFiles.reset();
  vi.resetAllMocks();
});

describe("the Tick sound picker", () => {
  it("sits under its own Ticks heading", () => {
    open();

    expect(screen.getByRole("heading", { name: "Ticks" })).toBeTruthy();
    expect(screen.getByText("Tick sound")).toBeTruthy();
  });

  it("starts on Wood and plays nothing by itself", () => {
    open();

    expect(chosen()).toEqual(["Wood"]);
    expect(phone.playSound).not.toHaveBeenCalled();
  });

  it.each([
    ["Wood", "tick_wood"],
    ["Drop", "tick_drop"],
    ["Chime", "tick_chime"],
  ])("plays %s once when it is tapped, with no vibration", (name, file) => {
    open();

    fireEvent.click(choice(name));

    expect(chosen()).toEqual([name]);
    expect(phone.playSound.mock.calls).toEqual([[file]]);
    expect(phone.buzz).not.toHaveBeenCalled();
  });

  it("plays nothing when Off is tapped", () => {
    open();

    fireEvent.click(choice("Off"));

    expect(chosen()).toEqual(["Off"]);
    expect(phone.playSound).not.toHaveBeenCalled();
  });

  it("keeps the choice after a restart", () => {
    const first = open();
    fireEvent.click(choice("Chime"));
    first.unmount();

    open();

    expect(chosen()).toEqual(["Chime"]);
  });

  it("falls back to Wood when the saved value is not a sound", () => {
    sharedFakeAppFiles.files.set(settingsFile, JSON.stringify({ tickSound: "gong" }));

    open();

    expect(chosen()).toEqual(["Wood"]);
  });
});
