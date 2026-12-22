import { defineNode } from '../../define';
import { spunRotation, rgba, rotationZYX, spinPhase } from '../../lib/gen-common';
import { BOX_BOUNDS_WGSL, build3dShader, cameraUniforms, checkFrame, isSpinning, LIGHT_PARAMS, lightVector, marchUniforms, QUALITY_PARAM, resolveCamera, run3d, SHADE_PARAMS, XFORM_PARAMS, type LightP, type XformP } from '../../lib/gen-3d';
import { DEFORM_PARAMS, deformAnimated, deformFeatures, deformGrow, deformKey, deformStepScale, deformUniforms, deformWgsl, type DeformP, deformPhase } from '../../lib/gen-deform';
import { gridFor, occupancy, profileMask, SDF2D_WGSL, signedField, signedFieldOfImage, silhouetteGrid } from '../../lib/gen-sdf2d';
import { materialKey, materialTextures, materialUniforms, materialWgsl } from '../../lib/gen-material';
import { bakeCutDistance, bakeDepthWindow, bakeEdgeDepth, bakeSheets, readCoverageAndSheets } from '../../lib/depth-cut';
import { buildImageMesh, meshGrid, readCoverage } from '../../lib/image-mesh';
import { modelPart, modelValue } from '../../lib/model-value';
import type { ParsedModel } from '../../lib/gen-model';
import type { ColorValue, ImageValue, ModelValue } from '../../types';

/**
 * The mesh behind the 3D Model output. The engine already keeps the node's result until something changes; this keeps the small
 * coverage grid (one readback) and the mesh across frames that only turn the object (Rotate / Spin / Move), so a spinning object in a
 * 3D Scene is not rebuilt every frame. A video picture changes every frame, so its key includes the frame.
 */
const MESH_CACHE = new Map<string, { coverage: Float32Array; sheets?: { depth: Float32Array; raw: Float32Array }; gw: number; gh: number; mesh: ParsedModel; tex: unknown[] }>();
const MESH_CACHE_MAX = 12;

/** Depth jumps: Cut bakes its sheets on at most this many cells on the long side (a typed Silhouette grid is followed). */
const CUT_GRID_CAP = 512;
/** Depth jumps: Join bakes its depth window on at most this many cells on the long side. */
const JOIN_GRID_CAP = 256;

/**
 * The march of "Depth jumps: Join". The relief is a height field, and beside a steep wall the distance straight down (`dz`) is far more
 * than the distance to the wall, so a march by `dz` runs into it (dark rings and comb-like spikes, moving with a live depth map). On the
 * march the step is bounded by `jwin`, the smallest / largest depth within `joinReach` around the point: above the highest of them the
 * object is at least that gap (or the reach) away. Below it, next to a wall, the ray walks `joinStep` (4 cells of the window grid) at a
 * time, and the march bisects back if it went in. Normals and ambient occlusion keep the plain `dz`.
 */
const JOIN_WGSL = /* wgsl */ `
fn joinDz(z: f32, uv: vec2f, dz: f32) -> f32 {
  // near the surface the answer is dz itself: the other bounds are never larger
  if (dz <= u.joinStep) { return dz; }
  // the whole range of depths: enough while the point is farther than the reach from it
  let all = max(u.relief, 0.0);
  let slab = max(-z - (u.halfD + all), z - (u.halfD + all * u.reliefBoth));
  if (slab >= u.joinReach) { return max(slab, u.joinStep); }
  let w = textureSampleLevel(jwin, smp, uv, 0.0);
  let top = max(u.relief * w.r, u.relief * w.g);
  let gap = max(-z - (u.halfD + top), z - (u.halfD + top * u.reliefBoth));
  return max(max(min(gap, u.joinReach), slab), u.joinStep);
}`;

interface P extends XformP, LightP, DeformP {
  mode: 'extrude' | 'lathe';
  depth: number;
  sides: 'edge-pixels' | 'colour' | 'image' | 'darkened';
  sideColor: ColorValue;
  darken: number;
  alphaThreshold: number;
  resolution: number;
  silhouette: 'auto' | 'blocky' | 'smooth';
  bevel: number;
  backFace: 'same' | 'mirrored' | 'colour';
  backColor: ColorValue;
  relief: number;
  reliefBothSides: boolean;
  jumps: 'cut' | 'join';
  jumpSize: number;
  edgeDepth: number;
  rim: number;
  ao: number;
  shadows: boolean;
  quality: string;
}

