/**
 * Something a node face says that is not in the project changed (a summary or a `noteFix` that reads what the last run found). The UI
 * listens and draws the faces again. Nothing about pictures or caching depends on it.
 */
let version = 0;
const listeners = new Set<() => void>();

export function faceChanged(): void {
  version++;
  for (const l of listeners) l();
}

export const faceVersion = (): number => version;

export function onFaceChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
