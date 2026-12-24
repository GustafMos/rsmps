/** What a room IS, as plain data: the value on a `room` wire. No GPU objects. */
import type { PatternName, V3 } from './geo';

export const TV_FRAMES = [
  ['none', 'No frame'], ['wood', 'Wood TV'], ['monitor', 'Monitor'], ['billboard', 'Billboard'], ['porthole', 'Porthole'], ['fridge', 'Fridge'], ['temple', 'Temple gate'],
  ['curtain', 'Curtain stage'], ['pan', 'Frying pan'], ['gilt', 'Gilt frame'], ['cabinet', 'Arcade cabinet'], ['windscreen', 'Windscreen'],
] as const;
export type TvKind = (typeof TV_FRAMES)[number][0];

export const DECOR_KINDS = [
  ['none', 'Nothing'], ['arches', 'Arches'], ['stripes', 'Striped walls'], ['stalks', 'Dry stalks'], ['lanterns', 'Poles and lanterns'], ['grass', 'Grass field'], ['trees', 'Round trees'],
  ['balloon', 'Balloon'], ['foil', 'Foil heaps'], ['rocks', 'Moon rocks'], ['planet', 'Planet'], ['flag', 'Flag'], ['neon', 'Neon strips'], ['teeth', 'Teeth mouth'],
  ['mirrorballs', 'Mirror balls'], ['bunting', 'Bunting'], ['counters', 'Counters'], ['windows', 'Side windows'], ['seats', 'Car seats'], ['cabin', 'Plane cabin'],
  ['lamps', 'Road lamps'], ['pillars', 'Pillars'], ['orbs', 'Chrome balls'], ['shelves', 'Shelves'], ['discs', 'Discs'], ['neonframes', 'Neon frames'], ['amps', 'Amps and mics'],
  ['flowers', 'Flowers'], ['beams', 'Beams and crowd'], ['viewfinder', 'Viewfinder marks'], ['nodes', 'Node graph'], ['invaders', 'Pixel invaders'], ['coins', 'Coins'], ['clouds', 'Clouds'],
] as const;
export type DecorKind = (typeof DECOR_KINDS)[number][0];

export interface Surface {
  /** 'none': the side is open. */
  p: PatternName | 'none';
  a: V3;
  b: V3;
  s: number;
}

export interface Decor {
  kind: DecorKind;
  /** Up to three colours; null = the decor's own. */
  colors: (V3 | null)[];
  amount: number;
}

export interface PictureSpot {
  side: 'left' | 'right' | 'back';
  /** Share of the room's height, and of its depth. */
  height: number;
  depth: number;
  /** How far from the wall, in room units; for 'back': the position across, -1..1. */
  inset: number;
}

export interface FigureSpot {
  /** Which picture of the Figures list, from 1. */
  picture: number;
  x: number;
  z: number;
  h: number;
  y: number;
  flip: boolean;
  bob: boolean;
  unlit: boolean;
  pix: number;
}

export interface RoomData {
  floor: Surface;
  ceil: Surface;
  left: Surface;
  right: Surface;
  back: Surface;
  tv: { kind: TvKind; color: V3 | null; size: number; height: number };
  stand: Surface | null;
  decor: Decor[];
  light: { key: V3; spill: V3; ambient: number; fog: V3 };
  title: { text: string; second: string; color: V3; shadow: V3; glow: boolean; at: 'above' | 'top' | 'floor'; forward: number; fonts: string[] };
  pictures: { assets: string[]; first: number; spots: PictureSpot[]; frame: V3; size: number };
  figures: { assets: string[]; spots: FigureSpot[] };
  face: { asset: string; width: number; mouthX: number; mouthY: number } | null;
}

const num = (s: string | undefined, d: number): number => {
  const v = Number(s);
  return s !== undefined && s !== '' && Number.isFinite(v) ? v : d;
};

/** "side height depth [inset]", one line a picture. Lines that are not that are left out. Pure. */
export function parsePictureSpots(text: string): PictureSpot[] {
  const out: PictureSpot[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const [side, h, d, i] = line.trim().split(/[\s,]+/);
    if (side !== 'left' && side !== 'right' && side !== 'back') continue;
    out.push({ side, height: num(h, 0.55), depth: num(d, 0.45), inset: num(i, side === 'back' ? 0 : 0.02) });
  }
  return out.slice(0, 5);
}

/** "picture x z height [y] [flip] [bob] [unlit] [pix=64]", one line a figure. Pure. */
export function parseFigureSpots(text: string, pictures: number): FigureSpot[] {
  const out: FigureSpot[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const words = line.trim().split(/[\s,]+/).filter(Boolean);
    const numbers = words.filter((w) => Number.isFinite(Number(w)));
    if (numbers.length < 4) continue;
    const [picture, x, z, h, y] = numbers.map(Number);
    const pix = words.find((w) => w.startsWith('pix='));
    out.push({ picture: Math.round(picture), x, z, h, y: y ?? 0, flip: words.includes('flip'), bob: words.includes('bob'), unlit: words.includes('unlit'), pix: pix ? num(pix.slice(4), 0) : 0 });
  }
  return out.filter((f) => f.picture >= 1 && f.picture <= pictures).slice(0, 12);
}

/** Where figures go when no spots are written: by turns left and right, towards the back. */
export function autoFigureSpots(count: number): FigureSpot[] {
  const at: [number, number, number][] = [[-0.62, 0.55, 0.52], [0.64, 0.42, 0.5], [-0.45, 0.85, 0.44], [0.48, 0.82, 0.44], [-0.75, 0.28, 0.4], [0.76, 0.66, 0.4]];
  return Array.from({ length: Math.min(count, at.length) }, (_, i) => ({ picture: i + 1, x: at[i][0], z: at[i][1], h: at[i][2], y: 0, flip: false, bob: false, unlit: false, pix: 0 }));
}

export function hashText(s: string): string {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 16777619);
    b = (Math.imul(b, 33) + s.charCodeAt(i)) | 0;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
