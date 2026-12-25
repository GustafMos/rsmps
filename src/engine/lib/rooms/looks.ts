/**
 * The settings of the Room Set node: eight made-up looks, and how settings become a room. Pure.
 * Colours with no opacity mean "the thing's own colour".
 */
import type { ColorValue, RoomValue } from '../../types';
import { autoFigureSpots, hashText, parseFigureSpots, parsePictureSpots, type DecorKind, type RoomData, type Surface, type TvKind } from './data';
import type { PatternName, V3 } from './geo';

export const DECOR_SLOTS = 6;

const rgb = (hex: string): ColorValue => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
};
export const colorOf = rgb;
export const OWN: ColorValue = [0, 0, 0, 0];

/** The settings of each decor slot under their plain names (the Room Decor part). */
export const DECOR_KEYS: Record<string, string>[] = Array.from({ length: DECOR_SLOTS }, (_, i) => ({
  decor: `decor${i + 1}`,
  colorA: `decor${i + 1}A`,
  colorB: `decor${i + 1}B`,
  colorC: `decor${i + 1}C`,
  amount: `decor${i + 1}Amount`,
}));
/** A slot nothing stands in. */
export const DECOR_EMPTY: Record<string, unknown> = { decor: 'none', colorA: OWN, colorB: OWN, colorC: OWN, amount: 1 };

type Side = [string, string, string, number?];
export interface LookSpec {
  id: string;
  label: string;
  walls: Side;
  floor: Side;
  ceil: Side;
  back?: Side;
  tv: TvKind;
  decor: [DecorKind, string?, string?, string?][];
  key: string;
  spill: string;
  ambient: number;
  fog: string;
  title: string;
  second: string;
  color: string;
  shadow: string;
  glow?: boolean;
  stand?: Side;
}

export const LOOKS: LookSpec[] = [
  { id: 'lounge', label: 'Warm lounge', walls: ['hstripe', '#f0a000', '#e88a00', 5], floor: ['spiral', '#f7a600', '#e8336d', 0.95], ceil: ['flat', '#dd8c00', '#dd8c00'], tv: 'wood', decor: [['arches']], key: '#fff0c8', spill: '#ffb21e', ambient: 0.74, fog: '#f0a000', title: 'Warm Lounge', second: 'Made-up room, side A', color: '#1c0b00', shadow: '#ff5f8f' },
  { id: 'stage', label: 'Night stage', walls: ['vstripe', '#171022', '#241736', 0.22], floor: ['checker', '#0d0a12', '#3a1f66', 0.5], ceil: ['flat', '#0b0810', '#0b0810'], tv: 'monitor', decor: [['beams'], ['amps']], key: '#8a5cff', spill: '#b46aff', ambient: 0.55, fog: '#140a22', title: 'Night Stage', second: 'Made-up room, side B', color: '#ffffff', shadow: '#7a20ff', glow: true, stand: ['flat', '#111015', '#111015'] },
  { id: 'moon', label: 'Moon base', walls: ['stars', '#05060d', '#dfe6ff', 1], floor: ['moon', '#9aa0ab', '#9aa0ab'], ceil: ['stars', '#05060d', '#dfe6ff', 1], tv: 'porthole', decor: [['rocks'], ['planet'], ['flag']], key: '#e8eeff', spill: '#9fc0ff', ambient: 0.45, fog: '#07080f', title: 'Moon Base', second: 'Made-up room, side C', color: '#ffffff', shadow: '#3550a0', stand: ['chrome', '#3b414c', '#c5cede'] },
  { id: 'kitchen', label: 'Tiled kitchen', walls: ['tile', '#ff6e9e', '#ffd9e6', 0.34], floor: ['checker', '#fff1f4', '#d81b60', 0.55], ceil: ['flat', '#ff8fb4', '#ff8fb4'], tv: 'pan', decor: [['bunting'], ['counters']], key: '#fff0f0', spill: '#ffd27a', ambient: 0.76, fog: '#e8447a', title: 'Sunday Kitchen', second: 'Made-up room, side D', color: '#ffffff', shadow: '#7a0c38' },
  { id: 'field', label: 'Summer field', walls: ['sky', '#2f7fc4', '#f4fbff', 0.55], floor: ['grass', '#c3a24c', '#7d6a26', 2], ceil: ['sky', '#2f7fc4', '#f4fbff', 0.5], tv: 'fridge', decor: [['grass'], ['trees'], ['balloon']], key: '#fff2cc', spill: '#ffe27a', ambient: 0.78, fog: '#2f7fb0', title: 'Summer Field', second: 'Made-up room, side E', color: '#ffffff', shadow: '#8a0f22' },
  { id: 'arcade', label: 'Neon arcade', walls: ['pixel', '#2d0f5c', '#4a1d8a', 0.22], floor: ['checker', '#180a33', '#ff2d95', 0.6], ceil: ['pixel', '#12062a', '#2d0f5c', 0.3], tv: 'cabinet', decor: [['invaders'], ['coins']], key: '#e0c8ff', spill: '#ff2d95', ambient: 0.7, fog: '#2a0d52', title: 'Neon Arcade', second: 'Made-up room, side F', color: '#ffd400', shadow: '#c2185b' },
  { id: 'chrome', label: 'Chrome dream', walls: ['haze', '#5b1f7c', '#e79ad8', 0.9], floor: ['chrome', '#2a1240', '#d8c8ff'], ceil: ['haze', '#5b1f7c', '#e79ad8', 0.9], back: ['haze', '#7a2f8c', '#b9ffc4', 1.1], tv: 'gilt', decor: [['pillars'], ['orbs']], key: '#ff9ae0', spill: '#8cffb0', ambient: 0.64, fog: '#4a1f66', title: 'Chrome Dream', second: 'Made-up room, side G', color: '#e8fbff', shadow: '#7b1fa2' },
  { id: 'clouds', label: 'Cloud trip', walls: ['sky', '#1565c0', '#ffffff', 0.6], floor: ['sky', '#f4f8ff', '#8fc0f0', 1], ceil: ['sky', '#1565c0', '#ffffff', 0.5], tv: 'wood', decor: [['clouds']], key: '#fff8e8', spill: '#ffffff', ambient: 0.84, fog: '#1f6fc0', title: 'Cloud Trip', second: 'Made-up room, side H', color: '#ffffff', shadow: '#c01818' },
];

