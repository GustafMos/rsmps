/** What the four nature nodes (Snow, Glacier, Coastline, Lakes) share: run a simulation seamlessly and make its terrain re-makeable. */
import { regionOf } from './terrain';
import { maxSimSide, type PackedMasks, type SimResult } from './terrain-sim';
import { simulateOver, type SeamlessWindow } from './terrain-windows';
import type { TerrainValue } from '../types';

type NatureGpu = Parameters<typeof maxSimSide>[0] & Parameters<typeof simulateOver>[0];

export const SEAMLESS_PARAM = {
  seamless: { type: 'bool', default: false, advanced: true, label: 'Seamless edges', hint: 'Turn on when this land sits next to another chunk (Move X 1, Move Y 1 ...): the result then carries across the edge with no seam. Takes about 4 to 9 times longer. Very big lands do it automatically.' },
} as const;

export const SEAMLESS_STEP = 'Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the result carries across the edge without a seam. Very big lands (Ultra, Huge) always do this.';

/**
 * Runs `run` over the node's own window (or the window grid) and returns the terrain with `region` and `remake` set, plus the packed masks
 * (belong to the caller: free with gpu.recycle once the mask pictures are made).
 */
export function natureSim(
  gpu: NatureGpu,
  src: TerrainValue,
  o: { seamless: boolean; masks: boolean; run: (s: TerrainValue, win: SeamlessWindow, masks: boolean) => SimResult },
): { terrain: TerrainValue; masks?: PackedMasks } {
  const maxSide = maxSimSide(gpu);
  const own = regionOf(src);
  const res = simulateOver(gpu, src, { region: own, size: src.size }, { seamless: o.seamless, maxSide }, (s, w) => o.run(s, w, o.masks));
  const terrain: TerrainValue = {
    ...res.terrain,
    remake: (region, size) => {
      const r = simulateOver(gpu, src, { region, size }, { seamless: o.seamless, maxSide }, (s, w) => o.run(s, w, false));
      return { ...r.terrain, region, remake: terrain.remake };
    },
  };
  return { terrain, masks: res.masks };
}
