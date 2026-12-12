import type { NodeInstance } from '../types';

/**
 * "Send to" list of the Output node.
 *
 * The first row, "Save a file", is the Output's own settings (File name, Export as, format, codec...), exactly as in projects made
 * before the list existed. The Output's `sendTo` param holds the EXTRA rows only, so an old Output (no `sendTo`) is one Save row and
 * exports as it always did. Each extra row is one more file made from the same picture, with its own few settings and an on/off switch.
 *
 * Go live, the Virtual camera and the Output window are not rows yet: they run from the app (the active Output feeds them) with their
 * own keys and devices, not from the export run (see docs/ENGINE.md, Output).
 */

export type DestinationKind = 'image' | 'sequence' | 'video' | 'gif' | 'spritesheet';

export interface Destination {
  id: string;
  kind: DestinationKind;
  on: boolean;
  /** Picture formats (image, sequence): png, webp, jpeg... Video codec (video): avc, hevc, vp9, av1. */
  format?: string;
  /** File name pattern; empty = the Output's File name. */
  name?: string;
}

export const DESTINATION_KINDS: readonly { kind: DestinationKind; label: string; hint: string }[] = [
  { kind: 'image', label: 'Picture', hint: 'One picture of the current frame.' },
  { kind: 'video', label: 'Video', hint: 'A video of the whole timeline.' },
  { kind: 'gif', label: 'Looping GIF', hint: 'A small animated picture.' },
  { kind: 'sequence', label: 'Numbered pictures', hint: 'One picture per frame.' },
  { kind: 'spritesheet', label: 'Sprite sheet', hint: 'All frames on one sheet, for games.' },
];

export const IMAGE_FORMATS = ['png', 'webp', 'jpeg', 'tiff', 'bmp', 'tga', 'qoi'] as const;
export const VIDEO_FORMATS = ['avc', 'hevc', 'vp9', 'av1'] as const;
export const FORMAT_LABELS: Record<string, string> = { png: 'PNG', webp: 'WebP', jpeg: 'JPEG', tiff: 'TIFF', bmp: 'BMP', tga: 'TGA', qoi: 'QOI', avc: 'H.264 MP4', hevc: 'H.265 MP4', vp9: 'VP9 WebM', av1: 'AV1 MP4' };

export const kindLabel = (k: DestinationKind): string => DESTINATION_KINDS.find((d) => d.kind === k)?.label ?? k;

/** The extra rows of an Output, cleaned (unknown kinds dropped). */
export function readDestinations(params: Record<string, unknown>): Destination[] {
  const raw = params.sendTo;
  if (!Array.isArray(raw)) return [];
  const out: Destination[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const d = r as Partial<Destination>;
    if (!DESTINATION_KINDS.some((k) => k.kind === d.kind)) continue;
    out.push({ id: typeof d.id === 'string' && d.id ? d.id : `d${out.length + 1}`, kind: d.kind as DestinationKind, on: d.on !== false, format: typeof d.format === 'string' ? d.format : undefined, name: typeof d.name === 'string' ? d.name : undefined });
  }
  return out;
}

export function newDestination(kind: DestinationKind, existing: readonly Destination[]): Destination {
  let n = existing.length + 1;
  while (existing.some((d) => d.id === `d${n}`)) n++;
  return { id: `d${n}`, kind, on: true };
}

/** The Output params an extra row stands for (laid over the Output's own). */
export function destinationParams(d: Destination): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  switch (d.kind) {
    case 'image':
      p.kind = 'image';
      if (d.format) p.imageFormat = d.format;
      break;
    case 'sequence':
      p.kind = 'sequence';
      if (d.format) p.imageFormat = d.format;
      break;
    case 'video':
      p.kind = 'video';
      p.codec = d.format ?? 'avc';
      p.videoFor = 'general';
      break;
    case 'gif':
      p.kind = 'video';
      p.codec = 'gif';
      p.videoFor = 'general';
      break;
    case 'spritesheet':
      p.kind = 'spritesheet';
      break;
  }
  if (d.name && d.name.trim()) p.name = d.name;
  return p;
}

/** Is the Output's own "Save a file" row on? */
export const saveRowOn = (node: Pick<NodeInstance, 'params'>): boolean => node.params.enabled !== false;

/** Does the Output have an extra row that is switched on? */
export const hasExtraOn = (node: Pick<NodeInstance, 'params'>): boolean => readDestinations(node.params).some((d) => d.on);

/**
 * What an Output exports: one instance per switched-on row, all with the Output's id (the picture is the same). A plain old Output
 * gives itself back. `force` (an export asked for by id) keeps the Save row even when it is switched off, as before, unless an extra row is on.
 */
export function expandOutput<T extends Pick<NodeInstance, 'params'>>(node: T, force = false): T[] {
  const extras = readDestinations(node.params).filter((d) => d.on);
  const save = saveRowOn(node) || (force && extras.length === 0);
  const rows: T[] = save ? [node] : [];
  for (const d of extras) rows.push({ ...node, params: { ...node.params, ...destinationParams(d) } });
  return rows;
}

/** How many files-makers an Output counts for in "Export (n)": its switched-on rows (an old Output is 1). */
export function destinationCount(node: Pick<NodeInstance, 'params'>): number {
  return (saveRowOn(node) ? 1 : 0) + readDestinations(node.params).filter((d) => d.on).length;
}
