import { defineNode } from '../../define';
import type { Region } from '../../types';
import { validRegions } from '../../lib/track-core';
import { MAX_REGIONS, REGION_WGSL, regionTable } from '../../lib/track-gpu';

const EFFECTS = [
  { value: 'eyes', label: 'Big eyes' },
  { value: 'mouth', label: 'Big mouth' },
  { value: 'tiny', label: 'Tiny face' },
  { value: 'head', label: 'Big head' },
  { value: 'stretch', label: 'Stretch' },
  { value: 'squish', label: 'Squish' },
  { value: 'swirl', label: 'Swirl' },
] as const;
type Effect = (typeof EFFECTS)[number]['value'];
const EFFECT_ID: Record<Effect, number> = { eyes: 0, mouth: 1, tiny: 2, head: 3, stretch: 4, squish: 5, swirl: 6 };
const EFFECT_HINTS: Record<Effect, string> = {
  eyes: 'Blows up each eye, like a cartoon.',
  mouth: 'Blows up the mouth.',
  tiny: 'Pinches the whole face toward its middle, so it looks tiny and far away.',
  head: 'Swells the whole face like a balloon.',
  stretch: 'Makes the face taller and longer.',
  squish: 'Makes the face wider and shorter.',
  swirl: 'Twists the face around the nose.',
};

type P = [number, number];

/** The five landmarks of a region: its own when it has them, otherwise guessed from its box. */
export function facePoints(r: Region): [P, P, P, P, P] {
  if (r.points && r.points.length >= 5) return r.points.slice(0, 5) as [P, P, P, P, P];
  const [x0, y0, x1, y1] = r.box;
  const w = x1 - x0;
  const h = y1 - y0;
  const at = (fx: number, fy: number): P => [x0 + w * fx, y0 + h * fy];
  return [at(0.3, 0.38), at(0.7, 0.38), at(0.5, 0.55), at(0.35, 0.75), at(0.65, 0.75)];
}

export function faceWarpSummary(p: Record<string, unknown>, wired?: ReadonlySet<string>): string {
  if (wired && !wired.has('image')) return 'Needs a picture: wire one into Picture';
  if (wired && !wired.has('regions')) return 'Wire faces from Detect Faces';
  const name = EFFECTS.find((e) => e.value === p.effect)?.label ?? 'Big eyes';
  return `${name} on every face found`;
}

const WGSL = /* wgsl */ `
${REGION_WGSL}
// Smooth bump: 1 at the middle, 0 at the edge (no seam).
fn bump(t: f32) -> f32 { let a = clamp(1.0 - t * t, 0.0, 1.0); return a * sqrt(a); }
// Pull the picture out from c (kind 0, grows what is there) or push it in (negative k, shrinks it).
fn bulge(q: vec2f, c: vec2f, r: f32, k: f32) -> vec2f {
  let d = q - c;
  let t = length(d) / max(r, 1.0);
  if (t >= 1.0) { return q; }
  return c + d * (1.0 - k * bump(t));
}
fn warpFace(q0: vec2f, i: i32) -> vec2f {
  let b = regBox(i) * vec4f(u.size, u.size);
  let e0 = regExtra(i, 0);
  let e1 = regExtra(i, 1);
  let e2 = regExtra(i, 2);
  let eyeL = e0.xy * u.size;
  let eyeR = e0.zw * u.size;
  let mL = e1.zw * u.size;
  let mR = e2.xy * u.size;
  let ctr = (b.xy + b.zw) * 0.5;
  let fs = max(max(b.z - b.x, b.w - b.y), 4.0);
  let eyeD = max(distance(eyeL, eyeR), fs * 0.2);
  let s = u.strength;
  let rs = u.radius;
  var q = q0;
  if (u.effect == 0) {
    q = bulge(q, eyeL, eyeD * 0.6 * rs, s * 0.85);
    q = bulge(q, eyeR, eyeD * 0.6 * rs, s * 0.85);
  } else if (u.effect == 1) {
    let m = (mL + mR) * 0.5;
    q = bulge(q, m, max(distance(mL, mR) * 1.2, eyeD * 0.5) * rs, s * 1.0);
  } else if (u.effect == 2) {
    q = bulge(q, ctr, fs * 0.85 * rs, -s * 1.1);
  } else if (u.effect == 3) {
    q = bulge(q, ctr, fs * 0.85 * rs, s * 0.85);
  } else if (u.effect == 4 || u.effect == 5) {
    let d = q - ctr;
    let t = length(d / vec2f(fs * 0.7 * rs)) ;
    let w = bump(t) * s;
    if (u.effect == 4) { q = vec2f(ctr.x + d.x * (1.0 + 0.35 * w), ctr.y + d.y / (1.0 + 0.9 * w)); }
    else { q = vec2f(ctr.x + d.x / (1.0 + 0.7 * w), ctr.y + d.y * (1.0 + 0.5 * w)); }
  } else {
    let nose = e1.xy * u.size;
    let r = fs * 0.85 * rs;
    let d = q - nose;
    let t = length(d) / max(r, 1.0);
    if (t < 1.0) {
      let a = s * 1.9 * bump(t);
      let cs = cos(a);
      let sn = sin(a);
      q = nose + vec2f(d.x * cs - d.y * sn, d.x * sn + d.y * cs);
    }
  }
  return q;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var q = px;
  let n = i32(u.n);
  for (var i = 0; i < n; i++) { q = warpFace(q, i); }
  return textureSampleLevel(src, smp, q / u.size, 0.0);
}`;

