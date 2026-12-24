/**
 * Rain seen through a wired camera. The simulation (sim.ts) is the same; only the drawing differs from the flat one.
 *
 * MAPPING: a place in the picture (u, v) with nearness z stands in the world (lib/gen-camera.ts: x right, y up, z into the screen) on the ray
 * from the own camera through that pixel, `relief` picture heights apart between the farthest and the nearest. So from the own camera every
 * point lands on its own pixel, whatever its depth, and nothing jumps when a drag starts.
 *
 * Turned away from the own camera, the depth map's soft edges are made hard first (SNAP below), or in-between depths hang in the air.
 *
 * DRAWING: (1) the picture as a relief, a grid pushed out by the depth map, one connected skin. Where the depth is cut (silhouette.ts) a cell is
 * drawn twice (near and far), each keeping its own side's pixels, so turning opens a gap instead of stretching the skin. Every grid point has
 * one near and one far depth (CORNERS below), the same for all cells sharing it, so there are no cracks; they come together as the cut fades,
 * so a cut can end inside a surface. It also writes how far each pixel's surface
 * is from the camera. Behind it, what the camera never saw (backdrop.ts): a second, coarse relief kept just behind the real one, reaching past the picture's frame into a soft blurred surround, with its own distances, so drops hide behind it too. (2) the drops, shaped as in the flat picture, their head and tail then carried into the world and hidden behind that surface.
 * A ring covers the same patch of the picture as in the flat draw, and each of its corners takes the depth of the surface's slope at the
 * landing point: from the own camera it looks the same, turned it lies on the relief.
 */
import type { NodeGpu, CameraValue, ImageValue } from '../../types';
import { cameraBasis, type V3 } from '../gen-camera';
import { cameraRays } from '../node-camera';
import { backdrop, backdropSize, BackdropMemory, type Backdrop } from './backdrop';
import { RELIGHT_CAMERA } from '../relight';
import { cleanedDepth, cleanSize, EdgeMemory, JUMP } from './silhouette';
import { DRAW_COMMON, DROP_SHAPE, RING_SHAPE, rainVertices, type RainLook, type RainRun } from './sim';

const DIST = -RELIGHT_CAMERA.position[2];
const TAN = Math.tan((RELIGHT_CAMERA.fov * Math.PI) / 360);
/** Height of the world the picture fills at nearness 0.5. */
export const RAIN_HEIGHT = 2 * DIST * TAN;
/** Cells of the relief on the long side. */
const GRID = 256;
/** A flat relief would leave nothing to hide behind: never flatter than this. */
const MIN_RELIEF = 0.02;
/** How far past the picture the backdrop reaches, on each side, as a share of the picture. */
const REACH = 0.4;
/** Cells of the backdrop on the long side, the reach included. */
const BACK_GRID = 170;
const NEAR = 0.02;
const FAR = 500;

/** The camera from which the relief is exactly the picture. */
export function ownRainCamera(width: number, height: number): CameraValue {
  const short = Math.min(width, height);
  return {
    kind: 'camera',
    projection: 'perspective',
    fov: (2 * Math.atan((TAN * short) / height) * 180) / Math.PI,
    orthoSize: (RAIN_HEIGHT * short) / height,
    position: [0, 0, -DIST],
    target: [0, 0, 0],
    roll: 0,
    shift: [0, 0],
  };
}

const WORLD = /* wgsl */ `
struct C {
  pos: vec3f, t: f32,
  right: vec3f, ortho: f32,
  up: vec3f, height: f32,
  fwd: vec3f, dist: f32,
  shift: vec2f, size: vec2f,
  relief: f32, grid: f32, cols: f32, rows: f32,
}
/** The world point of picture place q (0..1, y down) at nearness z; w = its distance from the own camera. */
fn world(q: vec2f, z: f32) -> vec4f {
  let d = max(c.dist + (0.5 - z) * c.relief * c.height, 0.05);
  let k = c.height * d / c.dist;
  return vec4f((q.x - 0.5) * (c.size.x / c.size.y) * k, (0.5 - q.y) * k, d - c.dist, d);
}
/** right, up, ahead of the camera. */
fn view(p: vec3f) -> vec3f { let r = p - c.pos; return vec3f(dot(r, c.right), dot(r, c.up), dot(r, c.fwd)); }
fn project(v: vec3f) -> vec4f {
  let w = select(v.z, 1.0, c.ortho > 0.5);
  let short = min(c.size.x, c.size.y);
  let xy = (v.xy / c.t + 2.0 * c.shift * w) * short / c.size;
  let depth = select(${FAR.toFixed(1)} * (v.z - ${NEAR}), (v.z - ${NEAR}), c.ortho > 0.5) / (${FAR.toFixed(1)} - ${NEAR});
  return vec4f(xy, depth, w);
}
`;

