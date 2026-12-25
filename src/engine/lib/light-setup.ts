/**
 * One-step lamp setups. "Add a light" (3D Scene, Relight), "Three-point light" (the same two) and "Light with lamps" (a model node: put it
 * in a 3D Scene and add a light). Real wires only; the editor runs each as one undo step.
 */
import type { Registry } from '../define';
import { addNode, connect, setParam } from '../graph';
import type { GraphDoc, ModelPart, NodeInstance } from '../types';
import { VIDEO_LAMP } from './relight';
import { putInScene, sceneOf } from './scene-setup';

type V3 = [number, number, number];

/** The socket that takes lamps on a node that can be lit, or null. */
export const lampPort = (node: NodeInstance | undefined): 'models' | 'lights' | null =>
  node?.type === 'scene-3d' ? 'models' : node?.type === 'relight' || node?.type === 'smoke-from-depth' || node?.type === 'depth-fire-smoke' ? 'lights' : null;

/** A free spot left of the host for a new node. */
export function freeSpot(g: GraphDoc, host: NodeInstance): { x: number; y: number } {
  const x = host.x - 320;
  let y = host.y;
  while (g.nodes.some((n) => Math.abs(n.x - x) < 240 && Math.abs(n.y - y) < 160)) y += 180;
  return { x, y };
}

export function addLight(g: GraphDoc, registry: Registry, hostId: string, params: Record<string, unknown> = {}): { graph: GraphDoc; lightId: string } {
  const host = g.nodes.find((n) => n.id === hostId);
  const port = lampPort(host);
  if (!host || !port) throw new Error('Select a 3D Scene, a Relight or a Depth Smoke to add a light to.');
  const added = addNode(g, registry, 'light-3d', freeSpot(g, host), params);
  return { graph: connect(added.graph, registry, { node: added.node.id, port: 'model' }, { node: hostId, port }), lightId: added.node.id };
}

/* -------------------------------- Three-point light ------------------------------------ */

export const THREE_POINT = ['Key light', 'Fill light', 'Rim light'] as const;

/** What the lamps are placed around: the middle of the subject, half its largest side and the way the camera looks. */
export interface Stage {
  center: V3;
  size: number;
  forward: V3;
}
/** Relight's own space: the picture stands about the camera's target, two units deep. */
export const RELIGHT_STAGE: Stage = { center: [0, 0, 0], size: 1, forward: [0, 0, 1] };

function boxOf(part: ModelPart): { min: V3; max: V3 } {
  const m = part.matrix;
  const b = part.mesh.bounds;
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) {
    for (let r = 0; r < 3; r++) {
      const w = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
      min[r] = Math.min(min[r], w);
      max[r] = Math.max(max[r], w);
    }
  }
  return { min, max };
}

/**
 * The subject of a scene's parts: the box around the things that stand up. Floors, walls and backdrops (flat: the thinnest side under a
 * tenth of the widest) do not count unless there is nothing else.
 */
export function stageOf(parts: readonly ModelPart[], forward: V3 = [0, 0, 1]): Stage {
  const boxes = parts.filter((p) => p.mesh.triangleCount > 0 && p.matrix.length === 16 && !p.lampBody).map(boxOf);
  const flat = (b: { min: V3; max: V3 }) => {
    const s = [0, 1, 2].map((i) => b.max[i] - b.min[i]);
    return Math.min(...s) < 0.1 * Math.max(...s);
  };
  const solid = boxes.filter((b) => !flat(b));
  const use = solid.length ? solid : boxes;
  if (!use.length) return { ...RELIGHT_STAGE, forward };
  const min = [0, 1, 2].map((i) => Math.min(...use.map((b) => b.min[i])));
  const max = [0, 1, 2].map((i) => Math.max(...use.map((b) => b.max[i])));
  return {
    center: [0, 1, 2].map((i) => (min[i] + max[i]) / 2) as V3,
    size: Math.max(0.25, Math.max(...[0, 1, 2].map((i) => max[i] - min[i])) / 2),
    forward,
  };
}

const round = (v: number) => Math.round(v * 100) / 100;

