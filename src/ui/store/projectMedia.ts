/**
 * "This project" in the media panel: every file that newly shows up in the library while a project is open is put on that project's
 * list (`MediaOrg.project`). One place for all the ways a file can arrive (picker, drag and drop, recordings, scans, ...).
 * Files that were already in the library when the app started are NOT added: old projects show what they use or have binned.
 * The change is not an undo step (`quietEdit`): the user did not "do" it, and undoing an import must not drop the file from the project.
 * UI bookkeeping only; the engine never reads it.
 */
import { addToProject, normalizeOrg } from '../lib/mediaOrg';
import { autoProjectName } from '../lib/projectName';
import type { AppCtx } from './context';

export function installProjectMedia({ io, ed }: Pick<AppCtx, 'io' | 'ed'>): () => void {
  let known = new Set(io.library.list().map((a) => a.id));
  const pending = new Set<string>();

  const flush = () => {
    const s = ed.state;
    if (!pending.size || !s.activeProject || s.switching) return; // wait until a project is open and loaded
    const ids = [...pending].filter((id) => io.library.assetInfo(id));
    pending.clear();
    if (!ids.length) return;
    // the first media file in a project that is still called "Untitled" names it (never a name the user typed). A LUT is a look, not the
    // subject (and "Export LUT" adds one by itself), so it never names a project.
    if (s.mode === 'edit') {
      const name = autoProjectName(s.graph.name, ids.map((id) => io.library.assetInfo(id)!).filter((a) => a.kind !== 'lut').map((a) => a.name));
      if (name) void ed.renameTab(s.activeProject, name);
    }
    ed.quietEdit((g) => {
      const cur = normalizeOrg(g.media);
      const next = addToProject(cur, ids);
      return next === cur ? g : { ...g, media: next };
    });
  };

  const onLibrary = () => {
    const now = new Set(io.library.list().map((a) => a.id));
    for (const id of now) if (!known.has(id)) pending.add(id);
    known = now;
    flush();
  };

  const offLib = io.library.subscribe(onLibrary);
  const offEd = ed.store.subscribe(flush);
  return () => {
    offLib();
    offEd();
  };
}