/** 0 at the own camera, 1 once it has gone about 7 degrees round. */
function turnedBy(camera: CameraValue): number {
  const [x, y, z] = cameraBasis(camera).position;
  const t = Math.min(1, Math.hypot(x, y, z + DIST) / DIST / 0.12);
  return t * t * (3 - 2 * t);
}

/**
 * One texel per grid point: r = the depth there, g = the near side's depth and b = the far side's, a = how strongly the depth is cut close by
 * (the depth texture's g; 0 everywhere when `cleaned` is 0, from the own camera). Without a cut g and b are the MEAN of the depths round the
 * point (this picture's noise, seen from the side, would make the wall's lines shimmer). A side's depth is the MEAN of
 * its own end of the range round the point: taken from single places, neighbouring points would differ by a little, and seen from the side each
 * difference is a spike on the outline.
 */
const CORNERS = (cols: number, rows: number) => /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let cells = vec2f(${cols}.0, ${rows}.0);
  let q = floor(uv * (cells + 1.0)) / cells;
  let z = textureSampleLevel(depthMap, smp, q, 0.0).r;
  var around: array<f32, 81>;
  var lo = z;
  var hi = z;
  var cut = 0.0;
  var sum = 0.0;
  for (var k = 0; k < 81; k++) {
    let v = textureSampleLevel(depthMap, smp, q + vec2f(f32(k % 9 - 4), f32(k / 9 - 4)) * 0.5 / cells, 0.0).rg;
    around[k] = v.r;
    lo = min(lo, v.r);
    hi = max(hi, v.r);
    cut = max(cut, v.g);
    sum += v.r;
  }
  cut *= smoothstep(${JUMP}, ${2 * JUMP}, hi - lo) * u.cleaned;
  let m = select(z, sum / 81.0, u.cleaned > 0.5);
  if (cut <= 0.0) { return vec4f(z, m, m, 0.0); }
  var near = vec2f(0.0);
  var far = vec2f(0.0);
  for (var k = 0; k < 81; k++) {
    let v = around[k];
    if (v >= hi - 0.03) { near += vec2f(v, 1.0); }
    if (v <= lo + 0.03) { far += vec2f(v, 1.0); }
  }
  return vec4f(z, mix(m, near.x / near.y, cut), mix(m, far.x / far.y, cut), cut);
}`;

const SURFACE = (hasPic: boolean) => /* wgsl */ `
${WORLD}
@group(0) @binding(0) var<uniform> c: C;
@group(0) @binding(1) var depthTex: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var corners: texture_2d<f32>;
${hasPic ? `@group(0) @binding(4) var pic: texture_2d<f32>;
@group(0) @binding(5) var behindTex: texture_2d<f32>;` : ''}

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) q: vec3f,                              // (u d, v d, d): straight over a triangle in the world, so u and v come out exact
  @location(1) @interpolate(flat) side: vec2f,        // 0 whole, 1 near copy, -1 far copy | the nearness that divides them
}

fn dp(q: vec2f) -> f32 { return textureSampleLevel(depthTex, smp, q, 0.0).r; }

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  var o: Out;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  let cols = u32(c.cols);
  let cell = vec2f(f32((vi / 6u) % cols), f32((vi / 6u) / cols));
  let cells = vec2f(c.cols, c.rows);
  // cut close to any of its corners: drawn twice. A corner without a cut has one depth, so a cell drawn once meets its neighbours there
  var cut = 0.0;
  var nearest = -1e9;
  var farthest = 1e9;
  for (var k = 0; k < 4; k++) {
    let a = textureLoad(corners, vec2i(cell) + vec2i(k & 1, k >> 1), 0);
    cut = max(cut, a.a);
    nearest = max(nearest, a.g);
    farthest = min(farthest, a.b);
  }
  let jump = cut > 0.0;
  if (ii == 1u && !jump) { return o; }
  let corner = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1))[vi % 6u];
  let q = (cell + corner) / cells;
  let g = textureLoad(corners, vec2i(cell + corner), 0).rgb;
  let z = select(g.b, g.g, ii == 0u);
  let p = world(q, z);
  o.clip = project(view(p.xyz));
  o.q = vec3f(q * p.w, p.w);
  // divided half way between the two things round the cell, not between the cell's own values: a cell on the foot of a soft edge would cut
  // elsewhere than its neighbour, and the line would be a saw
  // (-0.25: the far copy of a faint cut, which keeps every pixel)
  let half = (nearest + farthest) * 0.5;
  // Where the two sides round the cell are close (less than a real step: two depths of one sloping or round arm, which got its cut from the
  // wall's edge beside it), the near copy keeps all but what lies clearly behind both, or turning would open slits through the arm. The far
  // copy still divides half way.
  let kept = mix(farthest - 0.05, half, smoothstep(0.08, 0.14, nearest - farthest));
  o.side = vec2f(select(0.0, select(select(-0.25, -1.0, cut > 0.5), 1.0, ii == 0u), jump), select(half, kept, ii == 0u));
  return o;
}

