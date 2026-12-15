import type { NodeInstance } from '../types';

/**
 * "Send to" list of the Output node.
 *
 * The first row, "Save a file", is the Output's own settings (File name, Export as, format, codec...), exactly as in projects made
 * before the list existed. The Output's `sendTo` param holds the EXTRA rows only, so an old Output (no `sendTo`) is one Save row and
 * exports as it always did. Each extra row is one more file made from the same picture, with its own few settings and an on/off switch.
 *
 * Go live and the Virtual camera are rows too, but only as a PLAN ("this Output is meant to go there"): a row never starts anything, and
 * the export run skips it. Stream keys, addresses and device names stay in the app's settings on the device, never in a row (so never
 * in a project file or share link). A row holds only `{ id, kind, on }`. At most one row of each live kind per Output.
 */

export type DestinationKind = 'image' | 'sequence' | 'video' | 'gif' | 'spritesheet' | 'stream' | 'camera' | 'display';
export type LiveKind = 'stream' | 'camera' | 'display';
/** Row kinds that go out live (not files). */
export const LIVE_KINDS: readonly LiveKind[] = ['stream', 'camera', 'display'];
export const isLiveKind = (kind: unknown): kind is LiveKind => kind === 'stream' || kind === 'camera' || kind === 'display';
/** The live kinds that pick the program Output (the one Go live / the virtual camera send). A Display row has its own window and never picks it. */
export type ProgramKind = 'stream' | 'camera';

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
  { kind: 'stream', label: 'Go live', hint: 'Your stream. Nothing goes out until you press Go live.' },
  { kind: 'camera', label: 'Virtual camera', hint: 'Shows up as a camera in other apps once you start it.' },
  { kind: 'display', label: 'Display', hint: 'A full-screen window on a projector or second screen.' },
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
    const id = typeof d.id === 'string' && d.id ? d.id : `d${out.length + 1}`;
    if (isLiveKind(d.kind)) {
      // a live row is only id / kind / on (no keys, addresses or device names ever), and there is at most one of each kind
      if (out.some((o) => o.kind === d.kind)) continue;
      out.push({ id, kind: d.kind, on: d.on !== false });
      continue;
    }
    out.push({ id, kind: d.kind as DestinationKind, on: d.on !== false, format: typeof d.format === 'string' ? d.format : undefined, name: typeof d.name === 'string' ? d.name : undefined });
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
    default:
      return p; // live rows make no file
  }
  if (d.name && d.name.trim()) p.name = d.name;
  return p;
}

/** Is the Output's own "Save a file" row on? */
export const saveRowOn = (node: Pick<NodeInstance, 'params'>): boolean => node.params.enabled !== false;

/** The live rows (Go live, Virtual camera) of an Output, switched on or not. */
export const liveRows = (params: Record<string, unknown>): Destination[] => readDestinations(params).filter((d) => isLiveKind(d.kind));

/** The file rows of an Output (extra rows that make a file). */
export const fileRows = (params: Record<string, unknown>): Destination[] => readDestinations(params).filter((d) => !isLiveKind(d.kind));

/** Does the Output have a live row of this kind (any kind when omitted) that is switched on? */
export const hasLiveRowOn = (params: Record<string, unknown>, kind?: LiveKind): boolean => liveRows(params).some((d) => d.on && (!kind || d.kind === kind));

/** Does the Output have a Display row (its own full-screen window), switched on or not? */
export const hasDisplayRow = (params: Record<string, unknown>): boolean => readDestinations(params).some((d) => d.kind === 'display');
/** Does the Output have a Display row that is switched on? */
export const hasDisplayRowOn = (params: Record<string, unknown>): boolean => hasLiveRowOn(params, 'display');

/** Does the Output have an extra FILE row that is switched on? (live rows never make a file) */
export const hasExtraOn = (node: Pick<NodeInstance, 'params'>): boolean => fileRows(node.params).some((d) => d.on);

/** The Output's rows with a live row of this kind added (switched on), or the existing one switched on. Other rows are kept. */
export function withLiveRow(params: Record<string, unknown>, kind: LiveKind): Destination[] {
  const rows = readDestinations(params);
  if (rows.some((d) => d.kind === kind)) return rows.map((d) => (d.kind === kind ? { ...d, on: true } : d));
  return [...rows, newDestination(kind, rows)];
}

/**
 * Which Output the stream, the virtual camera and the Recorder's "As seen" use (the program Output). `today` is the choice made without
 * rows (the active Output). With `kind`, only rows of that kind count; without, any live row counts (Go live first). Exactly one Output with an
 * ON row: that one. None: `today`, as before rows existed. Several: `today` when it is among them, else the first (`several` says so).
 */
export function pickProgramOutput(nodes: readonly Pick<NodeInstance, 'id' | 'type' | 'params'>[], today: string | null, kind?: ProgramKind): { id: string | null; several: boolean; ids: string[] } {
  const withRow = (k: ProgramKind) => nodes.filter((n) => n.type === 'image-out' && hasLiveRowOn(n.params, k)).map((n) => n.id);
  let ids = kind ? withRow(kind) : withRow('stream').length ? withRow('stream') : withRow('camera');
  if (ids.length === 0) return { id: today, several: false, ids };
  if (ids.length === 1) return { id: ids[0], several: false, ids };
  return { id: today && ids.includes(today) ? today : ids[0], several: true, ids };
}

/**
 * What an Output exports: one instance per switched-on row, all with the Output's id (the picture is the same). A plain old Output
 * gives itself back. `force` (an export asked for by id) keeps the Save row even when it is switched off, as before, unless an extra row is on.
 */
export function expandOutput<T extends Pick<NodeInstance, 'params'>>(node: T, force = false): T[] {
  const extras = fileRows(node.params).filter((d) => d.on);
  const save = saveRowOn(node) || (force && extras.length === 0);
  const rows: T[] = save ? [node] : [];
  for (const d of extras) rows.push({ ...node, params: { ...node.params, ...destinationParams(d) } });
  return rows;
}

/** How many files-makers an Output counts for in "Export (n)": its switched-on rows (an old Output is 1). */
export function destinationCount(node: Pick<NodeInstance, 'params'>): number {
  return (saveRowOn(node) ? 1 : 0) + fileRows(node.params).filter((d) => d.on).length;
}
