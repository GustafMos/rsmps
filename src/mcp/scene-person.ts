/**
 * make_scene's `person`: a low-poly body of parts on a 3D Character, an Action Sequence that says what it does, and a Follow Path that
 * takes it where it goes (over land: the path's points are set on the ground). The same maths is run here on the CPU for sizes and framing.
 */
import { parseActions, sequencePose, type SequenceSettings } from '../engine/lib/action-sequence';
import { CLIP_LIST, loadClip, type AnimClip } from '../engine/lib/anim-library';
import { dressBody, figurePlace } from '../engine/lib/body-parts';
import { mannequin } from '../engine/lib/character-mannequin';
import { retarget } from '../engine/lib/character-retarget';
import { newPose, worldMatrices } from '../engine/lib/character-skin';
import { modelPlacement } from '../engine/lib/model-render';
import { pathPointAt } from '../engine/lib/path';
import { pointsPath } from '../engine/lib/path-shapes';
import { ridePoseAt, type RideParams } from '../engine/lib/ride';
import type { ModelPart, MotionValue, Vec3 } from '../engine/types';
import { addNode, buildLevel, clockAt, groupMoved, IDENTITY, pathText, r4, rideNodeParams, rideParams, type Build, type Built, type Ride } from './scene-build';
import { actionText, UNITS, type PartDef, type PersonDef, type V3 } from './scene-request';

/** The figure the parts are modeled on. */
const FIGURE = 1.75;
const COLOURS = { coat: '#3d4a3a', trousers: '#33302e', boots: '#1c1712', skin: '#b98a6c', hair: '#2a1c14' };
/** Moves during which the person is going somewhere. */
const GOING = ['walk', 'walk-formal', 'run', 'sprint', 'crouch-walk'];

/** A boxy low-poly body of about twenty parts (under 400 triangles), on the 1.75 m figure with its arms hanging. */
export function readyBody(clothes: PersonDef['clothes'] = {}): Record<string, PartDef> {
  const c = { ...COLOURS, ...clothes };
  const part = (color: string, recipe: string): PartDef => ({ recipe, look: { base: 'matte', color }, shading: 'flat', edges: false });
  const out: Record<string, PartDef> = {
    hips: part(c.trousers, 'box 0.26 0.17 0.19 | at 0 0.95 0'),
    spine: part(c.coat, 'box 0.28 0.19 0.19 | at 0 1.1 0'),
    chest: part(c.coat, 'box 0.33 0.29 0.21 | taper 1.08 | at 0 1.31 0'),
    neck: part(c.skin, 'box 0.08 0.11 0.08 | at 0 1.49 0'),
    head: part(c.skin, 'box 0.17 0.2 0.18 | at 0 1.63 0 | add (box 0.03 0.045 0.03 | at 0 1.615 0.1)'),
    'hair@head': part(c.hair, 'box 0.19 0.07 0.2 | at 0 1.745 -0.005 | add (box 0.19 0.15 0.05 | at 0 1.66 -0.09)'),
  };
  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    out[`upperArm${side}`] = part(c.coat, `box 0.1 0.31 0.11 | at ${0.2 * s} 1.26 0`);
    out[`lowerArm${side}`] = part(c.coat, `box 0.085 0.27 0.095 | at ${0.195 * s} 0.985 0`);
    out[`hand${side}`] = part(c.skin, `box 0.055 0.11 0.08 | at ${0.19 * s} 0.8 0.005`);
    out[`upperLeg${side}`] = part(c.trousers, `box 0.14 0.44 0.15 | at ${0.085 * s} 0.71 0`);
    out[`lowerLeg${side}`] = part(c.trousers, `box 0.11 0.43 0.11 | at ${0.085 * s} 0.3 0`);
    out[`foot${side}`] = part(c.boots, `box 0.12 0.09 0.26 | at ${0.085 * s} 0.05 0.055 | add (box 0.125 0.12 0.13 | at ${0.085 * s} 0.13 0)`);
  }
  if (clothes.scarf) out['scarf@chest'] = part(clothes.scarf, 'box 0.19 0.08 0.19 | at 0 1.47 0 | add (box 0.08 0.24 0.03 | at 0.06 1.33 0.115)');
  if (clothes.hat) out['hat@head'] = part(clothes.hat, 'box 0.21 0.1 0.22 | at 0 1.775 0 | add (box 0.29 0.02 0.3 | at 0 1.73 0)');
  return out;
}

