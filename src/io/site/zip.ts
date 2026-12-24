/** Pack a website's files into one .zip (like zipGame in ../web-game.ts): text is deflated, pictures and videos are stored. Pure. */
import { zip as zipAsync, type AsyncZippable } from 'fflate';

const TEXT = /\.(html|css|js|json)$/i;
/** Relative, forward slashes only, no empty, `.` or `..` part: file names are generated, this is the last guard. */
const SAFE_PATH = /^(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/;

export function zipSite(files: Record<string, Uint8Array | string>): Promise<Blob> {
  const enc = new TextEncoder();
  const z: AsyncZippable = {};
  for (const [path, data] of Object.entries(files)) {
    if (!SAFE_PATH.test(path)) return Promise.reject(new Error(`Unsafe file name in the website: ${path}`));
    z[path] = [typeof data === 'string' ? enc.encode(data) : data, { level: TEXT.test(path) ? 6 : 0 }];
  }
  return new Promise<Blob>((resolve, reject) => {
    zipAsync(z, (err, out) => (err ? reject(err) : resolve(new Blob([out as BlobPart], { type: 'application/zip' }))));
  });
}