struct Surface { @location(0) color: vec4f, @location(1) dist: f32 }

@fragment
fn fs(in: Out) -> Surface {
  let q = in.q.xy / in.q.z;
  let r = dp(q);
  ${hasPic ? 'var color = textureSampleLevel(pic, smp, q, 0.0);' : 'let color = vec4f(vec3f(mix(0.035, 0.09, clamp(r, 0.0, 1.0))), 1.0);'}
  ${hasPic ? `// The last pixels before a near thing carry some of its colour: left on the far side they would draw its outline a second time. Turned
  // away from the own camera they take the colour behind instead (from the front nothing changes).
  let step2 = 2.0 / vec2f(textureDimensions(depthTex));
  let turned = smoothstep(0.0, 0.12, length(c.pos - vec3f(0.0, 0.0, -c.dist)) / c.dist);
  var around = r;
  if (turned > 0.0 && in.side.x < 0.5) {
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) { around = max(around, textureSampleLevel(depthTex, smp, q + vec2f(f32(i), f32(j)) * step2, 0.0).r); }
    }
  }
  // (only at a real cut: on the stretched skin of a small step it would paint the wall across an arm or a chin)
  let solid = smoothstep(0.5, 1.0, textureSampleLevel(depthTex, smp, q, 0.0).g);
  let rim = smoothstep(${JUMP}, ${2 * JUMP}, around - r) * turned * solid;
  color = vec4f(mix(color.rgb, textureSampleLevel(behindTex, smp, q, 0.0).rgb, rim), color.a);` : ''}
  ${hasPic ? `// the near side of a cut ends softly, over one pixel, into the colour behind (seen from the side only)
  let width = max(fwidth(r), 1e-5);
  if (in.side.x > 0.5 && turned > 0.0) {
    let covered = clamp((r - in.side.y) / width + 0.5, 0.0, 1.0);
    color = vec4f(mix(color.rgb, textureSampleLevel(behindTex, smp, q, 0.0).rgb, (1.0 - covered) * turned * solid), color.a);
  }` : ''}
  // Each copy keeps its own side. Where the cut is only faint the far copy keeps everything: it lies behind the near one and fills the slit
  // between the two with the thing's own colours.
  if ((in.side.x > 0.5 && r < in.side.y) || (in.side.x < -0.5 && r >= in.side.y)) { discard; }
  // the distance of this very pixel's depth (not the grid's), so from the front rain is hidden exactly as in the flat picture
  return Surface(color, view(world(q, r).xyz).z);
}
`;

/**
 * What surrounds everything: the picture's own edges (the background estimate, very blurred), looked up by the DIRECTION a pixel looks in, so it
 * goes on without a line at any angle; a little quieter the farther off the picture that direction points. The backdrop fades into this very
 * colour before it ends. Without a picture: a plain dark shade.
 */
const AROUND = (hasPic: boolean) =>
  hasPic
    ? /* wgsl */ `