/** The settings of the three lamps around a stage. `shallow` = a picture with depth (Relight): the rim sits just behind the subject. */
export function threePointLamps(stage: Stage, shallow: boolean): { label: string; params: Record<string, unknown> }[] {
  const s = stage.size;
  const n = Math.hypot(stage.forward[0], stage.forward[2]);
  const f: V3 = n > 1e-4 ? [stage.forward[0] / n, 0, stage.forward[2] / n] : [0, 0, 1];
  const right: V3 = [f[2], 0, -f[0]];
  const c = stage.center;
  const lamp = (label: string, [x, y, z]: V3, power: number, aimUp: number, more: Record<string, unknown>) => {
    const pos = [0, 1, 2].map((i) => round(c[i] + s * (right[i] * x + f[i] * z) + (i === 1 ? s * y : 0))) as V3;
    const aim = [c[0], c[1] + s * aimUp, c[2]].map(round);
    const d = Math.hypot(pos[0] - aim[0], pos[1] - aim[1], pos[2] - aim[2]);
    return {
      label,
      params: {
        posX: pos[0], posY: pos[1], posZ: pos[2], aimX: aim[0], aimY: aim[1], aimZ: aim[2],
        // a lamp twice as far needs four times as much
        brightness: round(Math.min(50, power * d * d)),
        reach: round(Math.min(100, Math.max(8, d * 4))),
        ...more,
      },
    };
  };
  return [
    lamp(THREE_POINT[0], [-1.6, 1.1, -1.8], 0.75, 0, { kind: 'area', color: [1, 0.86, 0.68, 1], width: round(s * 1.2), height: round(s * 0.9) }),
    lamp(THREE_POINT[1], [2, 0.4, -1.6], 0.13, 0, { kind: 'point', color: [0.62, 0.74, 1, 1], size: round(Math.min(2, s * 0.3)), shadows: false }),
    lamp(THREE_POINT[2], shallow ? [1.4, 1.3, 0.5] : [1.6, 1.3, 1.2], 2.6, 0.3, { kind: 'spot', color: [0.85, 0.92, 1, 1], cone: 55, coneSoftness: 0.5, size: round(Math.min(2, s * 0.08)) }),
  ];
}

/** The lamp of "Relight this" as it was added: nothing about it changed, no name given. */
const untouched = (n: NodeInstance): boolean =>
  !n.label && Object.entries(VIDEO_LAMP).every(([k, v]) => JSON.stringify(n.params[k]) === JSON.stringify(v));

/**
 * Key, Fill and Rim light around the subject, wired into a 3D Scene or a Relight. On a 3D Scene the sun goes off and the ambient light
 * down, so the three are what is seen. The untouched lamp of "Relight this" becomes the Key light instead of adding a fourth. Lamps of
 * these names already feeding the host are kept: a second press adds nothing.
 */
export function threePointLight(g: GraphDoc, registry: Registry, hostId: string, stage: Stage = RELIGHT_STAGE): { graph: GraphDoc; keyId: string; created: boolean } {
  const host = g.nodes.find((n) => n.id === hostId);
  const port = lampPort(host);
  if (!host || !port) throw new Error('Select a 3D Scene, a Relight or a Depth Smoke for a three-point light.');
  const feeding = g.edges.filter((e) => e.to.node === hostId && e.to.port === port).map((e) => g.nodes.find((n) => n.id === e.from.node)).filter((n): n is NodeInstance => n?.type === 'light-3d');
  const lamps = threePointLamps(stage, port === 'lights');
  const have = lamps.map((l) => feeding.find((n) => n.label === l.label));
  if (have.every(Boolean)) return { graph: g, keyId: have[0]!.id, created: false };
  let next = g;
  let keyId = have[0]?.id ?? '';
  let reuse = feeding.find(untouched);
  lamps.forEach((l, i) => {
    if (have[i]) return;
    let id: string;
    if (i === 0 && reuse) {
      id = reuse.id;
      for (const [k, v] of Object.entries(l.params)) next = setParam(next, id, k, v);
      reuse = undefined;
    } else {
      const added = addLight(next, registry, hostId, l.params);
      next = added.graph;
      id = added.lightId;
    }
    next = { ...next, nodes: next.nodes.map((n) => (n.id === id ? { ...n, label: l.label } : n)) };
    if (i === 0) keyId = id;
  });
  if (port === 'models') {
    for (const [k, v] of [['sun', 0], ['ambient', 0.1]] as const) {
      if (!next.edges.some((e) => e.to.node === hostId && e.to.port === k)) next = setParam(next, hostId, k, v);
    }
  }
  return { graph: next, keyId, created: true };
}

/* -------------------------------- Light with lamps ------------------------------------- */

/** Offered on a node that can be put in a 3D Scene and is not in one yet. */
export const inNoScene = (g: GraphDoc, id: string): boolean => !sceneOf(g, id);

/** Put a model in a 3D Scene and give the scene one Light. */
export function lightWithLamps(g: GraphDoc, registry: Registry, id: string): { graph: GraphDoc; sceneId: string; lightId: string } {
  const put = putInScene(g, registry, id);
  const lit = addLight(put.graph, registry, put.sceneId);
  return { graph: lit.graph, sceneId: put.sceneId, lightId: lit.lightId };
}
