import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, terrainSeamlessWarning, TERRAIN_PREVIEW, regionOf, withPreview } from '../../lib/terrain';
import { EROSION_MASKS, erodeTerrainMasks, maxSimSide, type PackedMasks } from '../../lib/terrain-sim';
import { simulateOver } from '../../lib/terrain-windows';
import type { MaskValue, TerrainValue } from '../../types';

/** One mask of the packed masks as a mask picture (the value of channel `ch`). */
const maskOf = (gpu: { passMask(o: never): MaskValue }, m: PackedMasks, name: string, size: number): MaskValue => {
  const ch = 'rgba'[m.names.indexOf(name)];
  return gpu.passMask({
    label: `terrain-erosion-${name}`,
    size: { width: size, height: size, unit: 1 },
    textures: { m: { texture: m.texture } },
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { let v = textureSampleLevel(m, smp, uv, 0.0).${ch}; return vec4f(vec3f(v), 1.0); }`,
  } as never);
};
const showMasks = (p: Record<string, unknown>) => p.__advanced === true;

/** Erosion: rain runs down the land for a while and carves gullies and river valleys, leaving soft fans of soil below. */
export default defineNode({
  id: 'terrain-erosion',
  title: 'Erosion',
  category: 'terrain',
  description: 'Rain runs down the land and carves gullies and river valleys, then drops the soil it carried in soft fans at the bottom. Makes any terrain look old and real.',
  guide: {
    does: 'Lets rain wear the land down over time: sharp gullies on the slopes, wider valleys, and flat soil where the water slows.',
    steps: [
      'Wire a terrain (Mountains is a good start) into Terrain, and Erosion’s Terrain into Terrain 3D.',
      'Raise Time to let the rain work longer; Strength makes each stream dig deeper.',
      'Rain sets how wet the land is: little rain gives fine gullies, a lot gives big river valleys.',
      'Tick Advanced settings for three extra pictures you can wire onward: Flow (where the water ran, rivers are bright), Wear (where soil was taken away) and Deposit (where it piled up). Use them to paint rivers, mud or grass.',
      'Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the erosion carries across the edge without a seam. Very big lands (Ultra, Huge) always do this.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to wear down, e.g. from Mountains.' }],
    seeAlso: ['terrain-mountains', 'terrain-3d', 'terrain-crumble'],
  },
  keywords: ['terrain', 'erosion', 'erode', 'rain', 'river', 'rivers', 'gully', 'gullies', 'valley', 'water', 'weathering', 'hydraulic', 'flow', 'sediment', 'realistic'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: {
    ...TERRAIN_OUTPUTS,
    flow: { type: 'mask', label: 'Flow', visibleIf: showMasks },
    wear: { type: 'mask', label: 'Wear', visibleIf: showMasks },
    deposit: { type: 'mask', label: 'Deposit', visibleIf: showMasks },
  },
  optionalOutputs: ['preview', 'flow', 'wear', 'deposit'],
  previewOutput: 'preview',
  defaultPins: ['time', 'strength'],
  params: {
    time: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Time', hint: 'How long the rain works on the land. Longer is slower to calculate, especially at high Detail.' },
    strength: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Strength', hint: 'How deep each stream digs. 0 = the land hardly changes.' },
    rain: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Rain', hint: 'Little rain: fine gullies on the slopes. Lots of rain: big river valleys.' },
    seamless: { type: 'bool', default: false, advanced: true, label: 'Seamless edges', hint: 'Turn on when this land sits next to another chunk (Move X 1, Move Y 1 ...): the erosion then carries across the edge with no seam. Takes about 4 to 9 times longer. Very big lands do it automatically.' },
  },
  heavy: {
    // No detail setting to raise: its size comes from the terrain wired in. Long erosion is slow to recalculate when edited.
    liveWarning: (p) => ((p.time as number) > 0.8 ? 'Long erosion is slow to recalculate. Lower Time while live.' : terrainSeamlessWarning(p)),
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to wear it down' : `Erosion · time ${p.time} · strength ${p.strength}${p.seamless ? ' · seamless edges' : ''}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const gpu = ctx.gpu;
    const t = p.time as number;
    const strength = p.strength as number;
    const rain = p.rain as number;
    const seamless = p.seamless === true;
    const wantMasks = ctx.wants('flow') || ctx.wants('wear') || ctx.wants('deposit');
    const maxSide = maxSimSide(gpu);
    const own = regionOf(src);
    const run = (masks: boolean) => (s: TerrainValue) =>
      erodeTerrainMasks(gpu, s, {
        steps: Math.round(t * 240 * Math.max(0.5, s.size / 512)),
        rain: 0.004 + 0.03 * rain,
        capacity: 0.5 + 3 * strength,
        erode: 0.02 + 0.08 * strength,
        deposit: 0.05,
        evaporate: 0.05,
      }, masks);
    const res = simulateOver(gpu, src, { region: own, size: src.size }, { seamless, maxSide }, run(wantMasks));
    const terrain: TerrainValue = {
      ...res.terrain,
      // the same land over another window / size: always through the window grid, so tiles of one land join
      remake: (region, size) => {
        const r = simulateOver(gpu, src, { region, size }, { seamless, maxSide }, run(false));
        return { ...r.terrain, region, remake: terrain.remake };
      },
    };
    const out: Record<string, unknown> = withPreview(ctx, terrain);
    if (res.masks) {
      for (const name of EROSION_MASKS) if (ctx.wants(name)) out[name] = maskOf(gpu as never, res.masks, name, src.size);
      gpu.recycle({ texture: res.masks.texture });
    }
    return out as never;
  },
});