/**
 * The march of "Depth jumps: Cut". The object is one sheet per side of every cut line: its front follows the depth of that side
 * (`sheet`), its back follows the front (or stays solid with Relief both sides). The depth steps at a cut line, so near one the distance
 * is also bounded by the distance to the OTHER sheet: sideways to the line (`near`, cells) and along z to that sheet's slab.
 * Points ON the current ray (the march) get a careful lower bound of `e`, and also use the ray's sideways speed: a ray cannot cross the
 * line before going `e / speed`, so one running almost along a cut (seen from the front) does not creep. Points beside the ray (normals)
 * and everything after surf() (ambient occlusion, shadows) get the plain distance, which changes evenly through the line, so cut walls
 * shade smoothly.
 */
const CUT_WGSL = (blocky: boolean, deformed: boolean) => /* wgsl */ `
var<private> cutRo: vec3f;
var<private> cutRd: vec3f;
var<private> cutOnRay: bool = false;
fn cutRay(ro: vec3f, rd: vec3f) {
  cutRo = ro;
  cutRd = normalize(rd);
  cutOnRay = ${deformed ? 'false' : 'true'};
}
struct Sheet { own: f32, raw: f32 };
${
  blocky
    ? `// square cells: the side is the cell's own, and the depth blends only with cells on the same sheet
fn cutOwn(c: vec2i) -> f32 {
  let s = textureLoad(dsheet, clamp(c, vec2i(0), vec2i(textureDimensions(dsheet)) - 1), 0);
  if (s.b == 0.0) { return s.a; }
  return select(s.g, s.r, s.b > 0.0);
}
fn cutSheet(uv: vec2f) -> Sheet {
  let dims = vec2f(textureDimensions(dsheet));
  let at = uv * dims - 0.5;
  let c = vec2i(floor(at));
  let f = at - floor(at);
  let here = cutOwn(vec2i(uv * dims));
  var sum = 0.0;
  var wsum = 0.0;
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) {
      let v = cutOwn(c + vec2i(i, j));
      let w = select(1.0 - f.x, f.x, i == 1) * select(1.0 - f.y, f.y, j == 1);
      if (abs(v - here) <= u.jump) { sum += v * w; wsum += w; }
    }
  }
  return Sheet(select(here, sum / wsum, wsum > 1e-4), textureSampleLevel(dsheet, smp, uv, 0.0).a);
}
// the cut line runs along cell borders: next to it the distance is exact (as sd2in does for the outline)
fn cutLine(uv: vec2f, baked: f32) -> f32 {
  if (baked > 1.5) { return baked - 0.75; }
  let dims = vec2i(textureDimensions(dsheet));
  let pc = uv * vec2f(dims);
  let ci = clamp(vec2i(pc), vec2i(0), dims - 1);
  let me = textureLoad(dsheet, ci, 0).b;
  var best = 1.0;
  if (me == 0.0) { return best; }
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let k = ci + vec2i(i, j);
      if (k.x < 0 || k.y < 0 || k.x >= dims.x || k.y >= dims.y) { continue; }
      let o = textureLoad(dsheet, k, 0).b;
      if (o == 0.0 || (o > 0.0) == (me > 0.0)) { continue; }
      let lo = vec2f(k);
      best = min(best, length(max(max(lo - pc, pc - (lo + 1.0)), vec2f(0.0))));
    }
  }
  return best;
}`
    : `fn cutSheet(uv: vec2f) -> Sheet {
  let s = textureSampleLevel(dsheet, smp, uv, 0.0);
  return Sheet(select(s.g, s.r, s.b > 0.0), s.a);
}`
}
fn cutDz(p0: vec3f, p1: vec3f, uv: vec2f, sh: Sheet, own: f32) -> f32 {
  let c = textureSampleLevel(dcut, smp, uv, 0.0);
  var onRay = false;
  if (cutOnRay) {
    let rel = p0 - cutRo;
    onRay = length(cross(rel, cutRd)) < 5e-5 * (1.0 + 0.2 * length(rel));
  }
  // on the ray a lower bound of the distance to the line, never quite zero (the line itself is where the side changes)
  ${blocky ? 'let e = max(cutLine(uv, c.r), 0.02) * u.cutCell;' : 'let e = select(c.r, max(c.r - 0.75, 0.4), onRay) * u.cutCell;'}
  let both = u.reliefBoth > 0.5;
  var dzo: f32;
  // beside the ray always the nearest line's own depths: the wide bound below would darken as ambient occlusion
  if (c.r < 3.0 || !onRay) {
    let other = select(c.g, c.b, sh.own > 0.5 * (c.g + c.b));
    dzo = max(-p1.z - (u.halfD + u.relief * other), p1.z - (u.halfD + u.relief * select(-other, sh.raw, both)));
  } else {
    // farther out the sheet behind the nearest line is not the only one: use the whole range of depths
    dzo = max(-p1.z - (u.halfD + max(u.relief, 0.0)), p1.z - (u.halfD + select(max(-u.relief, 0.0), u.relief * sh.raw, both)));
    if (dzo <= 0.0) { dzo = 0.0; }
  }
  if (own <= 0.0) {
    if (dzo > 0.0) { return max(own, -e); }
    return own;
  }
  var other = length(vec2f(e, max(dzo, 0.0)));
  if (onRay) { other = max(other, e / max(length(cutRd.xy), 1e-3)); }
  return min(own, other);
}`;

