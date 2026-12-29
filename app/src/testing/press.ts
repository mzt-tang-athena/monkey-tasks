import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";

export async function pressWhenReady(name: string | RegExp): Promise<void> {
  const button = () => screen.getByRole("button", { name });
  await waitFor(() => expect(button().getAttribute("aria-disabled")).not.toBe("true"));
  fireEvent.click(button());
}
