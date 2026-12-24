export type DocumentUri = {
  root: string;
  treeId: string | null;
  documentId: string;
};

const DOCUMENT_URI =
  /^([a-z][a-z0-9+.-]*:\/\/[^/]*)\/(?:tree\/(.+?)\/)?document\/(.+)$/i;

function decodePart(part: string): string {
  return decodeURIComponent(part.replace(/\+/g, " "));
}

export function parseDocumentUri(uri: string): DocumentUri | null {
  const match = DOCUMENT_URI.exec(uri);
  if (match == null) {
    return null;
  }
  const [, root, treeId, documentId] = match;
  try {
    return {
      root,
      treeId: treeId == null ? null : decodePart(treeId),
      documentId: decodePart(documentId),
    };
  } catch {
    return null;
  }
}

export function formatDocumentUri({
  root,
  treeId,
  documentId,
}: DocumentUri): string {
  const tree = treeId == null ? "" : `/tree/${encodeURIComponent(treeId)}`;
  return `${root}${tree}/document/${encodeURIComponent(documentId)}`;
}

export function canonicalDocumentUri(uri: string): string {
  const parsed = parseDocumentUri(uri);
  return parsed == null ? uri : formatDocumentUri(parsed);
}