/** The height of the ground under (x, z): the highest triangle of the parts there, or null off them. */
export function groundOf(parts: readonly ModelPart[]): (x: number, z: number) => number | null {
  const tris: number[][] = [];
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const q of parts) {
    const { positions: p, indices } = q.mesh;
    const m = q.matrix;
    const at = (i: number) => [0, 1, 2].map((r) => m[r] * p[i * 3] + m[4 + r] * p[i * 3 + 1] + m[8 + r] * p[i * 3 + 2] + m[12 + r]);
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const t = [...at(indices[i]), ...at(indices[i + 1]), ...at(indices[i + 2])];
      tris.push(t);
      lo = [Math.min(lo[0], t[0], t[3], t[6]), Math.min(lo[1], t[2], t[5], t[8])];
      hi = [Math.max(hi[0], t[0], t[3], t[6]), Math.max(hi[1], t[2], t[5], t[8])];
    }
  }
  const N = 96;
  const cell = [(hi[0] - lo[0]) / N || 1, (hi[1] - lo[1]) / N || 1];
  const clampCell = (v: number) => Math.min(N - 1, Math.max(0, Math.floor(v)));
  const bins = new Map<number, number[][]>();
  for (const t of tris) {
    const xs = [t[0], t[3], t[6]], zs = [t[2], t[5], t[8]];
    for (let i = clampCell((Math.min(...xs) - lo[0]) / cell[0]); i <= clampCell((Math.max(...xs) - lo[0]) / cell[0]); i++)
      for (let j = clampCell((Math.min(...zs) - lo[1]) / cell[1]); j <= clampCell((Math.max(...zs) - lo[1]) / cell[1]); j++) {
        const k = i * N + j;
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k)!.push(t);
      }
  }
  return (x, z) => {
    let best: number | null = null;
    for (const t of bins.get(clampCell((x - lo[0]) / cell[0]) * N + clampCell((z - lo[1]) / cell[1])) ?? []) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = t;
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = u * ay + v * by + (1 - u - v) * cy;
      if (best === null || y > best) best = y;
    }
    return best;
  };
}

/** The first time the person is done going: the first move after a going one that is not one. 0 = never. */
export function stopsAt(actions: SequenceSettings['actions']): { from: number; to: number } | null {
  const first = actions.findIndex((a) => GOING.includes(a.move));
  if (first < 0) return null;
  const after = actions.slice(first).find((a) => !GOING.includes(a.move));
  return { from: actions[first].at, to: after?.at ?? 0 };
}

