import { addressOf, type BlockAddress } from "@/lib/journal/address";
import { parseDailyNote, type EditTarget } from "@/lib/journal/format";

export function addressIn(text: string, ordinal: number): BlockAddress {
  const at = addressOf(parseDailyNote(text), ordinal);
  if (at == null) {
    throw new Error(`the note holds no block ${ordinal}`);
  }
  return at;
}

export function targetIn(text: string, ordinal: number): EditTarget {
  return { kind: "block", at: addressIn(text, ordinal) };
}
