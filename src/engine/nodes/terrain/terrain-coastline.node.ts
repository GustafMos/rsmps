import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, terrainSeamlessWarning } from '../../lib/terrain';
import { TERRAIN_BASE_Y } from '../../lib/terrain-render';
import { COAST_MASKS, coastTerrain, natureMask, naturePreview } from '../../lib/terrain-nature';
import { SEAMLESS_PARAM, SEAMLESS_STEP, natureSim } from '../../lib/terrain-nature-node';
import { WATER_PRESETS } from '../../lib/water';
import type { WaterValue } from '../../types';

const showMasks = (p: Record<string, unknown>) => p.__advanced === true;

/**
 * Coastline: a sea level; waves wear the land next to the water into gentle beaches and, where the land is high, into cliffs; the sea floor goes smooth.
 */
export default defineNode({
  id: 'terrain-coastline',
  title: 'Coastline',
  category: 'terrain',
  description: 'Floods the low ground with sea and lets the waves shape the shore: soft sandy beaches where the land is low, cliffs where it is high, and a smooth sea floor. Also gives the sea for Terrain 3D.',
  guide: {
    does: 'Chooses a sea level and shapes the land where it meets the water into beaches and cliffs. It also makes the sea itself, at exactly that level.',
    steps: [
      'Wire a terrain (Mountains is a good start) into Terrain. The viewer shows the sea in blue and the beaches in sand.',
      'Move Sea level up to flood more land, down for a drier world. Beach width sets how far the beaches reach inland. Wave wear sets how much the waves change the shore: 0 leaves the land alone.',
      'Wire Terrain into Terrain 3D, and Water into Terrain 3D’s Water, to see the sea in 3D. If you change Terrain 3D’s Height or Move Y, give Coastline the same numbers under Advanced so the sea stays at the right level.',
      'Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the result carries across the edge without a seam. Very big lands (Ultra, Huge) always do this.',
    ],
    needs: [{ input: 'terrain', hint: 'The land that meets the sea, e.g. from Mountains.' }],
    seeAlso: ['terrain-mountains', 'terrain-3d', 'terrain-lakes', 'water-surface'],
  },
  keywords: ['terrain', 'coast', 'coastline', 'sea', 'ocean', 'beach', 'shore', 'cliff', 'waves', 'island', 'sea level', 'flood', 'water', 'bay', 'sand'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: {
    ...TERRAIN_OUTPUTS,
    sea: { type: 'mask', label: 'Sea' },
    water: { type: 'water', label: 'Water' },
    beach: { type: 'mask', label: 'Beach', visibleIf: showMasks },
  },
  optionalOutputs: ['preview', 'sea', 'beach'],
  previewOutput: 'preview',
  defaultPins: ['sea', 'beach'],
  params: {
    sea: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Sea level', hint: 'How high the sea stands. Everything lower is under water: 0 = dry, 1 = only the highest peaks stay dry.' },
    beach: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Beach width', hint: 'How far the gentle beaches reach inland from the water. Where the land is higher than that, it ends in a cliff.' },
    waves: { type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Wave wear', advanced: true, hint: 'How much the waves change the shore. 0 = the land stays exactly as it is, 1 = fully worn beaches, cliffs and a smooth sea floor.' },
    seaDepth: { type: 'number', default: 0.5, min: 0.02, max: 1, step: 0.01, label: 'Sea depth', advanced: true, hint: 'How deep the sea floor goes a little way out from the shore.' },
    cliff: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Cliff steepness', advanced: true, hint: '0 = slopes behind the beach, 1 = near vertical cliffs.' },
    height3d: { type: 'number', default: 1.5, min: 0.01, max: 20, step: 0.01, label: 'Terrain 3D Height', advanced: true, hint: 'The Height you use in Terrain 3D (default 1.5). Only used to place the sea at the right level there.' },
    moveY3d: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, label: 'Terrain 3D Move Y', advanced: true, hint: 'The Move Y you use in Terrain 3D (default 0). Only used to place the sea at the right level there.' },
    ...SEAMLESS_PARAM,
  },
  heavy: {
    // No detail setting to raise: its size comes from the terrain wired in.
    liveWarning: (p) => terrainSeamlessWarning(p),
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to give it a coast' : `Sea at ${Math.round((p.sea as number) * 100)}% height · beach ${p.beach}${p.seamless ? ' · seamless edges' : ''}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const gpu = ctx.gpu;
    const wantPreview = ctx.wants('preview');
    const wantMask = ctx.wants('sea') || ctx.wants('beach');
    const res = natureSim(gpu, src, {
      seamless: p.seamless === true,
      masks: wantPreview || wantMask,
      run: (s, w, masks) => {
        const dens = s.size / w.region.extent;
        return coastTerrain(gpu, s, w.region.extent, {
          sea: p.sea as number,
          beachWidth: (0.02 + 0.08 * (p.beach as number)) * dens,
          beachSlope: 0.09,
          cliffSlope: 0.8 + 2.2 * (p.cliff as number),
          waves: p.waves as number,
          shelfDepth: 0.05 + 0.4 * (p.seaDepth as number),
          shelfLen: 0.07 * dens,
        }, masks);
      },
    });
    const look = WATER_PRESETS.ocean;
    const water: WaterValue = {
      kind: 'water',
      level: TERRAIN_BASE_Y + (p.moveY3d as number) + (p.sea as number) * (p.height3d as number),
      waves: { height: 0.04, size: 4, choppy: 0.25, windDeg: 20, speed: 1 },
      phase: 0,
      depth: 2,
      endless: true,
      half: 6,
      center: [0, 0],
      deep: [look.deep[0], look.deep[1], look.deep[2]],
      shallow: [look.shallow[0], look.shallow[1], look.shallow[2]],
      clarity: 0.3,
      foam: 0.3,
      foamColor: [0.93, 0.96, 0.98],
    };
    const out: Record<string, unknown> = { terrain: res.terrain, water };
    if (wantPreview) out.preview = naturePreview(gpu as never, res.terrain, res.masks, [{ mask: 0, color: [0.12, 0.38, 0.58], water: true }, { mask: 1, color: [0.88, 0.8, 0.55] }]);
    if (res.masks) {
      if (ctx.wants('sea')) out.sea = natureMask(gpu as never, res.masks, COAST_MASKS[0], src.size, 'terrain-coast-sea');
      if (ctx.wants('beach')) out.beach = natureMask(gpu as never, res.masks, COAST_MASKS[1], src.size, 'terrain-coast-beach');
      gpu.recycle({ texture: res.masks.texture });
    }
    return out as never;
  },
});
