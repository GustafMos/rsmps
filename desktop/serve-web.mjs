// Serving files over the private app:// protocol: what the editor's process (main.mjs) and the wallpaper's (wallpaper.mjs) share.
import { statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};

/**
 * One file below `root` (`rel` starts with "/"), and nothing outside it. `net` is Electron's.
 * @param {{ net: { fetch: (url: string, init?: object) => Promise<Response> }, root: string, request: Request, rel: string, headers: Record<string, string> }} opts
 */
export async function serveFile({ net, root, request, rel, headers: extra }) {
  const base = resolve(root);
  const file = resolve(base, '.' + rel);
  if (!file.startsWith(base + sep)) return new Response('Forbidden', { status: 403 });
  try {
    if (!statSync(file).isFile()) throw new Error('not a file');
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const res = await net.fetch(pathToFileURL(file).toString(), { headers: request.headers });
  const headers = new Headers(res.headers);
  headers.set('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
