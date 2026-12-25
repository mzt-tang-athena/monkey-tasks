export function newNodeId(prefix: string, random: () => number = Math.random): string {
  let suffix = "";
  while (suffix.length < 8) {
    suffix += Math.floor(random() * 16).toString(16);
  }
  return `${prefix}-${suffix}`;
}
