import type { NodeGpu, PointsValue } from '../../types';
import { pointsOnCpu } from '../points-gpu';
import type { PointsSolver } from './solver';
import { MAX_EMITTER, type EmitterData } from './spec';

/** The emitter points as the arrays the birth shader reads (thinned evenly past MAX_EMITTER). Null when there are none. */
export function emitterData(v: PointsValue | null): EmitterData | null {
  if (!v || v.count <= 0 || v.P.length < 3) return null;
  const n = Math.min(v.count, Math.floor(v.P.length / 3));
  const step = Math.max(1, Math.ceil(n / MAX_EMITTER));
  const count = Math.ceil(n / step);
  const N = v.attrs.N && v.attrs.N.size === 3 ? v.attrs.N.data : null;
  const Cd = v.attrs.Cd && v.attrs.Cd.size === 4 ? v.attrs.Cd.data : null;
  const sz = v.attrs.size && v.attrs.size.size === 1 ? v.attrs.size.data : null;
  const pos = new Float32Array(count * 4);
  const nrm = new Float32Array(count * 4);
  const col = new Float32Array(count * 4).fill(1);
  for (let j = 0, i = 0; j < count; j++, i += step) {
    pos[j * 4] = v.P[i * 3];
    pos[j * 4 + 1] = v.P[i * 3 + 1];
    pos[j * 4 + 2] = v.P[i * 3 + 2];
    pos[j * 4 + 3] = sz ? sz[i] : 0;
    if (N) {
      nrm[j * 4] = N[i * 3];
      nrm[j * 4 + 1] = N[i * 3 + 1];
      nrm[j * 4 + 2] = N[i * 3 + 2];
    }
    if (Cd) for (let c = 0; c < 4; c++) col[j * 4 + c] = Cd[i * 4 + c];
  }
  return { count, pos, nrm, col, hasN: !!N, hasCd: !!Cd, hasSize: !!sz };
}

/** Emitter points of a wired value, reading them back from the graphics card first when they live there only. */
export async function emitterFrom(gpu: NodeGpu, v: PointsValue | null): Promise<EmitterData | null> {
  if (!v) return null;
  const cpu = v.gpu && v.P.length === 0 && v.count > 0 ? await pointsOnCpu(gpu, v) : v;
  return emitterData(cpu);
}

/** Hand a solver the points to be born from. Points that live on the card only stay there (no read-back), unless they need thinning. */
export async function giveEmitter(solver: PointsSolver, gpu: NodeGpu, v: PointsValue | null): Promise<void> {
  if (v?.gpu && v.P.length === 0 && v.count > 0 && v.count <= MAX_EMITTER) solver.setEmitterTextures(v.count, v.gpu.width, v.gpu.pos, v.gpu.col);
  else solver.setEmitter(await emitterFrom(gpu, v));
}
