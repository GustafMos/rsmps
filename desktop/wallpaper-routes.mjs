// app://rsmps/__rsmps/wallpaper*: the editor's side of the live wallpaper (docs/WALLPAPER.md). main.mjs checks the request's origin
// first and answers with what this returns. No Electron here: starting a process is passed in.
import { join } from 'node:path';
import { WallpaperError, createStore, isRunning } from './wallpaper-files.mjs';

/**
 * @param {{ userData: () => string, available: () => boolean, launch: (args: string[]) => void, maxTotal?: number, alive?: (pid: number) => boolean }} deps
 * @returns {(request: Request, rel: string, url: URL) => Promise<{ status: number, body: object }>}
 */
export function createWallpaperRoutes({ userData, available, launch, maxTotal, alive }) {
  let made = null;
  const store = () => (made ??= createStore(join(userData(), 'wallpaper'), { maxTotal }));
  const ok = (body) => ({ status: 200, body });
  const no = (status, error) => ({ status, body: { error } });
  const readBody = async (request) => {
    try {
      return await request.json();
    } catch {
      return null;
    }
  };

  return async (request, rel, url) => {
    const op = rel.slice('/__rsmps/wallpaper'.length).replace(/^\//, '');
    try {
      if (op === '') {
        if (request.method !== 'GET') return no(405, 'Method not allowed');
        const state = store().readState();
        const running = isRunning(state, alive);
        return ok({
          available: available(),
          running,
          title: store().current()?.title ?? '',
          state: running ? state.state : 'stopped',
          reason: running ? (state.reason ?? '') : '',
          message: state?.message ?? '',
        });
      }
      if (!['begin', 'file', 'commit', 'stop'].includes(op)) return no(404, 'Not found');
      if (request.method !== 'POST') return no(405, 'Method not allowed');
      if (!available()) return no(400, 'The live wallpaper is not available on this computer.');
      if (op === 'begin') return ok({ id: store().begin((await readBody(request))?.title) });
      if (op === 'file') {
        await store().file(url.searchParams.get('id'), url.searchParams.get('path'), request.body);
        return ok({ ok: true });
      }
      if (op === 'commit') {
        store().commit((await readBody(request))?.id);
        launch(['--wallpaper']);
        return ok({ ok: true });
      }
      launch(['--wallpaper', '--stop']);
      return ok({ ok: true });
    } catch (err) {
      if (err instanceof WallpaperError) return no(err.status, err.message);
      return no(500, String(err?.message ?? err));
    }
  };
}
