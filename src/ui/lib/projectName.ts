/** Project naming helpers: a project that still has its default name is named after the first media file added to it. */

export const DEFAULT_PROJECT_NAME = 'Untitled';
const MAX_NAME = 40;

/** True for the name a new project starts with (or no name at all). */
export function isDefaultProjectName(name: string | null | undefined): boolean {
  const n = (name ?? '').trim();
  return n === '' || n.toLowerCase() === DEFAULT_PROJECT_NAME.toLowerCase();
}

/** "My_holiday-clip.final.mp4" becomes "My holiday clip.final": no extension, runs of _ and - become one space, trimmed, capped. */
export function nameFromFilename(file: string): string {
  const base = (file.split(/[\\/]/).pop() ?? file).trim();
  const noExt = base.replace(/\.[A-Za-z0-9]{1,5}$/, '');
  const tidy = noExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return tidy.length > MAX_NAME ? tidy.slice(0, MAX_NAME).trim() : tidy;
}

/** The name to give a project whose first media files are `files`, or null when it must keep its current name (a name the user chose is never overwritten). */
export function autoProjectName(currentName: string | null | undefined, files: readonly string[]): string | null {
  if (!isDefaultProjectName(currentName)) return null;
  for (const f of files) {
    const n = nameFromFilename(f);
    if (n) return n;
  }
  return null;
}
