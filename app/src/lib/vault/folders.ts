import type { VaultWriter } from "./adapter";

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export class FolderNameError extends Error {
  readonly asked: string;
  readonly got: string | null;

  constructor(asked: string, got: string | null, reason: string) {
    super(`the vault cannot use a folder named "${asked}": ${reason}`);
    this.name = "FolderNameError";
    this.asked = asked;
    this.got = got;
  }
}

export function folderNameProblem(name: string): string | null {
  if (name.trim() === "") {
    return "the name is empty";
  }
  if (name === "." || name === "..") {
    return "the name points at a folder that exists";
  }
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name)) {
    return "the name has a character a provider refuses";
  }
  if (name !== name.trim() || name.endsWith(".")) {
    return "the name starts or ends with a space, or ends with a dot";
  }
  if (name !== name.normalize("NFC")) {
    return "the name is not in Unicode NFC, so a provider may rewrite it";
  }
  if (RESERVED.test(name)) {
    return "the name is reserved on Windows, which syncs this vault";
  }
  return null;
}

export async function ensureFolder(
  adapter: VaultWriter,
  parentUri: string,
  name: string,
): Promise<string> {
  const problem = folderNameProblem(name);
  if (problem != null) {
    throw new FolderNameError(name, null, problem);
  }
  const existing = await adapter.findFolder(parentUri, name);
  if (existing != null) {
    return existing;
  }
  const made = await adapter.makeFolder(parentUri, name);
  if (made.name === name) {
    return made.uri;
  }
  const ours = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(\\d+\\)$`);
  if (!ours.test(made.name) || (await adapter.list(made.uri)).length > 0) {
    throw new FolderNameError(name, made.name, "the provider renamed it");
  }
  await adapter.remove(made.uri);
  const winner = await adapter.findFolder(parentUri, name);
  if (winner == null) {
    throw new FolderNameError(
      name,
      made.name,
      "the provider renamed it and no folder with that name exists",
    );
  }
  return winner;
}
