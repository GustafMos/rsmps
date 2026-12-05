/**
 * Converts the Quaternius "Universal Animation Library" (Standard, CC0) into the compact body-point library the app plays.
 * See scripts/animations/README.md. Run:  npx tsx scripts/animations/convert.ts <path to AnimationLibrary_Godot_Standard.glb>
 *
 * Every clip (except A_TPose) is sampled at 30 fps; each frame's bone positions become the 33 BlazePose points in the character's own
 * frame (it faces +z, its left is +x), centred between the hips (so root motion, including the `_RM` clips', is gone), then written in
 * the stored convention anim-library.ts documents (toStored). The height of the hips above their rest height goes with every frame.
 *
 * Output: public/animations/quaternius-ual.bin  Int16 little endian, millimetres, 100 values per frame (33 points x xyz, then the hips lift)
 *         public/animations/quaternius-ual.json the index (see anim-library.ts, loadExternalClip)
 */
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseModelBytes } from '../../src/engine/lib/gen-model-load';
import { newPose, sampleClip, worldMatrices } from '../../src/engine/lib/character-skin';
import { CLIP_SOURCES, FRAME_VALUES, DATA_UNIT_PER_METRE, toStored } from '../../src/engine/lib/anim-library';

type V3 = [number, number, number];
const FPS = 30;
const input = process.argv[2];
if (!input) {
  console.error('Usage: npx tsx scripts/animations/convert.ts <AnimationLibrary_Godot_Standard.glb>');
  process.exit(1);
}
const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '../../public/animations');

