/** Read a picked or dropped edit list file and show the "Import edit list" dialog for it. */
import { EDIT_LIST_EXT, EditListError, LIMITS, looksLikeEditList, readEditList } from '../../io/edit-lists';
import type { AppCtx } from '../store/context';

export const IMPORT_EDIT_LIST_LABEL = 'Import edit list…';

/** UTF-8, or UTF-16 when the file starts with its byte order mark. */
export function decodeText(bytes: ArrayBuffer): string {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const encoding = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

export async function openEditListFile(app: Pick<AppCtx, 'ed'>, file: File, target?: string): Promise<void> {
  const { ed } = app;
  try {
    if (file.size > LIMITS.maxChars) throw new EditListError('This edit list is too big to open.');
    const text = decodeText(await file.arrayBuffer());
    readEditList(text, file.name, { fps: ed.state.graph.project.fps }); // says now if it cannot be read
    ed.openEditList({ name: file.name, text, target });
  } catch (err) {
    ed.toast(err instanceof Error ? err.message : String(err), 'error');
  }
}

/**
 * Files that were dropped or imported: when an edit list is among them, the other files go to the media first (so the list finds them) and
 * the dialog opens. False = no edit list here, the caller carries on.
 */
export async function takeEditLists(app: Pick<AppCtx, 'ed' | 'io'>, files: readonly File[], target?: string, added?: (ids: string[]) => void): Promise<boolean> {
  const lists = files.filter((f) => looksLikeEditList(f.name));
  if (!lists.length) return false;
  const rest = files.filter((f) => !lists.includes(f));
  if (rest.length) {
    try {
      const infos = await app.io.library.add(rest);
      added?.(infos.map((i) => i.id));
    } catch (err) {
      app.ed.toast(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }
  if (lists.length > 1) app.ed.toast(`One edit list at a time: opening ${lists[0].name}.`, 'info');
  await openEditListFile(app, lists[0], target);
  return true;
}

/** The computer's file picker for an edit list. Phones often grey out extensions they do not know, so there it takes any file. */
export function pickEditList(app: Pick<AppCtx, 'ed' | 'io'>, target?: string): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  if (!window.matchMedia?.('(pointer: coarse)').matches) input.accept = EDIT_LIST_EXT.join(',');
  input.hidden = true;
  input.onchange = () => {
    const files = Array.from(input.files ?? []);
    input.remove();
    void takeEditLists(app, files, target).then((taken) => {
      if (!taken && files[0]) void openEditListFile(app, files[0], target); // the content decides, not the name
    });
  };
  input.addEventListener('cancel', () => input.remove());
  document.body.appendChild(input);
  input.click();
}
