/** One typed line as the note writes it: no `- `, no edge spaces. */
export function bulletText(line: string): string {
  return line.trim().replace(/^-\s+/, "").trim();
}

export function readsAs(line: string): string {
  return bulletText(line).normalize("NFC");
}