fn around(at: vec2f) -> vec3f {
  let ndc = vec2f(at.x / c.size.x * 2.0 - 1.0, 1.0 - at.y / c.size.y * 2.0);
  let s = (ndc * c.size / min(c.size.x, c.size.y) - 2.0 * c.shift) * select(c.t, 0.4, c.ortho > 0.5);
  let d = normalize(c.fwd + c.right * s.x + c.up * s.y);
  let q = 0.5 + vec2f(d.x * c.size.y / c.size.x, -d.y) * (c.dist / c.height);
  let step = 0.6 / vec2f(textureDimensions(softerTex));
  var color = vec3f(0.0);
  for (var j = -1; j <= 1; j += 2) {
    for (var i = -1; i <= 1; i += 2) {
      color += textureSampleLevel(softerTex, smp, clamp(q + vec2f(f32(i), f32(j)) * step, vec2f(0.0), vec2f(1.0)), 0.0).rgb * 0.25;
    }
  }
  let out = length(max(abs(q - 0.5) - 0.5, vec2f(0.0)));
  color = mix(color, textureLoad(meanTex, vec2i(0), 0).rgb, 0.5 * smoothstep(0.0, 1.2, out));
  return color * mix(0.85, 0.6, smoothstep(0.0, 1.0, out));
}`
    : 'fn around(at: vec2f) -> vec3f { return vec3f(0.028); }';

const SKY = (hasPic: boolean) => /* wgsl */ `
${hasPic ? `${WORLD}
@group(0) @binding(0) var<uniform> c: C;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var softerTex: texture_2d<f32>;
@group(0) @binding(3) var meanTex: texture_2d<f32>;` : ''}
${AROUND(hasPic)}
struct Surface { @location(0) color: vec4f, @location(1) dist: f32 }
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  return vec4f(array<vec2f, 3>(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3))[vi], 1.0, 1.0);
}
@fragment
fn fs(@builtin(position) at: vec4f) -> Surface { return Surface(vec4f(around(at.xy), 1.0), 1e9); }
`;

const BEHIND = (hasPic: boolean) => /* wgsl */ `
${WORLD}
@group(0) @binding(0) var<uniform> c: C;
@group(0) @binding(1) var depthTex: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var estTex: texture_2d<f32>;
@group(0) @binding(4) var softTex: texture_2d<f32>;
@group(0) @binding(5) var softerTex: texture_2d<f32>;
${hasPic ? `@group(0) @binding(6) var meanTex: texture_2d<f32>;
@group(0) @binding(7) var pic: texture_2d<f32>;` : ''}

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) q: vec3f,                              // (u d, v d, d), as the surface
  @location(1) z: f32,
  @location(2) stands: f32,                            // below the picture, under a near thing cut off by the bottom edge
}

${AROUND(hasPic)}
fn dp(q: vec2f) -> f32 { return textureSampleLevel(depthTex, smp, q, 0.0).r; }
/** How far outside the picture, in shares of it. */
fn outside(q: vec2f) -> f32 { let o = max(abs(q - 0.5) - 0.5, vec2f(0.0)); return length(o); }
/** One cell, in shares of the picture. */
fn cellSize() -> vec2f { return vec2f(${1 + 2 * REACH}) / vec2f(c.cols, c.rows); }

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> Out {
  var o: Out;
  let cols = u32(c.cols);
  let cell = vec2f(f32((vi / 6u) % cols), f32((vi / 6u) / cols));
  let corner = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1))[vi % 6u];
  let q = (cell + corner) * cellSize() - ${REACH};
  let qc = clamp(q, vec2f(0.0), vec2f(1.0));
  let out = outside(q);
  var z = mix(textureSampleLevel(estTex, smp, qc, 0.0).a, textureSampleLevel(softerTex, smp, qc, 0.0).a, smoothstep(0.0, 0.2, out));
  // never nearer than what is really there: so the real surface covers this one everywhere, and it shows only through what turning opens
  if (out <= 0.0) {
    for (var j = -2; j <= 2; j++) {
      for (var i = -2; i <= 2; i++) { z = min(z, dp(qc + vec2f(f32(i), f32(j)) * 0.5 * cellSize())); }
    }
    z -= 0.004;
  }
  // a near thing cut off by the bottom edge (someone sitting at a webcam) goes on below it, instead of the wall showing under it
  if (q.y > 1.0 - cellSize().y) {
    let edge = dp(vec2f(qc.x, 0.996));
    o.stands = smoothstep(${2 * JUMP}, ${4 * JUMP}, edge - z);
    z = mix(z, edge - 0.004, o.stands);
  }
  let p = world(q, z);
  o.clip = project(view(p.xyz));
  o.q = vec3f(q * p.w, p.w);
  o.z = z;
  return o;
}

struct Surface { @location(0) color: vec4f, @location(1) dist: f32 }

