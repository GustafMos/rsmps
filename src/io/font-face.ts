/**
 * Font files as a family the canvas can use. Declared for every weight, so a heavy face is never made heavier by the browser,
 * and italic files say so. The same files are loaded once.
 */
import { isItalic } from './font-style';

const loaded = new Map<string, Promise<string | null>>();

export const familyName = (ids: readonly string[]): string => {
  let h = 2166136261;
  for (const ch of ids.join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return `rsmps-${(h >>> 0).toString(36)}`;
};

export function loadFontFamily(ids: readonly string[], file: (id: string) => Promise<{ name: string; bytes: ArrayBuffer } | null>): Promise<string | null> {
  const fonts = (globalThis as unknown as { document?: { fonts: FontFaceSet }; fonts?: FontFaceSet });
  const set = fonts.document?.fonts ?? fonts.fonts;
  if (!ids.length || !set || typeof FontFace === 'undefined') return Promise.resolve(null);
  const family = familyName(ids);
  let p = loaded.get(family);
  if (!p) {
    p = (async () => {
      let any = false;
      for (const id of ids) {
        const got = await file(id);
        if (!got) continue;
        const face = new FontFace(family, got.bytes, { weight: '1 1000', ...(isItalic(got.name, new Uint8Array(got.bytes)) ? { style: 'italic' } : {}) });
        await face.load();
        set.add(face);
        any = true;
      }
      return any ? family : null;
    })().catch(() => null);
    loaded.set(family, p);
    void p.then((f) => f ?? loaded.delete(family));
  }
  return p;
}