export async function personPart(b: Build, name: string, def: PartDef, at: string, surface: Built | null): Promise<Built | null> {
  const d = def.person!;
  const unit = UNITS[b.input.unit ?? 'm'];
  const heightM = (d.height ?? FIGURE * unit) / unit;
  const k = heightM / FIGURE;
  const seconds = b.input.seconds ?? 4;
  const actions = parseActions(actionText(d.actions), CLIP_LIST.map((c) => c.id).concat('idle'));
  if (typeof actions === 'string') {
    b.errors.push(`${at}.person.actions: ${actions}`);
    return null;
  }

  // the body
  const defs = { ...(d.parts && !d.clothes ? {} : readyBody(d.clothes)), ...(d.parts ?? {}) };
  const kids = await buildLevel(b, defs, `${at}.person.parts`, k * unit);
  if (!kids.length) return null;
  const partsGroup = addNode(b, `${name}_parts`, 'group-3d');
  const bodyParts: ModelPart[] = [];
  for (const kid of kids) {
    const bone = kid.name;
    for (const id of modelersIn(b, kid.out)) {
      const node = b.nodes.find((n) => n.id === id)!;
      node.params = { ...node.params, partName: bone };
      b.keep.add(id);
    }
    bodyParts.push(...kid.parts.map((q) => ({ ...q, name: bone })));
    b.wires.push(`${kid.out}.model -> ${partsGroup.id}.models`);
  }

  // where it goes, in the caller's unit
  const ground = surface ? groundOf(surface.parts) : null;
  let offGround = false;
  const heightAt = (x: number, z: number, fallback: number): number => {
    const y = ground?.(x, z) ?? null;
    if (ground && y === null) offGround = true;
    return y ?? fallback;
  };
  if (surface?.estimated) b.warnings.push(`${at}.on: the ground was not measured here (no graphics), so the feet may not follow it`);
  const going = stopsAt(actions);
  let ride: Ride | null = null;
  const [ax, ay, az] = (def.at ?? [0, 0, 0]) as V3;
  let spot: V3 = [ax, surface ? heightAt(ax, az, ay) + ay : ay, az];
  const turn = typeof def.turn === 'number' ? def.turn : (def.turn?.[1] ?? 0);
  // which way it faces at the end, for the slope it lies on: at rest it faces the camera (-z)
  let ahead: [number, number] = [-Math.sin((turn * Math.PI) / 180), -Math.cos((turn * Math.PI) / 180)];
  if (def.path) {
    const given = def.path.points.map((p) => (p.length === 2 ? [p[0], 0, p[1]] : p) as Vec3);
    let points = given;
    if (surface) {
      const flat = pointsPath(given.map(([x, , z]) => [x, 0, z] as Vec3), false, def.path.smooth ?? 1);
      const n = Math.min(160, Math.max(8, Math.ceil(flat.length / (0.3 * unit))));
      points = Array.from({ length: n + 1 }, (_, i) => {
        const [x, , z] = pathPointAt(flat, i / n);
        return [r4(x), r4(heightAt(x, z, 0)), r4(z)] as Vec3;
      });
    }
    const span = going ? (going.to > 0 ? going.to : seconds) - going.from : seconds;
    const params: RideParams = {
      ...rideParams({ ...def.path, mode: def.path.mode ?? 'once' }, b.input.unit, seconds),
      wait: def.path.start ?? going?.from ?? 0,
      stopAt: def.path.end ?? (going && going.to > 0 ? going.to : 0),
      coast: r4(Math.min(0.35, 0.8 / Math.max(0.1, span))),
    };
    const value = pointsPath(points, false, surface ? 1 : (def.path.smooth ?? 1));
    const smooth = surface ? 1 : (def.path.smooth ?? 1);
    const pathNode = addNode(b, `${name}_path`, 'path-3d', { shape: 'points', points: pathText(points.map((p) => p.map((v) => r4(v / unit)))), smooth });
    const follow = addNode(b, `${name}_ride`, 'follow-path', rideNodeParams(params));
    b.wires.push(`${pathNode.id}.path -> ${follow.id}.path`);
    ride = { id: follow.id, pathId: pathNode.id, path: { ...def.path, points: points.map((p) => [...p]), smooth }, value, params, seconds, frame: [...IDENTITY] };
    b.rides.set(name, ride);
    const end = points[points.length - 1], before = points[points.length - 2];
    const len = Math.hypot(end[0] - before[0], end[2] - before[2]) || 1;
    ahead = [(end[0] - before[0]) / len, (end[2] - before[2]) / len];
    spot = [end[0], end[1], end[2]];
  }
  if (offGround) b.warnings.push(`${at}: part of the way is off "${def.on}", so the person stands at height 0 there`);

  // the slope where it ends up lying
  let slopeForward = 0, slopeSide = 0;
  if (ground) {
    const r = 0.5 * unit;
    const h = (dx: number, dz: number) => ground(spot[0] + dx * r, spot[2] + dz * r) ?? spot[1];
    const [fx, fz] = ahead;
    const [lx, lz] = [fz, -fx]; // to the person's left
    const deg = (rise: number) => Math.round((Math.atan(rise / (2 * r)) * 180) / Math.PI);
    slopeForward = Math.max(-35, Math.min(35, deg(h(fx, fz) - h(-fx, -fz))));
    slopeSide = Math.max(-35, Math.min(35, deg(h(lx, lz) - h(-lx, -lz))));
  }

  const settings: SequenceSettings = { actions, hurt: d.hurt ?? 0, hand: d.hand ?? 'none', handSide: d.handSide ?? 'right', height: r4(heightM), seed: d.seed ?? 1, slopeForward, slopeSide };
  const bounds = mannequin().model.bounds;
  const radius = 0.5 * Math.hypot(...[0, 1, 2].map((i) => bounds.max[i] - bounds.min[i]));
  const figure = { objectScale: r4((k * radius) / 0.95), posX: 0, posY: ride ? 0 : r4(k * ((bounds.min[1] + bounds.max[1]) / 2 - bounds.min[1])), posZ: 0, rotY: ride ? 0 : turn + 180, mirror: true, ahead: true };
  const acting = addNode(b, `${name}_acting`, 'action-sequence', { ...settings, actions: actionText(d.actions) });
  const body = addNode(b, `${name}_body`, 'character-3d', { objectScale: figure.objectScale, ...(ride ? {} : { posY: figure.posY, rotY: figure.rotY }) });
  b.wires.push(`${acting.id}.body -> ${body.id}.pose`, `${partsGroup.id}.model -> ${body.id}.parts`);
  if (ride) b.wires.push(`${ride.id}.motion -> ${acting.id}.motion`, `${ride.id}.motion -> ${body.id}.motion`);
  let out = body.id;

  // lamps that are part of the person ride its chest; "at" is from there
  const lamps = Object.entries(b.lights).filter(([, l]) => l.in === name);
  if (lamps.length) {
    body.params = { ...body.params, bone: 'chest' };
    const all = addNode(b, `${name}_lit`, 'group-3d');
    b.wires.push(`${out}.model -> ${all.id}.models`);
    for (const [lamp] of lamps) {
      const node = addNode(b, lamp, 'light-3d');
      const own = addNode(b, `${lamp}_unit`, 'group-3d');
      const rides = addNode(b, `${lamp}_on`, 'group-3d', unit === 1 ? {} : { objectScale: r4(1 / unit) });
      b.wires.push(`${node.id}.model -> ${own.id}.models`, `${own.id}.model -> ${rides.id}.models`);
      const moved = addNode(b, `${lamp}_moved`, 'group-3d');
      b.wires.push(`${rides.id}.model -> ${moved.id}.models`, `${body.id}.bone -> ${moved.id}.motion`, `${moved.id}.model -> ${all.id}.models`);
      b.lamps.push({ name: lamp, size: 1, group: own, node });
    }
    out = all.id;
  }

  // into the caller's unit (and, standing still, to its place)
  const move = ride ? null : spot;
  if (unit !== 1 || move?.some((v) => v)) {
    const g = addNode(b, `${name}_place`, 'group-3d', { ...(unit !== 1 ? { objectScale: r4(unit) } : {}), ...(move ? { moveX: r4(move[0]), moveY: r4(move[1]), moveZ: r4(move[2]) } : {}) });
    b.wires.push(`${out}.model -> ${g.id}.models`);
    out = g.id;
  }

  // the same on the CPU, at moments of the clip
  const clips = new Map<string, AnimClip>();
  await Promise.all([...new Set(['walk', ...actions.map((a) => a.move).filter((m) => m !== 'idle')])].map(async (m) => clips.set(m, await loadClip(m))));
  const metres = ride ? pointsPath((ride.path.points as Vec3[]).map((p) => p.map((v) => v / unit) as Vec3), false, ride.path.smooth ?? 1) : null;
  const atPhase = (phase: number): ModelPart[] => {
    const time = clockAt(Math.min(0.9999, phase), seconds);
    let motion: MotionValue | null = null;
    let dist: number | null = null;
    if (ride && metres) {
      const pose = ridePoseAt(metres, ride.params, time);
      motion = { kind: 'motion', pos: pose.pos, rot: pose.rot };
      dist = pose.travel * metres.length;
    }
    const person = sequencePose(settings, clips, time.seconds, { distance: dist });
    const m = mannequin();
    const pose = newPose(m.model.rig!, m.model.morph);
    retarget(m.model.rig!, m.map, person, { mirror: true }, pose);
    const world = new Float32Array(m.model.rig!.nodes.length * 16);
    worldMatrices(m.model.rig!, pose, world);
    const place = figurePlace(bounds, figure, motion, person);
    const matrix = modelPlacement(bounds, { autoFit: true, posX: place.x, posY: place.y, posZ: place.z, objectScale: place.scale, rotX: 0, rotY: place.turn, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0 }, { phase: 0 }).modelM;
    const dressed = dressBody(bodyParts, world, matrix);
    for (const lost of dressed.lost) if (!b.warnings.some((w) => w.includes(`"${lost}"`))) b.warnings.push(`${at}.person.parts: "${lost}" names no bone, so it rides the chest (name it "${lost}@head" or so)`);
    return groupMoved(dressed.parts, { objectScale: unit, ...(move ? { moveX: move[0], moveY: move[1], moveZ: move[2] } : {}) });
  };
  const stop = going && going.to > 0 ? going.to / seconds : 0.5;
  const parts = atPhase(0);
  const sweep = [0.25, stop, 0.75, 0.97].flatMap((p) => atPhase(Math.min(0.99, p))).concat(parts);
  const built: Built = { name, out, parts, sweep, asked: 1, placed: 1, hidden: def.hide === true, floats: false, estimated: false, shore: null, raised: 0, on: def.on, matrix: [...IDENTITY], centre: centreOfParts(parts) };
  b.outs.set(out, { name, turns: false });
  return built;
}

const centreOfParts = (parts: readonly ModelPart[]): V3 => {
  const sum = [0, 0, 0];
  for (const q of parts) for (let r = 0; r < 3; r++) sum[r] += q.matrix[r] * ((q.mesh.bounds.min[0] + q.mesh.bounds.max[0]) / 2) + q.matrix[4 + r] * ((q.mesh.bounds.min[1] + q.mesh.bounds.max[1]) / 2) + q.matrix[8 + r] * ((q.mesh.bounds.min[2] + q.mesh.bounds.max[2]) / 2) + q.matrix[12 + r];
  return sum.map((v) => v / Math.max(1, parts.length)) as V3;
};

/** The 3D Modelers whose shapes reach a node's 3D Model output. */
function modelersIn(b: Build, out: string): string[] {
  if (b.nodes.find((n) => n.id === out)?.type === 'modeler-3d') return [out];
  return b.wires.flatMap((w) => {
    const [from, to] = w.split('->').map((s) => s.trim().split('.'));
    return to[0] === out && (to[1] === 'model' || to[1] === 'models') ? modelersIn(b, from[0]) : [];
  });
}