@fragment
fn fs(in: Out) -> Surface {
  let q = in.q.xy / in.q.z;
  let qc = clamp(q, vec2f(0.0), vec2f(1.0));
  let out = outside(q);
  // (the very edge row of a picture is often odd: take the colour just inside it)
  let qe = select(qc, clamp(q, vec2f(0.012), vec2f(0.988)), out > 0.0);
  var color = textureSampleLevel(estTex, smp, qe, 0.0).rgb;
  color = mix(color, textureSampleLevel(softTex, smp, qc, 0.0).rgb, smoothstep(0.0, 0.025, out));
  color = mix(color, textureSampleLevel(softerTex, smp, qc, 0.0).rgb, smoothstep(0.01, 0.11, out));
  ${hasPic ? 'color = mix(color, textureSampleLevel(pic, smp, vec2f(qc.x, 0.988), 0.0).rgb, in.stands);' : 'color = vec3f(mix(0.035, 0.09, clamp(in.z, 0.0, 1.0)));'}
  color = mix(color, around(in.clip.xy), smoothstep(0.0, ${REACH - 0.02}, out));
  return Surface(vec4f(color, 1.0), view(world(q, in.z).xyz).z);
}
`;

const DROPS = /* wgsl */ `${DRAW_COMMON}
${WORLD}
struct V { size: vec2f, widthPx: f32, shutter: f32, color: vec4f, opacity: f32, grav: f32, rings: f32, detail: f32 }
@group(0) @binding(0) var<uniform> u: V;
@group(0) @binding(1) var<storage, read> drops: array<Drop>;
@group(0) @binding(2) var distTex: texture_2d<f32>;
@group(0) @binding(3) var<uniform> c: C;
@group(0) @binding(4) var depthTex: texture_2d<f32>;    // the depth the relief is drawn with

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) local: vec2f,                          // along the streak (0 = tail, len = head), across
  @location(1) @interpolate(flat) shape: vec3f,       // len, radius, alpha
  @location(2) @interpolate(flat) far: vec2f,         // distance from the camera of the tail and of the head
}

