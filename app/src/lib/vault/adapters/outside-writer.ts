import type { VaultWriter } from "../adapter";

export function outsideWriterBeforeMakeFolder<T extends VaultWriter>(
  vault: T,
  act: () => void,
): T {
  let acted = false;
  return {
    ...vault,
    async makeFolder(parentUri: string, name: string) {
      if (!acted) {
        acted = true;
        act();
      }
      return vault.makeFolder(parentUri, name);
    },
  } as T;
}
