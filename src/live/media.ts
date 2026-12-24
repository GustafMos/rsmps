import type { AssetInfo } from '../engine/types';

/** What a live page knows about its pictures and videos (media.json). */
export interface MediaEntry {
  /** The asset id the graph names. */
  id: string;
  name: string;
  /** Pictures and videos are drawn; anything else (a model, a LUT) is only handed out as bytes. */
  kind: AssetInfo['kind'];
  width: number;
  height: number;
  /** A tiny version (about 96 px) shown first: a data URL inside the page, or a file. */
  small?: string;
  /** A dozen texels of its colours, inside the page: shown where nothing else of it has arrived. */
  tint?: string;
  /** A middle version (about 480 px on the long side): shown when the tiny one is not inside the page, and good enough as a depth map. */
  medium?: string;
  /** The full version. */
  large: string;
  /** Video only, seconds. */
  duration?: number;
  fps?: number;
}

/** A media entry as it travels inside the page: the file names follow from the id, so only what differs is written. */
export type PackedMedia = Partial<MediaEntry> & Pick<MediaEntry, 'id' | 'width' | 'height'> & { ext?: string };

const DATA = 'data:image/webp;base64,';

export function packMedia(m: MediaEntry): PackedMedia {
  const { name, large, medium, small, tint, ...rest } = m;
  const ext = name.slice(m.id.length + 1);
  const plain = name === `${m.id}.${ext}` && large === `media/${name}` && (!medium || medium === `media/${m.id}-medium.webp`);
  const short = (url: string) => (url.startsWith(DATA) ? url.slice(DATA.length) : url);
  // most are webp pictures: that goes unsaid
  const { kind, ...other } = rest;
  return { ...other, ...(kind === 'image' ? {} : { kind }), ...(plain ? { ...(ext === 'webp' ? {} : { ext }), ...(medium ? { medium: '1' } : {}) } : { name, large, ...(medium ? { medium } : {}) }), ...(small ? { small: short(small) } : {}), ...(tint ? { tint: short(tint) } : {}) };
}

export function unpackMedia({ ext = 'webp', ...m }: PackedMedia): MediaEntry {
  // base64 of a RIFF file starts so
  const url = (v: string) => (v.startsWith('UklG') ? DATA + v : v);
  const name = m.name ?? `${m.id}.${ext}`;
  return { ...m, kind: m.kind ?? 'image', name, large: m.large ?? `media/${name}`, ...(m.medium ? { medium: m.medium === '1' ? `media/${m.id}-medium.webp` : m.medium } : {}), ...(m.small ? { small: url(m.small) } : {}), ...(m.tint ? { tint: url(m.tint) } : {}) };
}