fn screen(v: vec3f) -> vec2f {
  let p = project(v);
  return vec2f(p.x / p.w * 0.5 + 0.5, 0.5 - p.y / p.w * 0.5) * c.size;
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Out {
  var o: Out;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  let d = drops[ii];
  let kind = d.vel.z;
  let part = vi / 6u;
  if (kind < 0.5 || (part > 0u && kind < 2.5) || (part == 3u && u.rings <= 0.0) || (part > 3u && u.detail <= 0.0)) { return o; }
  let corner = array<vec2f, 6>(vec2f(0, -1), vec2f(1, -1), vec2f(0, 1), vec2f(0, 1), vec2f(1, -1), vec2f(1, 1))[vi % 6u];
  if (part == 3u) {
${RING_SHAPE}    // The surface it hit: the drop's own depth. The landing pixel itself may be the last one above the thing (on the top edge of an
    // umbrella it shows the wall behind), so the slope is read from the first pixel below that is the thing.
    let z0 = d.pos.z;
    let bottom = i32(dims.y) - 1;
    var on = at.y;
    while (on < min(at.y + 6, bottom) && textureLoad(depthTex, vec2i(at.x, on), 0).r < z0 - 0.02) { on++; }
    let under = textureLoad(depthTex, vec2i(at.x, on), 0).r;
    let last = i32(dims.x) - 1;
    let left = textureLoad(depthTex, vec2i(max(at.x - 6, 0), on), 0).r;
    let right = textureLoad(depthTex, vec2i(min(at.x + 6, last), on), 0).r;
    var across = (right - left) / 12.0;                              // per texel; a jump beside it is another thing: flat
    if (abs(right - under) > ${JUMP} || abs(left - under) > ${JUMP}) { across = 0.0; }
    let deeper = min(on + 12, bottom);
    let down = clamp((textureLoad(depthTex, vec2i(at.x, deeper), 0).r - under) / f32(max(deeper - on, 1)), 0.0, 0.012);
    let off = vec2f(corner.x * 2.0 - 1.0, corner.y * 0.34) * (grow + 2.0);
    let q = (head + off) / u.size;
    let step = off / u.size * dims;                                   // from the landing point, in texels
    let zq = z0 + across * step.x + down * step.y;
    let vq = view(world(q, zq).xyz);
    if (vq.z < ${NEAR}) { return o; }
    o.clip = project(vq);
    o.local = vec2f(off.x, off.y / 0.34);
    o.shape = vec3f(-1.0, grow, ringAlpha);
    // lifted a little off the surface, as far as the flat draw lifts it
    let lifted = view(world(q, zq + max(d.pos.z + 0.02 - z0, 0.02)).xyz).z;
    o.far = vec2f(lifted, lifted);
    return o;
  }
${DROP_SHAPE}
  // into the world at the drop's own depth, and onto the camera's picture
  let at = world(head / u.size, z);
  let hv = view(at.xyz);
  let tv = view(world((head - dir * len) / u.size, z).xyz);
  if (hv.z < ${NEAR} || tv.z < ${NEAR}) { return o; }
  let hs = screen(hv);
  let ts = screen(tv);
  var way = hs - ts;
  if (length(way) < 0.01) {
    let next = view(world((head + dir) / u.size, z).xyz);
    way = screen(next) - hs;
  }
  let dir2 = way / max(length(way), 1e-6);
  let len2 = select(0.0, min(length(hs - ts), c.size.x + c.size.y), len > 0.0);
  // how much larger this spot is than seen from the front
  let grown = (c.height / c.size.y) * (at.w / c.dist) * (min(c.size.x, c.size.y) / (2.0 * c.t)) / select(hv.z, 1.0, c.ortho > 0.5);
  var rad2 = min(rad * grown, 48.0);
  if (rad2 < 0.45) { alpha *= rad2 / 0.45; rad2 = 0.45; }
  let along = select(-len2 - rad2 - 1.0, rad2 + 1.0, corner.x > 0.5);
  let across = corner.y * (rad2 + 1.0);
  let pos = hs + dir2 * along + vec2f(-dir2.y, dir2.x) * across;
  o.clip = vec4f(pos.x / c.size.x * 2.0 - 1.0, 1.0 - pos.y / c.size.y * 2.0, 0.0, 1.0);
  o.local = vec2f(along + len2, across);
  o.shape = vec3f(len2, rad2, alpha);
  o.far = vec2f(tv.z, hv.z);
  return o;
}

@fragment
fn fs(in: Out) -> @location(0) vec4f {
  let len = in.shape.x;
  let rad = in.shape.y;
  let cx = clamp(in.local.x, 0.0, max(len, 0.0));
  let dist = length(vec2f(in.local.x - cx, in.local.y));
  var a = clamp(rad - dist + 0.5, 0.0, 1.0) * in.shape.z;
  if (len < 0.0) { a = clamp(1.4 - abs(dist - rad), 0.0, 1.0) * in.shape.z; }
  if (len > 1.0) { a *= mix(0.2, 1.0, cx / len); }
  // hidden behind the relief where that is nearer to the camera (the flat picture's soft edge, in world units)
  let unit = c.relief * c.height;
  let mine = mix(in.far.x, in.far.y, select(1.0, cx / max(len, 1e-6), len > 0.0));
  let surface = textureLoad(distTex, vec2i(in.clip.xy), 0).r;
  a *= 1.0 - smoothstep(0.0, 0.02 * unit, mine - surface - 0.015 * unit);
  a *= u.opacity * u.color.a;
  return vec4f(u.color.rgb * a, a);
}
`;

interface Pipes {
  surface: Map<boolean, GPURenderPipeline>;
  sky: Map<boolean, GPURenderPipeline>;
  behind: Map<boolean, GPURenderPipeline>;
  drops: GPURenderPipeline | null;
  smp: GPUSampler;
}
const pipes = new WeakMap<GPUDevice, Pipes>();

function pipesOf(device: GPUDevice): Pipes {
  let p = pipes.get(device);
  if (!p) pipes.set(device, (p = { surface: new Map(), sky: new Map(), behind: new Map(), drops: null, smp: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) }));
  return p;
}

export interface Rain3d {
  camera: CameraValue;
  relief: number;
  /** The picture, or null. */
  pic: ImageValue | null;
  /** Set for live pictures: `key` names the one shown now, so the same one is taken in once. Absent = no memory, the frame alone decides. */
  live?: { key: string; fps: number };
}

/** The camera and the mapping as the shaders take them (struct C). `other` = a lens drawn as a perspective one. */
function uniforms(o: Rain3d, width: number, height: number, cols: number, rows: number): { data: Float32Array; other: boolean } {
  const b = cameraBasis(o.camera);
  const rays = cameraRays(o.camera, width, height);
  const t = (Math.hypot(...(rays.up as V3)) * Math.min(width, height)) / height;
  const data = new Float32Array([
    ...b.position, t,
    ...b.right, rays.ortho ? 1 : 0,
    ...b.up, RAIN_HEIGHT,
    ...b.forward, DIST,
    o.camera.shift[0], o.camera.shift[1], width, height,
    Math.max(o.relief, MIN_RELIEF), GRID, cols, rows,
  ]);
  return { data, other: rays.other };
}

/**
 * Draw the backdrop and the relief into `surface` and the drops into `target` (cleared to nothing, premultiplied). Returns true when the
 * lens is drawn as a perspective one though it is not.
 */
export function drawRain3d(gpu: NodeGpu, run: RainRun, depth: ImageValue, surface: ImageValue, target: ImageValue, look: RainLook, o: Rain3d): boolean {
  const device = gpu.device;
  const { width, height } = target;
  const long = width >= height;
  const cols = long ? GRID : Math.max(1, Math.round((GRID * width) / height));
  const rows = long ? Math.max(1, Math.round((GRID * height) / width)) : GRID;
  const p = pipesOf(device);
  let surf = p.surface.get(!!o.pic);
  if (!surf) {
    const module = device.createShaderModule({ label: 'rain-relief', code: SURFACE(!!o.pic) });
    surf = device.createRenderPipeline({
      label: 'rain-relief',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: surface.texture.format }, { format: 'r32float' }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    });
    p.surface.set(!!o.pic, surf);
  }
  const hasPic = !!o.pic;
  const colorTargets: GPUColorTargetState[] = [{ format: surface.texture.format }, { format: 'r32float' }];
  let sky = p.sky.get(hasPic);
  if (!sky) {
    const module = device.createShaderModule({ label: 'rain-sky', code: SKY(hasPic) });
    sky = device.createRenderPipeline({
      label: 'rain-sky',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: colorTargets },
      depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'always' },
    });
    p.sky.set(hasPic, sky);
  }
  let back = p.behind.get(hasPic);
  if (!back) {
    const module = device.createShaderModule({ label: 'rain-behind', code: BEHIND(hasPic) });
    back = device.createRenderPipeline({
      label: 'rain-behind',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: colorTargets },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    });
    p.behind.set(hasPic, back);
  }
  if (!p.drops) {
    const module = device.createShaderModule({ label: 'rain-draw-3d', code: DROPS });
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
    p.drops = device.createRenderPipeline({
      label: 'rain-draw-3d',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: target.texture.format, blend: { color: over, alpha: over } }] },
    });
  }

  // what lies behind: with a memory for live pictures only
  const size = backdropSize(width, height);
  let memory: BackdropMemory | null = null;
  if (o.live) {
    memory = run.backdrop as BackdropMemory | null;
    if (!memory || memory.width !== size.width || memory.height !== size.height) {
      memory?.dispose();
      run.backdrop = memory = new BackdropMemory(gpu, size.width, size.height);
    }
  } else if (run.backdrop) {
    run.backdrop.dispose();
    run.backdrop = null;
  }
  const behind: Backdrop = backdrop(gpu, depth, o.pic, size, memory, o.live?.key ?? '', o.live?.fps ?? 30);
  const backCols = long ? BACK_GRID : Math.max(1, Math.round((BACK_GRID * width) / height));
  const backRows = long ? Math.max(1, Math.round((BACK_GRID * height) / width)) : BACK_GRID;
  const backCam = uniforms(o, width, height, backCols, backRows);
  const backBuf = gpu.scratch(backCam.data.byteLength, GPUBufferUsage.UNIFORM, 'rain camera');
  device.queue.writeBuffer(backBuf, 0, backCam.data as Float32Array<ArrayBuffer>);

  // from the own camera the depth is used as it is: the flat picture's hiding, pixel for pixel
  const turned = turnedBy(o.camera);
  let edges: EdgeMemory | null = null;
  if (o.live && o.pic) {
    const at = cleanSize(depth);
    edges = run.edges as EdgeMemory | null;
    if (!edges || edges.width !== at.width || edges.height !== at.height) {
      edges?.dispose();
      run.edges = edges = new EdgeMemory(gpu, at.width, at.height);
    }
  } else if (run.edges) {
    run.edges.dispose();
    run.edges = null;
  }
  const relief = turned > 0 ? cleanedDepth(gpu, depth, o.pic, behind.est, turned, edges, o.live?.key ?? '') : depth;
  const corners = gpu.pass({ label: 'rain-relief-points', size: { width: cols + 1, height: rows + 1, unit: 1 }, format: 'rgba16float', textures: { depthMap: relief }, wgsl: CORNERS(cols, rows), uniforms: { cleaned: turned > 0 ? 1 : 0 } });
  const cam = uniforms(o, width, height, cols, rows);
  const camBuf = gpu.scratch(cam.data.byteLength, GPUBufferUsage.UNIFORM, 'rain camera');
  device.queue.writeBuffer(camBuf, 0, cam.data as Float32Array<ArrayBuffer>);
  const lookData = new Float32Array([width, height, look.widthPx, look.shutter, look.color[0], look.color[1], look.color[2], look.color[3] ?? 1, look.opacity, look.gravity, look.rings ?? 0, look.detail ?? 0]);
  const lookBuf = gpu.scratch(lookData.byteLength, GPUBufferUsage.UNIFORM, 'rain draw');
  device.queue.writeBuffer(lookBuf, 0, lookData);
  const dist = gpu.scratchTexture({ width, height, format: 'r32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'rain distance' });
  const z = gpu.scratchTexture({ width, height, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'rain relief depth' });

  const enc = device.createCommandEncoder({ label: 'rain 3d' });
  const sp = enc.beginRenderPass({
    colorAttachments: [
      { view: gpu.view(surface.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] },
      { view: gpu.view(dist), loadOp: 'clear', storeOp: 'store', clearValue: [1e9, 0, 0, 0] },
    ],
    depthStencilAttachment: { view: gpu.view(z), depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 },
  });
  sp.setPipeline(sky);
  if (hasPic) {
    sp.setBindGroup(
      0,
      device.createBindGroup({
        layout: sky.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: backBuf, size: backCam.data.byteLength } },
          { binding: 1, resource: p.smp },
          { binding: 2, resource: gpu.view(behind.softer.texture) },
          { binding: 3, resource: gpu.view(behind.mean.texture) },
        ],
      }),
    );
  }
  sp.draw(3);
  sp.setPipeline(surf);
  sp.setBindGroup(
    0,
    device.createBindGroup({
      layout: surf.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: camBuf, size: cam.data.byteLength } },
        { binding: 1, resource: gpu.view(relief.texture) },
        { binding: 2, resource: p.smp },
        { binding: 3, resource: gpu.view(corners.texture) },
        ...(o.pic ? [{ binding: 4, resource: gpu.view(o.pic.texture) }, { binding: 5, resource: gpu.view(behind.est.texture) }] : []),
      ],
    }),
  );
  sp.draw(cols * rows * 6, 2);
  sp.setPipeline(back);
  sp.setBindGroup(
    0,
    device.createBindGroup({
      layout: back.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: backBuf, size: backCam.data.byteLength } },
        { binding: 1, resource: gpu.view(relief.texture) },
        { binding: 2, resource: p.smp },
        { binding: 3, resource: gpu.view(behind.est.texture) },
        { binding: 4, resource: gpu.view(behind.soft.texture) },
        { binding: 5, resource: gpu.view(behind.softer.texture) },
        ...(o.pic ? [{ binding: 6, resource: gpu.view(behind.mean.texture) }, { binding: 7, resource: gpu.view(o.pic.texture) }] : []),
      ],
    }),
  );
  sp.draw(backCols * backRows * 6);
  sp.end();

  const dp = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(target.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
  if (run.count > 0) {
    dp.setPipeline(p.drops);
    dp.setBindGroup(
      0,
      device.createBindGroup({
        layout: p.drops.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: lookBuf, size: lookData.byteLength } },
          { binding: 1, resource: { buffer: run.buffer } },
          { binding: 2, resource: gpu.view(dist) },
          { binding: 3, resource: { buffer: camBuf, size: cam.data.byteLength } },
          { binding: 4, resource: gpu.view(relief.texture) },
        ],
      }),
    );
    dp.draw(rainVertices(look), run.count);
  }
  dp.end();
  device.queue.submit([enc.finish()]);
  gpu.recycle(corners);
  if (relief !== depth) gpu.recycle(relief);
  behind.release();
  gpu.releaseScratch(backBuf);
  gpu.releaseScratch(camBuf);
  gpu.releaseScratch(lookBuf);
  gpu.releaseScratchTexture(dist);
  gpu.releaseScratchTexture(z);
  return cam.other;
}
