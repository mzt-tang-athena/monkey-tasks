import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system/legacy", async () => {
  const { sharedFakeSaf } = await import("@/testing/fake-saf");
  return sharedFakeSaf.module;
});
vi.mock("expo-file-system", async () => {
  const { sharedFakeSaf } = await import("@/testing/fake-saf");
  return sharedFakeSaf.fileModule;
});

import { sharedFakeSaf as saf } from "@/testing/fake-saf";
import { safAdapter } from "./adapters/saf";
import { onLaneEvent } from "./lane";

describe("the app's start", () => {
  it("makes a note whole in the lane when a kill cut its write short", async () => {
    const path = "Inbox/Groceries.md";
    const planned = "- milk\n- bread\n- eggs\n";
    saf.put(path, "- milk\n");
    saf.killNextWrite(9);
    await expect(safAdapter.write(saf.uriOf(path), planned)).rejects.toThrow(
      "killed",
    );
    expect(saf.text(path)).toBe("- milk\n- ");

    const idle = new Promise<void>((resolve) => {
      onLaneEvent((event) => {
        if (event.state === "idle") {
          resolve();
        }
      });
    });
    await import("./heal-start");
    await idle;

    expect(saf.text(path)).toBe(planned);
  });
});
