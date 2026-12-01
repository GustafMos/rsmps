/**
 * "Bottom" of the Pivot section: where the lowest point of an object is, in the units the Pivot numbers use (the object's own units at scale 1,
 * measured from its middle, before it is turned). Pure maths on parsed data; `bottomPivotY` loads the file when the node has one.
 */
import { parseModelBytes } from '../../engine/lib/gen-model-load';
import type { ParsedModel } from '../../engine/lib/gen-model';
import { estimateUp, IDENTITY3, ORIENT_Y_DOWN, ORIENT_Z_UP, type Mat3, type SplatCloud } from '../../engine/lib/splat-cloud';
import { parseSplatBytes } from '../../engine/lib/splat-ply';
import { supportOf } from '../../engine/nodes/generate/object-3d.node';
import type { NodeInstance } from '../../engine/types';

/** A model: its lowest point, with the same Fit to view the renderer uses (the middle of the bounds goes to 0 and the radius to about 0.95). */
export function modelBottomY(bounds: ParsedModel['bounds'], autoFit: boolean): number {
  const { min, max } = bounds;
  if (!autoFit) return min[1];
  const radius = 0.5 * Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
  return ((min[1] - (min[1] + max[1]) / 2) * 0.95) / radius;
}

const ORIENT = { asis: IDENTITY3, ydown: ORIENT_Y_DOWN, zup: ORIENT_Z_UP } as const;

/** A splat scene: the lowest point after the up-axis fix and Fit to view, ignoring the lowest 1 percent (stray floaters). */
export function splatBottomY(cloud: SplatCloud, autoFit: boolean, orientation: string): number {
  const A: Mat3 = !orientation || orientation === 'auto' ? estimateUp(cloud).matrix : ORIENT[orientation as keyof typeof ORIENT] ?? IDENTITY3;
  const centre = autoFit ? cloud.core.centre : [0, 0, 0];
  const k = autoFit ? 0.95 / cloud.core.radius : 1;
  const n = cloud.count;
  const m = Math.min(n, 65536);
  const ys = new Float32Array(m);
  for (let j = 0; j < m; j++) {
    const i = Math.min(n - 1, Math.floor((j * n) / m));
    const x = cloud.positions[i * 3] - centre[0];
    const y = cloud.positions[i * 3 + 1] - centre[1];
    const z = cloud.positions[i * 3 + 2] - centre[2];
    ys[j] = k * (A[3] * x + A[4] * y + A[5] * z);
  }
  ys.sort();
  return ys[Math.floor((m - 1) * 0.01)] ?? 0;
}

/** The pivot Y that puts the pivot on the floor of this node's object, or null when that is not known (no file chosen, or a Picture to Splats). */
export async function bottomPivotY(node: NodeInstance, defaults: Record<string, unknown>, bytesOf: (id: string) => Promise<ArrayBuffer | null>): Promise<number | null> {
  const get = (k: string): unknown => node.params[k] ?? defaults[k];
  const first = (k: string): string | null => {
    const v = get(k);
    return Array.isArray(v) && typeof v[0] === 'string' ? v[0] : null;
  };
  if (node.type === 'object-3d' && get('shape') !== 'custom') return -supportOf(String(get('shape') ?? 'cube'), [0, -1, 0], Number(get('bevel') ?? 0) * 0.55);
  const modelId = node.type === 'object-3d' || node.type === 'model-3d' ? first('model') : null;
  if (modelId) {
    const bytes = await bytesOf(modelId);
    return bytes ? modelBottomY(parseModelBytes(bytes).bounds, get('autoFit') !== false) : null;
  }
  const splatId = node.type === 'splat-3d' ? first('file') : null;
  if (splatId) {
    const bytes = await bytesOf(splatId);
    return bytes ? splatBottomY(parseSplatBytes(bytes), get('autoFit') !== false, String(get('orientation') ?? 'auto')) : null;
  }
  return null;
}

/** Can Bottom be offered for this node type at all? (Picture to Splats and a trained scene have no known floor.) */
export const hasKnownBottom = (type: string): boolean => type === 'object-3d' || type === 'model-3d' || type === 'splat-3d';
