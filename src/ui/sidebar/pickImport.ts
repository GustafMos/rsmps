import type { AppCtx } from '../store/context';
import { setPanelOpen } from '../store/panels';
import { dispatchShell, showTab } from '../responsive/shellStore';
import { viewportStore } from '../responsive/viewport';
import { moveToBin } from '../lib/mediaOrg';
import { editOrg } from '../store/media';
import { EDIT_LIST_EXT } from '../../io/edit-lists';
import { takeEditLists } from '../dialogs/openEditList';

/** The kinds of file the library takes. */
export const IMPORT_ACCEPT = `image/*,video/*,audio/*,.mid,.midi,.glb,.gltf,.vrm,.obj,.cube,.ply,.splat,.srt,.vtt,${EDIT_LIST_EXT.join(',')}`;

/** Add files to the library and say so in a toast. Returns how many were added (0 on failure). */
export async function importFilesInto(app: AppCtx, files: File[], bin: string | null = null, added?: (ids: string[]) => void): Promise<number> {
  if (!files.length) return 0;
  const { io, ed } = app;
  // an edit list among them opens its own dialog; the other files go to the media first, so the list finds them
  if (await takeEditLists(app, files, undefined, (ids) => { if (bin) editOrg(app, (o) => moveToBin(o, ids, bin)); })) return 0;
  try {
    const infos = await io.library.add(files);
    if (bin) editOrg(app, (o) => moveToBin(o, infos.map((i) => i.id), bin));
    added?.(infos.map((i) => i.id));
    ed.toast(`Imported ${infos.length} file${infos.length === 1 ? '' : 's'}`, 'ok');
    return infos.length;
  } catch (err) {
    ed.toast(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    return 0;
  }
}

/** Make the Media panel visible after an import from a menu: docked panel on desktop, the left drawer on a tablet, the Media tab on a phone. */
export function revealMedia(): void {
  const cls = viewportStore.snapshot().cls;
  if (cls === 'desktop') setPanelOpen('media', true);
  else if (cls === 'tablet') dispatchShell({ type: 'panel', side: 'left', op: 'open' });
  else showTab('media');
}

/** Open the computer's file picker (works with the Media panel closed), add the chosen files, then show the Media panel. */
export function pickAndImportFiles(app: AppCtx): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = IMPORT_ACCEPT;
  input.hidden = true;
  input.onchange = () => {
    const files = Array.from(input.files ?? []);
    input.remove();
    void importFilesInto(app, files).then((n) => { if (n > 0) revealMedia(); });
  };
  input.addEventListener('cancel', () => input.remove());
  document.body.appendChild(input);
  input.click();
}