export default defineNode({
  id: 'image-to-3d',
  title: 'Image to 3D',
  category: 'generate',
  description:
    'Turns a picture into a solid object: the picture is its front (and back) face, transparent pixels are holes and it has thickness. Pixel-art sprites become chunky voxel-like objects, logos get colored walls. Mix in a depth map for relief (a near thing and what is behind it can be cut into separate sheets, or joined into one block), or spin the silhouette around a vertical axis (Lathe) for a vase or bottle from a drawing. Works on animated and video input every frame; use the Camera node and the depth output for compositing. The 3D Model output puts the object in a 3D Scene together with other 3D models.',
  guide: {
    does: 'Turns a picture into a solid object: the picture is its front (and back) face, transparent pixels are holes and it has thickness.',
    steps: [
      'Wire a picture into Picture (a Side image and a Back image are optional).',
      'Change Mode and Thickness until it looks right. For relief, wire a Depth map and raise Relief. Depth jumps: Cut leaves gaps, Join makes one solid block.',
      'To stand it in a 3D Scene with other 3D objects, press Put in a 3D Scene (one tap), or wire its 3D Model output into a 3D Scene. The 3D Model has the relief when Depth jumps is Cut; with Join it is flat.',
      'Depth is a second output for compositing: wire it into the nodes that use it.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['sdf-3d', 'particles'],
  },
  keywords: ['extrude', 'logo', 'sprite', 'voxel', 'relief', 'thickness', '2.5d', 'lathe', 'revolve', 'emboss', 'bas-relief', 'depth map', 'displace 3d', 'morph', 'melt', 'wobble', 'coin', 'card', '3d'],
  inputs: {
    image: { type: 'image', label: 'Picture', required: true },
    side: { type: 'image', label: 'Side image' },
    back: { type: 'image', label: 'Back image' },
    depthMap: { type: 'image', label: 'Depth map' },
    displaceMap: { type: 'image', label: 'Displace map' },
    camera: { type: 'camera', label: 'Camera' },
    material: { type: 'material', label: 'Material' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, depth: { type: 'image', label: 'Depth' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['depth', 'model'],
  params: {
    mode: {
      type: 'enum',
      default: 'extrude',
      label: 'Mode',
      options: [
        { value: 'extrude', label: 'Extrude' },
        { value: 'lathe', label: 'Lathe' },
      ],
    },
    depth: { type: 'number', default: 0.3, min: 0.01, max: 4, step: 0.01, softMax: 3, label: 'Thickness', group: 'Solid', hint: 'Scene units. The picture’s longer side is 2 units.', visibleIf: (p) => p.mode === 'extrude' },
    alphaThreshold: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Alpha threshold', group: 'Solid', hint: 'Pixels with less alpha than this are holes.' },
    resolution: { advanced: true, type: 'number', default: 0, min: 0, max: 1024, step: 1, integer: true, softMax: 512, label: 'Silhouette grid', group: 'Solid', hint: '0 = automatic: follows the art grid of a pixelated picture; on a live picture up to 256 cells so it keeps up; otherwise up to 1024. Type a number for more precise outlines.' },
    silhouette: { advanced: true,
      type: 'enum',
      default: 'auto',
      label: 'Edge style',
      group: 'Solid',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'blocky', label: 'Blocky' },
        { value: 'smooth', label: 'Smooth' },
      ],
    },
    bevel: { advanced: true, type: 'number', default: 0, min: 0, max: 0.5, step: 0.005, label: 'Bevel', group: 'Solid', hint: '0 = sharp edges.', visibleIf: (p) => p.mode === 'extrude' },
    sides: { advanced: true,
      type: 'enum',
      default: 'edge-pixels',
      label: 'Side walls',
      group: 'Walls and back',
      options: [
        { value: 'edge-pixels', label: 'Edge pixels' },
        { value: 'colour', label: 'One color' },
        { value: 'image', label: 'Side image' },
        { value: 'darkened', label: 'Edge pixels, darkened' },
      ],
    },
    sideColor: { advanced: true, type: 'color', default: [0.55, 0.55, 0.6, 1], label: 'Wall color', perPixel: true, hint: 'Wire a picture to wrap it around the walls (the same way as the Side picture, which wins if both are wired).', group: 'Walls and back', visibleIf: (p) => p.sides === 'colour' || p.sides === 'image' },
    darken: { advanced: true, type: 'number', default: 0.6, min: 0, max: 1.5, step: 0.01, label: 'Wall brightness', group: 'Walls and back', visibleIf: (p) => p.sides === 'darkened' },
    backFace: { advanced: true,
      type: 'enum',
      default: 'same',
      label: 'Back face',
      group: 'Walls and back',
      hint: 'Ignored when a Back image is wired. Same = the picture shows through (reads reversed from behind); Mirrored reads correctly from behind.',
      visibleIf: (p) => p.mode === 'extrude',
      options: [
        { value: 'same', label: 'Same picture' },
        { value: 'mirrored', label: 'Mirrored picture' },
        { value: 'colour', label: 'One color' },
      ],
    },
    backColor: { advanced: true, type: 'color', default: [0.5, 0.5, 0.55, 1], label: 'Back color', perPixel: true, hint: 'Wire a picture to put it on the back (the Back picture wins if both are wired).', group: 'Walls and back', visibleIf: (p) => p.backFace === 'colour' && p.mode === 'extrude' },
    relief: { type: 'number', default: 0, min: -1, max: 1, step: 0.005, label: 'Relief', group: 'Depth map', hint: 'Wire a Depth map: bright parts stand out by this many units (negative = sink in). The walls follow.', visibleIf: (p) => p.mode === 'extrude' },
    reliefBothSides: { advanced: true, type: 'bool', default: false, label: 'Relief both sides', group: 'Depth map', visibleIf: (p) => p.mode === 'extrude' },
    jumps: {
      type: 'enum',
      default: 'cut',
      absent: 'join',
      label: 'Depth jumps',
      group: 'Depth map',
      hint: 'Cut makes separate sheets with a gap between a near thing and what is behind it, each as thick as Thickness (to fill the gap, put a picture behind it). Join is one solid block with a slope, right for coins and logos.',
      showWhenWired: 'depthMap',
      visibleIf: (p) => p.mode === 'extrude',
      options: [
        { value: 'cut', label: 'Cut' },
        { value: 'join', label: 'Join' },
      ],
    },
    jumpSize: { advanced: true, type: 'number', default: 0.15, min: 0.02, max: 1, step: 0.01, label: 'Jump size', group: 'Depth map', hint: 'How big a step in the Depth map counts as a jump, as a share of its whole range. Lower cuts more.', showWhenWired: 'depthMap', visibleIf: (p) => p.mode === 'extrude' && p.jumps === 'cut' },
    edgeDepth: { advanced: true, type: 'number', default: 0.03, min: 0, max: 0.1, step: 0.005, label: 'Edge depth', group: 'Depth map', hint: 'Near the outline the depth is taken from further inside, so the rim does not fall back to the background’s depth. 0 = off.', showWhenWired: 'depthMap', visibleIf: (p) => p.mode === 'extrude' },
    ...XFORM_PARAMS,
    ...LIGHT_PARAMS,
    ...SHADE_PARAMS,
    ...QUALITY_PARAM,
    ...DEFORM_PARAMS,
  },
  heavy: {
    best: () => ({ quality: 'high' }),
  },
  summary: (p) => `${p.mode === 'lathe' ? 'lathe' : `extrude ${p.depth}`} · ${p.sides}${p.cel ? ' · cel' : ''}`,
  async render(ctx) {
    const p = ctx.params as unknown as P;
    const img = ctx.in.image!;
    const size = ctx.in.size ?? ctx.canvas;
    checkFrame(ctx.gpu, size.width, size.height);
    const lathe = p.mode === 'lathe';
    const dep = lathe ? null : ctx.in.depthMap;
    const sideImg = p.sides === 'image' ? (ctx.in.side ?? ctx.colorMaps?.sideColor ?? null) : p.sides === 'colour' ? (ctx.colorMaps?.sideColor ?? null) : null;
    const backImg = lathe ? null : (ctx.in.back ?? (p.backFace === 'colour' ? (ctx.colorMaps?.backColor ?? null) : null));
    const dmap = ctx.in.displaceMap;
    const mat = ctx.in.material;
    const reliefOn = !!dep && p.relief !== 0;
    const feat = deformFeatures(p, !!dmap);
    // Depth jumps: Cut. Only then does anything below differ from the joined object.
    const cut = reliefOn && p.jumps === 'cut';
    const deformed = !!feat && Object.values(feat).some((v) => v);
    const blocky = p.silhouette === 'blocky' || (p.silhouette === 'auto' && (img.cell ?? 1) > 1.001);

    // --- silhouette field (cached by the engine with the node result) ---------------------------------
    const grid = silhouetteGrid(img, p.resolution, ctx.inputIsLive('image'));
    const threshold = Math.max(0.001, p.alphaThreshold);
    // The distance field only has to be exact near the edge (as far as the bevel reaches); farther out it is a lower bound that the
    // march only uses for big steps. A deformed object samples it all over, so it keeps the full field.
    const gridCell = (2 * (img.width / Math.max(img.width, img.height))) / grid.gw;
    const fieldReach = feat && Object.values(feat).some((v) => v) ? undefined : Math.ceil(p.bevel / gridCell) + 64;
    let occ: ImageValue | null = null;
    let fld: ImageValue;
    if (fieldReach !== undefined && !blocky && !lathe) {
      fld = signedFieldOfImage(ctx.gpu, img, grid, threshold, fieldReach);
    } else {
      occ = occupancy(ctx.gpu, img, grid, { threshold, fromBrightness: false, nearest: blocky });
      if (lathe) {
        const prof = profileMask(ctx.gpu, occ);
        ctx.gpu.recycle(occ);
        occ = prof;
      }
      fld = signedField(ctx.gpu, occ, !blocky, lathe ? undefined : fieldReach);
    }

    // --- the rim of a cut-out takes its depth from further inside (Edge depth) -------------------------------------------
    const dedge = reliefOn ? bakeEdgeDepth(ctx.gpu, img, dep!, p.edgeDepth, threshold) : null;

    // --- depth sheets (Depth jumps: Cut) --------------------------------------------------------------------------------
    let dsheet: ImageValue | null = null;
    let dcut: ImageValue | null = null;
    let cutCell = 0;
    if (cut) {
      // The silhouette grid, but an automatic one stops at CUT_GRID_CAP: the lines are smooth between cells, and the bake runs every frame.
      const cg = p.resolution >= 1 || ctx.inputIsLive('image') || ctx.inputIsLive('depthMap') ? silhouetteGrid(img, p.resolution, ctx.inputIsLive('image') || ctx.inputIsLive('depthMap')) : gridFor(img, 0, CUT_GRID_CAP);
      dsheet = bakeSheets(ctx.gpu, dep!, cg, p.jumpSize, dedge);
      dcut = bakeCutDistance(ctx.gpu, dsheet, blocky);
      cutCell = (2 * (img.width / Math.max(img.width, img.height))) / cg.gw;
    }

    // --- depth window (Depth jumps: Join) -------------------------------------------------------------------------------
    const join = reliefOn && !cut;
    let jwin: ImageValue | null = null;
    let joinCell = 0;
    let joinR = 0;
    if (join) {
      const jg = gridFor({ width: img.width, height: img.height }, 0, JOIN_GRID_CAP);
      joinR = Math.min(16, Math.max(2, Math.round(Math.max(jg.gw, jg.gh) / 16)));
      jwin = bakeDepthWindow(ctx.gpu, dep!, jg, joinR, dedge);
      joinCell = (2 * (img.width / Math.max(img.width, img.height))) / jg.gw;
    }

    // --- transform / camera / light ----------------------------------------------------------------
    const R = spunRotation(p, isSpinning(p) ? spinPhase(ctx.time, p) : 0);
    const phase = deformAnimated(p) ? deformPhase(ctx.time, p) : 0;
    const cam = resolveCamera(p, ctx.in.camera, size.width, size.height);
    const long = Math.max(img.width, img.height);
    const hx = img.width / long;
    const hy = img.height / long;
    const halfD = lathe ? hx : p.depth / 2;
    const reach = (reliefOn ? Math.abs(p.relief) : 0) + p.bevel + deformGrow(p);
    const objScale = Math.max(0.001, p.objectScale);
    const stepScale = Math.min(0.9, deformStepScale(p) / (1 + (cut ? Math.abs(p.relief) * 2.5 : 0)) * (blocky ? 1 : 0.95));
    const cellW = (2 * hx) / grid.gw;

    const sample = blocky ? 'smpNearest' : 'smp';
    const code = build3dShader({
      shadows: p.shadows,
      refine: join,
      shade: mat
        ? `${materialWgsl(mat)}
fn shadeSurf(base: vec3f, n: vec3f, rd: vec3f, ao: f32, sh: f32, p: vec3f) -> vec4f {
  let pl = toLocal(p);
  let nl = vec3f(dot(u.t0, n), dot(u.t1, n), dot(u.t2, n));
  return matShade(base, n, rd, ao, sh, pl, nl, gScr);
}`
        : undefined,
      map: /* wgsl */ `
${SDF2D_WGSL(blocky)}
${feat && Object.values(feat).some((v) => v) ? deformWgsl(feat) : 'fn dfPoint(p: vec3f) -> vec3f { return p; }\nfn dfDist(p0: vec3f, p1: vec3f, d: f32) -> f32 { return d; }'}${cut ? CUT_WGSL(blocky, deformed) : join ? JOIN_WGSL : ''}
fn toLocal(pw: vec3f) -> vec3f {
  let q = pw - u.objPos;
  return vec3f(dot(u.t0, q), dot(u.t1, q), dot(u.t2, q)) / u.objScale;
}
fn mapL(p0: vec3f) -> f32 {
  let p1 = dfPoint(p0);
  ${
    lathe
      ? `let rho = length(p1.xz);
  let pc = vec2f(0.5 + rho / (2.0 * u.half.x), 0.5 - p1.y / (2.0 * u.half.y)) * u.grid;
  var d = sd2(pc) * u.cellW;`
      : `let pc = vec2f(p1.x / (2.0 * u.half.x) + 0.5, 0.5 - p1.y / (2.0 * u.half.y)) * u.grid;
  let d2 = sd2(pc) * u.cellW;
  var zf = u.halfD;
  var zbk = u.halfD;
  ${
    cut
      ? `let ruv = clamp(pc / u.grid, vec2f(0.0), vec2f(1.0));
  let sh = cutSheet(ruv);
  zf += u.relief * sh.own;
  zbk += u.relief * select(-sh.own, sh.raw, u.reliefBoth > 0.5);`
      : reliefOn
      ? `let ruv = clamp(pc / u.grid, vec2f(0.0), vec2f(1.0));
  ${dedge ? 'let e = textureSampleLevel(dedge, smp, ruv, 0.0);\n  let lum = luma(textureSampleLevel(dep, smp, ruv, 0.0).rgb) * (1.0 - e.g) + e.r;' : 'let lum = luma(textureSampleLevel(dep, smp, ruv, 0.0).rgb);'}
  zf += u.relief * lum;
  zbk += u.relief * lum * u.reliefBoth;`
      : ''
  }
  ${
    cut
      ? 'let dz = cutDz(p0, p1, ruv, sh, max(-p1.z - zf, p1.z - zbk));'
      : join
        ? 'var dz = max(-p1.z - zf, p1.z - zbk);\n  if (gMarch && dz > 0.0) { dz = joinDz(p1.z, ruv, dz); }'
        : 'let dz = max(-p1.z - zf, p1.z - zbk);'
  }
  let w = vec2f(d2 + u.bevel, dz + u.bevel);
  var d = min(max(w.x, w.y), 0.0) + length(max(w, vec2f(0.0))) - u.bevel;`
  }
  return dfDist(p0, p1, d);
}
fn map(pw: vec3f) -> f32 { return mapL(toLocal(pw)) * u.objScale; }
`,
      bounds: /* wgsl */ `
${BOX_BOUNDS_WGSL}
fn bounds(ro: vec3f, rd: vec3f) -> vec2f {
  let q = ro - u.objPos;
  let rl = vec3f(dot(u.t0, q), dot(u.t1, q), dot(u.t2, q)) / u.objScale;
  let dl = vec3f(dot(u.t0, rd), dot(u.t1, rd), dot(u.t2, rd));${cut ? '\n  cutRay(rl, dl);' : ''}
  return boxSpan(rl, dl, u.bbox) * u.objScale;
}`,
      surf: /* wgsl */ `
fn pic(uv: vec2f) -> vec4f {
  let c = textureSampleLevel(img, ${sample}, uv, 0.0);
  return unpremul(c);
}
fn picOr(uv: vec2f, fallback: vec3f) -> vec3f {
  let c = pic(uv);
  return select(fallback, c.rgb, c.a > 0.02);
}
fn surf(pw: vec3f, nw: vec3f, rd: vec3f) -> vec3f {
  let pl = dfPoint(toLocal(pw));${cut ? '\n  cutOnRay = false; // normals are done: ambient occlusion and shadows follow' : ''}
  let nl = vec3f(dot(u.t0, nw), dot(u.t1, nw), dot(u.t2, nw));
  ${
    lathe
      ? `let rho = length(pl.xz);
  let dirR = select(vec2f(1.0, 0.0), pl.xz / max(rho, 1e-6), rho > 1e-6);
  let nm = vec2f(dot(nl.xz, dirR), nl.y);
  let inset = max(u.cellW * ${blocky ? '0.5' : '0.75'}, u.minInset);
  let pin = vec2f(rho, pl.y) - normalize(nm + vec2f(1e-6)) * inset;
  let uvm = vec2f(0.5 + pin.x / (2.0 * u.half.x), 0.5 - pin.y / (2.0 * u.half.y));
  var col = picOr(uvm, u.sideCol.rgb);
  ${
    sideImg
      ? `col = textureSampleLevel(side, smp, vec2f(fract(atan2(pl.z, pl.x) / TAU), clamp(0.5 - pl.y / (2.0 * u.half.y), 0.0, 1.0)), 0.0).rgb;`
      : p.sides === 'colour'
        ? 'col = u.sideCol.rgb;'
        : p.sides === 'darkened'
          ? 'col = col * u.darken;'
          : ''
  }
  return col;`
      : `let uv = vec2f(pl.x / (2.0 * u.half.x) + 0.5, 0.5 - pl.y / (2.0 * u.half.y));
  let isFront = nl.z < 0.0;
  var face = picOr(uv, u.sideCol.rgb);
  if (!isFront) {
    ${
      backImg
        ? 'face = textureSampleLevel(back, smp, vec2f(1.0 - uv.x, uv.y), 0.0).rgb;'
        : p.backFace === 'colour'
          ? 'face = u.backCol.rgb;'
          : p.backFace === 'mirrored'
            ? 'face = picOr(vec2f(1.0 - uv.x, uv.y), u.sideCol.rgb);'
            : ''
    }
  }
  ${
    cut
      ? `var inset = max(u.cellW * ${blocky ? '0.5' : '0.75'}, u.minInset);
  // the wall of a cut sheet takes its own piece's pixels: go past the soft edge, away from the other piece
  if (textureSampleLevel(dcut, smp, clamp(uv, vec2f(0.0), vec2f(1.0)), 0.0).r < 2.5) { inset = max(inset, u.cutCell * 1.75); }`
      : `let inset = max(u.cellW * ${blocky ? '0.5' : '0.75'}, u.minInset);`
  }
  let dirW = normalize(nl.xy + vec2f(1e-6));
  let pin = pl.xy - dirW * inset;
  let uvw = vec2f(pin.x / (2.0 * u.half.x) + 0.5, 0.5 - pin.y / (2.0 * u.half.y));
  var wall = picOr(uvw, u.sideCol.rgb);
  ${
    sideImg
      ? 'wall = textureSampleLevel(side, smp, vec2f(fract(atan2(pl.y, pl.x) / TAU), clamp(pl.z / max(2.0 * u.halfD, 1e-4) + 0.5, 0.0, 1.0)), 0.0).rgb;'
      : p.sides === 'colour'
        ? 'wall = u.sideCol.rgb;'
        : p.sides === 'darkened'
          ? 'wall = wall * u.darken;'
          : ''
  }
  let wallness = 1.0 - smoothstep(0.55, 0.9, abs(nl.z));
  return mix(face, wall, wallness);`
  }
}`,
    });

    const uniforms = {
      ...cameraUniforms(cam, size.width, size.height),
      ...marchUniforms({ light: lightVector(p), p, quality: p.quality, stepScale, nEps: blocky ? 0 : cellW * 0.7 * objScale }),
      ...deformUniforms(p, phase),
      objPos: [p.posX, p.posY, p.posZ],
      objScale,
      t0: [R[0], R[3], R[6]],
      t1: [R[1], R[4], R[7]],
      t2: [R[2], R[5], R[8]],
      grid: [grid.gw, grid.gh],
      cellW,
      minInset: blocky ? 0 : 5 / long,
      half: [hx, hy],
      halfD,
      bbox: [hx, hy, halfD + reach + 0.02],
      bevel: p.bevel,
      relief: p.relief,
      reliefBoth: p.reliefBothSides ? 1 : 0,
      darken: p.darken,
      sideCol: rgba(p.sideColor),
      backCol: rgba(p.backColor),
      ...(cut ? { cutCell, ...(blocky ? { jump: p.jumpSize } : {}) } : {}),
      ...(join ? { joinStep: 4 * joinCell, joinReach: joinCell * (joinR - 1) } : {}),
      ...(mat ? materialUniforms(mat) : {}),
    };
    const out = run3d(ctx.gpu, {
      label: `image-to-3d ${lathe ? 'lathe' : 'extrude'} ${blocky ? 'blocky' : 'smooth'} ${reliefOn ? (cut ? 'relief cut' : 'relief') : ''} ${deformKey(feat)} ${materialKey(mat)}`,
      wgsl: code,
      uniforms,
      textures: { img, fld, occ: blocky ? occ : null, dep: reliefOn && !cut ? dep : null, dedge: join ? dedge : null, dsheet, dcut, jwin, side: sideImg, back: backImg, dmap: feat.map ? dmap : null, ...(mat ? materialTextures(mat) : {}) },
      size,
      quality: p.quality,
      wantDepth: ctx.wants('depth'),
    });
    ctx.gpu.recycle(fld);
    if (occ) ctx.gpu.recycle(occ);
    if (dsheet) ctx.gpu.recycle(dsheet);
    if (dcut) ctx.gpu.recycle(dcut);
    if (jwin) ctx.gpu.recycle(jwin);

    // --- 3D Model output: the same object as a real mesh, placed exactly as the picture above places it --------------
    let model: ModelValue | null = null;
    if (ctx.wants('model')) {
      const mg = meshGrid(img, p.resolution);
      const key = [
        ctx.nodeId, ctx.inputSignature('image'), ctx.inputVaries('image') ? ctx.time.frame : 0, mg.gw, mg.gh, threshold, blocky ? 1 : 0, p.mode,
        p.depth, p.sides, p.darken, p.backFace, ctx.inputSignature('side'), ctx.inputSignature('back'), JSON.stringify([p.sideColor, p.backColor]),
        ctx.item.index,
        ...(cut ? [ctx.inputSignature('depthMap'), ctx.inputVaries('depthMap') ? ctx.time.frame : 0, p.relief, p.reliefBothSides ? 1 : 0, p.jumpSize, p.edgeDepth] : []),
      ].join('|');
      const live = [img, sideImg, backImg, ...(cut ? [dep!] : [])].map((i) => i?.texture ?? null);
      let hit = MESH_CACHE.get(key);
      if (!hit || hit.tex.some((t, i) => t !== live[i])) {
        let coverage = hit?.coverage;
        let sheets = hit?.sheets;
        if (cut && !sheets) {
          const read = await readCoverageAndSheets(ctx.gpu, img, dep!, mg, blocky, p.jumpSize, dedge);
          coverage = read.coverage;
          sheets = read;
        }
        coverage ??= await readCoverage(ctx.gpu, img, mg, blocky);
        const mesh = buildImageMesh({
          coverage, gw: mg.gw, gh: mg.gh, hx, hy, threshold, mode: p.mode, blocky, depth: p.depth,
          sides: p.sides, sideColor: p.sideColor, darken: p.darken, backFace: p.backFace, backColor: p.backColor,
          picture: img, side: p.sides === 'image' ? ctx.in.side ?? null : null, back: lathe ? null : ctx.in.back ?? null,
          sheets: sheets ? { depth: sheets.depth, raw: sheets.raw, relief: p.relief, reliefBoth: p.reliefBothSides, jump: p.jumpSize } : undefined,
        });
        hit = { coverage, sheets, gw: mg.gw, gh: mg.gh, mesh, tex: live };
        MESH_CACHE.delete(key);
        MESH_CACHE.set(key, hit);
        while (MESH_CACHE.size > MESH_CACHE_MAX) MESH_CACHE.delete(MESH_CACHE.keys().next().value as string);
      }
      model = modelValue(hit.mesh.triangleCount ? [{ ...modelPart(hit.mesh, { ...p, autoFit: false, objectScale: objScale, colorMode: 'model', shading: 'smooth', baseColor: [1, 1, 1, 1] }, ctx.time, mat), name: 'Picture' }] : []);
    }
    if (dedge) ctx.gpu.recycle(dedge);
    return { image: out.image, depth: out.depth, model };
  },
});
