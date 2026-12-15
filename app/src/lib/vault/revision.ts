/** A content revision for the editor's base. Never parses; only compares. */
export function taskRevision(text: string): string {
  const frontmatterEnd = text.startsWith("---\n")
    ? text.indexOf("\n---", 4)
    : -1;
  const headEnd = frontmatterEnd > 0 ? frontmatterEnd + 4 : text.length;
  const bodyStart = headEnd;
  const bodyEnd = text.length;
  const bodyLength = Math.max(0, bodyEnd - bodyStart);
  const edge = 256;
  const bodyHeadEnd = Math.min(bodyEnd, bodyStart + edge);
  const bodyTailStart = Math.max(bodyHeadEnd, bodyEnd - edge);
  let first = 0x811c9dc5;
  let second = 0x01000193;
  const fold = (from: number, to: number): void => {
    for (let index = from; index < to; index += 1) {
      const code = text.charCodeAt(index);
      first = Math.imul(first ^ code, 0x01000193);
      second = Math.imul(second ^ code, 0x85ebca6b);
    }
  };
  fold(0, headEnd);
  fold(bodyStart, bodyHeadEnd);
  fold(bodyTailStart, bodyEnd);
  first = Math.imul(first ^ bodyLength, 0x01000193);
  return `${text.length}-${(first >>> 0).toString(16)}-${(second >>> 0).toString(16)}`;
}