/** The settings a look stands for, to write into the node in one step. */
export function lookParams(look: LookSpec): Record<string, unknown> {
  const side = (name: string, v: Side) => ({ [`${name}Pattern`]: v[0], [`${name}A`]: rgb(v[1]), [`${name}B`]: rgb(v[2]), [`${name}Size`]: v[3] ?? 1 });
  const out: Record<string, unknown> = {
    ...side('wall', look.walls),
    rightPattern: 'same',
    ...side('floor', look.floor),
    ...side('ceil', look.ceil),
    ...(look.back ? side('back', look.back) : { backPattern: 'same' }),
    tv: look.tv,
    tvColor: OWN,
    screenSize: 0.4,
    screenHeight: 0,
    keyColor: rgb(look.key),
    spill: rgb(look.spill),
    ambient: look.ambient,
    fog: rgb(look.fog),
    title: look.title,
    title2: look.second,
    titleColor: rgb(look.color),
    titleShadow: rgb(look.shadow),
    titleGlow: !!look.glow,
    titleAt: 'above',
    standPattern: 'none',
    ...(look.stand ? side('stand', look.stand) : {}),
  };
  for (let i = 0; i < DECOR_SLOTS; i++) {
    const d = look.decor[i];
    out[`decor${i + 1}`] = d?.[0] ?? 'none';
    for (const [j, k] of (['A', 'B', 'C'] as const).entries()) out[`decor${i + 1}${k}`] = d?.[j + 1] ? rgb(d[j + 1]!) : OWN;
    out[`decor${i + 1}Amount`] = 1;
  }
  return out;
}

export function roomData(p: Record<string, unknown>): RoomData {
  const num = (k: string, d: number) => (Number.isFinite(p[k]) ? (p[k] as number) : d);
  const text = (k: string) => String(p[k] ?? '');
  const col = (k: string): V3 => {
    const c = (p[k] ?? [0, 0, 0, 1]) as ColorValue;
    return [c[0], c[1], c[2]];
  };
  const own = (k: string): V3 | null => (((p[k] as ColorValue | undefined)?.[3] ?? 0) > 0 ? col(k) : null);
  const assets = (k: string) => (Array.isArray(p[k]) ? (p[k] as string[]) : []);
  const surface = (name: string): Surface => ({ p: (text(`${name}Pattern`) || 'flat') as PatternName, a: col(`${name}A`), b: col(`${name}B`), s: num(`${name}Size`, 1) });
  const walls = surface('wall');
  const same = (name: string) => (text(`${name}Pattern`) === 'same' ? walls : surface(name));
  const pictures = assets('pictures');
  const figures = assets('figures');
  const spots = parsePictureSpots(text('pictureSpots'));
  const figureSpots = parseFigureSpots(text('figureSpots'), figures.length);
  const face = assets('face')[0];
  return {
    floor: surface('floor'),
    ceil: surface('ceil'),
    left: walls,
    right: same('right'),
    back: same('back'),
    tv: { kind: (text('tv') || 'none') as TvKind, color: own('tvColor'), size: num('screenSize', 0.4), height: num('screenHeight', 0) },
    stand: text('standPattern') && text('standPattern') !== 'none' ? surface('stand') : null,
    decor: Array.from({ length: DECOR_SLOTS }, (_, i) => ({
      kind: (text(`decor${i + 1}`) || 'none') as DecorKind,
      colors: ['A', 'B', 'C'].map((k) => own(`decor${i + 1}${k}`)),
      amount: num(`decor${i + 1}Amount`, 1),
    })).filter((d) => d.kind !== 'none'),
    light: { key: col('keyColor'), spill: col('spill'), ambient: num('ambient', 0.7), fog: col('fog') },
    title: { text: text('title'), second: text('title2'), color: col('titleColor'), shadow: col('titleShadow'), glow: p.titleGlow === true, at: (text('titleAt') || 'above') as 'above', forward: num('titleForward', 0), fonts: assets('titleFont') },
    pictures: {
      assets: pictures,
      first: Math.round(num('pictureFirst', 0)),
      spots: text('pictureSpots').trim() ? spots : [{ side: 'left', height: 0.55, depth: 0.45, inset: 0.02 }, { side: 'right', height: 0.55, depth: 0.45, inset: 0.02 }],
      frame: col('pictureFrame'),
      size: num('pictureSize', 0.3),
    },
    figures: { assets: figures, spots: figureSpots.length ? figureSpots : autoFigureSpots(figures.length) },
    face: face ? { asset: face, width: num('faceWidth', 4.65), mouthX: num('mouthX', 0.53), mouthY: num('mouthY', 0.62) } : null,
  };
}

export function roomValue(data: RoomData): RoomValue {
  return { kind: 'room', key: hashText(JSON.stringify(data)), data };
}

/** The made-up rooms shown while nothing is wired. */
export function lookRoom(i: number): RoomValue {
  return roomValue(roomData(lookParams(LOOKS[i])));
}