export default defineNode({
  id: 'face-warp',
  title: 'Face Warp',
  category: 'track',
  description:
    'Funny face filters: blow up the eyes or mouth, shrink or swell the whole face, stretch, squish or swirl it. It warps every face that Detect Faces found, and leaves the rest of the picture alone.',
  keywords: ['face', 'warp', 'distort', 'big eyes', 'filter', 'tiktok', 'funny', 'bulge', 'pinch', 'swirl', 'stretch', 'squish', 'big head'],
  guide: {
    does: 'Makes funny face distortions, like the big-eyes and swirl filters in selfie apps, on every face found in the picture.',
    steps: [
      'Wire your picture into Picture.',
      'Add Detect Faces, wire the same picture into it, then wire its Faces into Faces.',
      'Pick an Effect. Turn Strength up for more, and Size to cover more of the face.',
    ],
    needs: [
      { input: 'image', hint: 'The picture with faces in it.' },
      { input: 'regions', hint: 'Where the faces are: they come from Detect Faces.' },
    ],
    seeAlso: ['detect-faces', 'region-stamp', 'region-fx'],
  },
  inputs: {
    image: { type: 'image', required: true, label: 'Picture' },
    regions: { type: 'regions', required: true, label: 'Faces', hint: 'Wire Faces from Detect Faces.' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    effect: { type: 'enum', default: 'eyes', options: EFFECTS, optionHints: EFFECT_HINTS, label: 'Effect' },
    strength: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Strength', hint: 'How much the face is changed. 0 changes nothing.' },
    radius: { type: 'number', default: 1, min: 0.3, max: 3, step: 0.01, label: 'Size', hint: 'How much of the face is affected. Bigger reaches further around it.' },
  },
  summary: (p, wired) => faceWarpSummary(p as Record<string, unknown>, wired),
  maskable: true,
  render(ctx) {
    const p = ctx.params;
    const faces = validRegions(ctx.in.regions.items).slice(0, MAX_REGIONS);
    const pts = faces.map(facePoints);
    const regs = regionTable(ctx.gpu, faces.map((f) => f.box), [
      pts.map((q) => [q[0][0], q[0][1], q[1][0], q[1][1]]),
      pts.map((q) => [q[2][0], q[2][1], q[3][0], q[3][1]]),
      pts.map((q) => [q[4][0], q[4][1], 0, 0]),
    ]);
    const image = ctx.gpu.pass({
      label: 'face-warp',
      size: ctx.in.image,
      textures: { src: ctx.in.image, regs },
      uniforms: { n: faces.length, effect: EFFECT_ID[p.effect as Effect] ?? 0, strength: p.strength, radius: p.radius },
      wgsl: WGSL,
    });
    return { image };
  },
});
