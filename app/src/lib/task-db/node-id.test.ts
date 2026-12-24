import { describe, expect, it } from "vitest";
import { nodeId } from "@mzt-tang-athena/schemas";
import { newNodeId } from "./node-id";

describe("newNodeId", () => {
  it("makes a valid node id with the platform's prefix", () => {
    const node = newNodeId("phone", () => 0.5);
    expect(node).toBe("phone-88888888");
    expect(nodeId.safeParse(node).success).toBe(true);
  });

  it("names a browser with its own prefix", () => {
    const node = newNodeId("web", () => 0.5);
    expect(node).toBe("web-88888888");
    expect(nodeId.safeParse(node).success).toBe(true);
  });

  it("gives two calls two names", () => {
    expect(newNodeId("phone")).not.toBe(newNodeId("phone"));
  });
});