const bytes = readFileSync(input);
const model = parseModelBytes(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
const rig = model.rig!;
const clips = model.clips!;
const node = (name: string): number => {
  const i = rig.nodes.findIndex((n) => n.name === name);
  if (i < 0) throw new Error(`The file has no bone called ${name}.`);
  return i;
};

const pose = newPose(rig);
const world = new Float32Array(rig.nodes.length * 16);
const restWorld = new Float32Array(rig.nodes.length * 16);
worldMatrices(rig, pose, restWorld);

const headAt = (m: Float32Array, n: number): V3 => [m[n * 16 + 12], m[n * 16 + 13], m[n * 16 + 14]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const lerp = (a: V3, b: V3, t: number): V3 => add(a, mul(sub(b, a), t));
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** How far the head has turned since the rest pose: R(t) * R(rest)^-1 applied to an offset (both rotations are plain turns). */
function headTurn(n: number, v: V3): V3 {
  const a = n * 16;
  const rest = (c: number, r: number) => restWorld[a + c * 4 + r];
  const now = (c: number, r: number) => world[a + c * 4 + r];
  // unscaled columns; x = R(rest)^T * v, then R(t) * x
  const col = (m: (c: number, r: number) => number, c: number): V3 => unit([m(c, 0), m(c, 1), m(c, 2)]);
  const rc: V3[] = [col(rest, 0), col(rest, 1), col(rest, 2)];
  const nc: V3[] = [col(now, 0), col(now, 1), col(now, 2)];
  const local: V3 = [0, 1, 2].map((c) => rc[c][0] * v[0] + rc[c][1] * v[1] + rc[c][2] * v[2]) as V3;
  return [0, 1, 2].map((r) => nc[0][r] * local[0] + nc[1][r] * local[1] + nc[2][r] * local[2]) as V3;
}

const B = (name: string) => node(`DEF-${name}`);
const side = (s: 'L' | 'R') => ({
  upperArm: B(`upper_arm.${s}`),
  forearm: B(`forearm.${s}`),
  hand: B(`hand.${s}`),
  pinky: B(`f_pinky.02.${s}`),
  index: B(`f_index.02.${s}`),
  thumb: B(`thumb.02.${s}`),
  thigh: B(`thigh.${s}`),
  shin: B(`shin.${s}`),
  foot: B(`foot.${s}`),
  toe: B(`toe.${s}`),
});
const S = { L: side('L'), R: side('R') };
const HEAD = B('head');

// face points relative to the head bone's head (metres, character frame; the mannequin's proportions in anim-library.ts)
const FACE: Record<number, V3> = {
  0: [0, 0.16, 0.095],
  1: [0.03, 0.185, 0.08], 2: [0.035, 0.185, 0.085], 3: [0.04, 0.185, 0.08],
  4: [-0.03, 0.185, 0.08], 5: [-0.035, 0.185, 0.085], 6: [-0.04, 0.185, 0.08],
  7: [0.09, 0.18, -0.01], 8: [-0.09, 0.18, -0.01],
  9: [0.025, 0.125, 0.08], 10: [-0.025, 0.125, 0.08],
};

/** The 33 points (character frame, world position) of the pose in `world`. */
function points(): V3[] {
  const P: V3[] = Array.from({ length: 33 }, () => [0, 0, 0] as V3);
  const at = (n: number) => headAt(world, n);
  const headPos = at(HEAD);
  for (const [i, off] of Object.entries(FACE)) P[Number(i)] = add(headPos, headTurn(HEAD, off));
  for (const [key, s, sh, el, wr, pk, ix, th, hp, kn, an, he, fi] of [
    ['L', S.L, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31],
    ['R', S.R, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32],
  ] as const) {
    void key;
    P[sh] = at(s.upperArm);
    P[el] = at(s.forearm);
    P[wr] = at(s.hand);
    P[pk] = at(s.pinky);
    P[ix] = at(s.index);
    P[th] = at(s.thumb);
    P[hp] = at(s.thigh);
    P[kn] = at(s.shin);
    P[an] = at(s.foot);
    // foot: the toe bone's head is the ball of the foot; the tip is a little further along the foot, the heel behind the ankle
    const foot = at(s.foot), toe = at(s.toe);
    const along = unit(sub(toe, foot));
    P[fi] = add(toe, mul(along, 0.08));
    P[he] = add(sub(foot, mul(along, 0.04)), [0, -0.07, 0]);
  }
  return P;
}

const hipCentreY = (P: V3[]): number => (P[23][1] + P[24][1]) / 2;
worldMatrices(rig, pose, world);
world.set(restWorld);
const restHipsY = hipCentreY(points());

const index: { id: string; name: string; group: string; loop: boolean; fps: number; frames: number; offset: number }[] = [];
const chunks: Int16Array[] = [];
let offset = 0;

const q = (v: number): number => Math.max(-32767, Math.min(32767, Math.round(v * DATA_UNIT_PER_METRE)));

for (const def of CLIP_SOURCES) {
  if (!def.source) continue; // made in anim-library.ts, not in the file
  const clip = clips.find((c) => c.name === def.source);
  if (!clip) throw new Error(`The file has no animation called ${def.source}.`);
  const frames = Math.max(2, Math.round(clip.duration * FPS)) + (def.loop ? 0 : 1);
  const data = new Int16Array(frames * FRAME_VALUES);
  for (let f = 0; f < frames; f++) {
    resetPoseTo(pose);
    sampleClip(clip, Math.min(f / FPS, clip.duration), false, pose);
    worldMatrices(rig, pose, world);
    const P = points();
    const cx = (P[23][0] + P[24][0]) / 2, cz = (P[23][2] + P[24][2]) / 2, cy = hipCentreY(P);
    const centred = P.map((p) => [p[0] - cx, p[1] - cy, p[2] - cz] as V3);
    const stored = toStored(centred);
    for (let i = 0; i < 33; i++) for (let c = 0; c < 3; c++) data[f * FRAME_VALUES + i * 3 + c] = q(stored[i][c]);
    data[f * FRAME_VALUES + 99] = q(cy - restHipsY);
  }
  index.push({ id: def.id, name: def.name, group: def.group, loop: def.loop, fps: FPS, frames, offset });
  chunks.push(data);
  offset += data.length;
}

function resetPoseTo(p: ReturnType<typeof newPose>): void {
  rig.nodes.forEach((n, i) => {
    p.t.set(n.t, i * 3);
    p.r.set(n.r, i * 4);
    p.s.set(n.s, i * 3);
  });
}

const all = new Int16Array(offset);
let o = 0;
for (const c of chunks) {
  all.set(c, o);
  o += c.length;
}
mkdirSync(outDir, { recursive: true });
const binPath = resolve(outDir, 'quaternius-ual.bin');
const jsonPath = resolve(outDir, 'quaternius-ual.json');
writeFileSync(binPath, Buffer.from(all.buffer, all.byteOffset, all.byteLength));
writeFileSync(jsonPath, JSON.stringify({ version: 1, unit: 'mm', frameValues: FRAME_VALUES, clips: index }));
console.log(`${index.length} moves, ${index.reduce((s, c) => s + c.frames, 0)} frames`);
console.log(`${binPath}: ${statSync(binPath).size} bytes; ${jsonPath}: ${statSync(jsonPath).size} bytes`);
