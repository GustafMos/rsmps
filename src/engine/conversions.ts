/**
 * The wiring rulebook: every pair of wire kinds that may be joined, and what happens to the value on the way (0.9 workstream 3).
 * ONE table, read by the kernel (canConnect, the evaluator), the graph UI (the chip in the middle of a converting wire, drag outlines),
 * the handbook and the MCP server. docs/ENGINE.md "Wiring rulebook" prints the same table in words.
 *
 * KERNEL file. Pure data + pure helpers: no GPU here. The code that actually converts values lives in `convert-run.ts`.
 */
import type { SocketType } from './types';
import type { Gpu } from './gpu/gpu';
import { POINTS_CONVERSIONS } from './lib/points-rules';

/** One way of turning a `from` value into a `to` value. */
export interface ConversionWay {
  /** Stable id, saved on the wire (`Edge.convert`) when it is not the default. Never rename once shipped. */
  id: string;
  /** Short words for the chip on the wire, e.g. "color → layer". Plain words, no jargon. */
  chip: string;
  /** One sentence for the chip menu and the handbook: what this way does. */
  describe: string;
  /** A node type that does the same job with settings to tune; the chip menu offers "Insert <its title>" (one undo step). */
  insertNode?: string;
}

/** A pair of wire kinds that may be joined. `ways[0]` is the default; the rest are picked from the chip. */
export interface Conversion {
  from: SocketType;
  to: SocketType;
  ways: ConversionWay[];
}

const PAINTED_WORDS = 'The picture is laid on the model by its own texture layout, or from the front if it has none. White is where it applies.';

/** The table. Same-kind wires are not listed (they never convert). Keep it sorted by `from`; add new pairs only here (plus a runner in convert-run.ts). */
export const CONVERSIONS: Conversion[] = [
  {
    from: 'color',
    to: 'image',
    ways: [{ id: 'color-layer', chip: 'color → layer', describe: 'The color becomes a flat picture the size of the canvas.' }],
  },
  {
    from: 'image',
    to: 'color',
    ways: [
      // an absent `convert` keeps this meaning (saved projects): per pixel on the settings that always did it, the average everywhere else
      { id: 'picture-colors', chip: 'picture → colors', describe: 'As saved: pixel by pixel on the settings that always did it, otherwise the average color.' },
      // the editor writes this one on wires a person makes onto a setting that can read a picture pixel by pixel
      { id: 'picture-pixels', chip: 'per pixel', describe: 'Each pixel takes the color of the picture under it.' },
      { id: 'average-color', chip: 'average color', describe: 'Always use the one average color of the whole picture.' },
    ],
  },
  {
    from: 'image',
    to: 'mask',
    ways: [
      { id: 'picture-brightness', chip: 'luma → mask', describe: 'Bright parts of the picture become the mask.', insertNode: 'image-to-mask' },
      // the editor writes this one on wires a person makes; an absent `convert` stays ways[0], so older projects keep their masks
      { id: 'picture-auto', chip: 'auto → mask', describe: 'Uses the see-through parts when the picture has any, otherwise its brightness.' },
      { id: 'picture-alpha', chip: 'alpha → mask', describe: 'The see-through parts are left out: opaque parts become the mask.' },
      { id: 'picture-red', chip: 'red → mask', describe: 'The red of the picture becomes the mask.' },
      { id: 'picture-green', chip: 'green → mask', describe: 'The green of the picture becomes the mask.' },
      { id: 'picture-blue', chip: 'blue → mask', describe: 'The blue of the picture becomes the mask.' },
    ],
  },
  {
    from: 'mask',
    to: 'color',
    ways: [
      { id: 'mask-colors', chip: 'picture → colors', describe: 'As saved: pixel by pixel on the settings that always did it, otherwise the average value.' },
      { id: 'mask-pixels', chip: 'per pixel', describe: 'Each pixel takes the grey of the mask under it.' },
      { id: 'mask-average-color', chip: 'average color', describe: 'Always use the one average value of the whole mask.' },
    ],
  },
  {
    from: 'mask',
    to: 'image',
    ways: [{ id: 'mask-picture', chip: 'mask → picture', describe: 'The mask is used as a grey picture.' }],
  },
  {
    from: 'mask',
    to: 'surface',
    ways: [{ id: 'painted-surface', chip: 'painted → surface', describe: PAINTED_WORDS }],
  },
  {
    from: 'image',
    to: 'surface',
    ways: [{ id: 'picture-surface', chip: 'painted → surface', describe: PAINTED_WORDS }],
  },
  ...POINTS_CONVERSIONS,
];

/** What a runtime converter gets besides the value: the GPU, and a key that names the upstream result (for caching inside the evaluator). */
export interface ConvertEnv {
  gpu: Gpu;
  key: string;
  /** The picture size the wire's receiver works at (points → picture draws at this size). */
  canvas?: { width: number; height: number; unit: number };
}
/** Turns one value into another for one way id. Lives in convert-run.ts (or lib/points-convert.ts for points ways). */
export type ConvertRunner = (value: unknown, env: ConvertEnv) => unknown | Promise<unknown>;

/** The way ids that ask for per pixel: what a wire made by a person onto a per-pixel color setting saves. */
export const PIXEL_WAYS: Readonly<Record<'image' | 'mask', string>> = { image: 'picture-pixels', mask: 'mask-pixels' };
export const isPixelWay = (id: string | undefined): boolean => id === PIXEL_WAYS.image || id === PIXEL_WAYS.mask;

/** Ways a wire keeps when a group is flattened: the ones the editor writes on hand-made wires. The older ways were never carried into groups, and saved groups must not change. */
export const carriedIntoGroups = (id: string | undefined): boolean => isPixelWay(id) || id === 'picture-auto';

/**
 * Does a color setting read the wired picture (or mask) pixel by pixel? `perPixel` is the setting's flag (`ColorParam.perPixel`), `wayId`
 * the way the wire uses (`conversionWay(...).id`). `true` settings always did, so the old default way counts too; `'new'` settings became
 * per pixel later, so only the explicit way does (a wire saved before keeps its average).
 */
export function readsPerPixel(perPixel: boolean | 'new' | undefined, wayId: string | undefined): boolean {
  if (!perPixel) return false;
  if (isPixelWay(wayId)) return true;
  return perPixel === true && (wayId === 'picture-colors' || wayId === 'mask-colors');
}

/** The conversion for a pair, or null when the kinds are the same or cannot be joined. */
export function conversionFor(from: SocketType, to: SocketType): Conversion | null {
  if (from === to) return null;
  return CONVERSIONS.find((c) => c.from === from && c.to === to) ?? null;
}

/** The way a wire uses: its saved `convert` id if the pair offers it, else the default. Null when nothing converts. */
export function conversionWay(from: SocketType, to: SocketType, convert?: string): ConversionWay | null {
  const c = conversionFor(from, to);
  if (!c) return null;
  return (convert && c.ways.find((w) => w.id === convert)) || c.ways[0];
}
