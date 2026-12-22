/**
 * The scenes used by color-pixels.test.ts: one per color setting that can read a picture pixel by pixel since it became possible.
 * Each says which node, which settings make the color show, and what else has to be wired.
 */
import { setAnimalPoseService } from '../lib/animal-pose-bridge';
import { setFaceCaptureService } from '../lib/face-capture-bridge';
import { FACE_EXPRESSIONS, FACE_MESH_POINTS } from '../lib/face-capture';
import { rasterPad } from '../lib/path-text';
import { pathFromFrame } from '../lib/path';
import type { Host, TextSpec } from '../types';

export interface Scene {
  node: string;
  keys: string[];
  params?: Record<string, unknown>;
  /** Other nodes to wire in: input port -> [node type, its output port, params]. */
  feed?: Record<string, [string, string, Record<string, unknown>?]>;
  seconds?: number;
  /** A picture / path input that must be fed by a test source. */
  still?: 'image';
  path?: boolean;
}

export const SCENES: Scene[] = [
  { node: 'wave-lines', keys: ['lineColor', 'background'] },
  { node: 'test-pattern', keys: ['color'], params: { cell: 24, line: 8 } },
  { node: 'clouds', keys: ['cloudColor', 'shadowColor', 'skyTop', 'skyHorizon'], params: { ownColors: true, cover: 0.5 } },
  { node: 'clouds', keys: ['plainColor'], params: { background: 'plain', cover: 0.4 } },
  { node: 'water-surface', keys: ['deep', 'shallow', 'skyTop', 'skyHorizon'], params: { preset: 'custom' } },
  { node: 'fluid-2d', keys: ['background'], seconds: 0.5 },
  { node: 'fluid-2d', keys: ['flameInner', 'flameOuter'], params: { look: 'fire', flameColor: 'custom' }, seconds: 1 },
  { node: 'arena-view', keys: ['heroColor', 'groundColor'] },
  { node: 'blocks-view', keys: ['body'], params: { zoom: 6 }, feed: { blocks: ['block-world', 'blocks'], player: ['vector', 'vector', { x: 48, y: 30 }] } },
  { node: 'animal-pose', keys: ['lineColor'], params: { animal: 'all', count: 1, smoothing: 0 }, still: 'image' },
  { node: 'face-capture', keys: ['lineColor'], params: { smoothing: 0, faces: 1, strength: 1 }, still: 'image' },
  { node: 'text-path', keys: ['color'], params: { text: 'xxxxxxxx', fontSize: 40, spacing: 0, side: 'on' }, path: true },
  { node: 'path-3d', keys: ['color'], params: { shape: 'circle', size: 3, width: 6 } },
];

export const TEXT_HOST: Host = {
  assetInfo: () => null,
  assetFrame: async () => null,
  rasterizeText: (spec: TextSpec) => {
    const pad = rasterPad(spec.sizePx);
    const w = 90 + 2 * pad;
    const h = 30 + 2 * pad;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = pad; y < pad + 30; y++) for (let x = pad; x < pad + 90; x++) data.set([255, 255, 255, 255], (y * w + x) * 4);
    return { data, width: w, height: h };
  },
};

export const LINE = pathFromFrame([[0.05, 0.5], [0.95, 0.5]], false, 'sharp');

/** Stand-ins for the animal and face finders (the models are app only). */
export function fakeFinders(): () => void {
  const P: [number, number][] = [[0.8, 0.3], [0.82, 0.3], [0.85, 0.36], [0.72, 0.4], [0.2, 0.4], [0.68, 0.5], [0.68, 0.65], [0.68, 0.8], [0.72, 0.5], [0.72, 0.65], [0.72, 0.8], [0.25, 0.5], [0.25, 0.65], [0.25, 0.8], [0.29, 0.5], [0.29, 0.65], [0.29, 0.8]];
  setAnimalPoseService({ open: async () => ({ provider: 'fake', detect: async () => [{ label: 'cat', score: 0.9, box: [0.15, 0.25, 0.9, 0.85] as [number, number, number, number], points: P, pointScores: Array(17).fill(0.9) }] }) });
  const points: [number, number][] = Array.from({ length: FACE_MESH_POINTS }, (_, i) => {
    const a = (i / FACE_MESH_POINTS) * Math.PI * 2;
    return [0.5 + 0.35 * Math.cos(a), 0.5 + 0.3 * Math.sin(a)];
  });
  const expressions = Object.fromEntries(FACE_EXPRESSIONS.map((n) => [n, 0])) as Record<string, number>;
  setFaceCaptureService({ open: async () => ({ provider: 'fake', detect: async () => [{ expressions, head: [0, 0, 0, 1] as [number, number, number, number], box: { x: 0.15, y: 0.2, w: 0.7, h: 0.6 }, points, score: 1 }] }) });
  return () => {
    setAnimalPoseService(null);
    setFaceCaptureService(null);
  };
}
