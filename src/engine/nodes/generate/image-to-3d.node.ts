import { defineNode } from '../../define';
import { spunRotation, rgba, rotationZYX } from '../../lib/gen-common';
import { BOX_BOUNDS_WGSL, build3dShader, cameraUniforms, checkFrame, isSpinning, LIGHT_PARAMS, lightVector, marchUniforms, QUALITY_PARAM, resolveCamera, run3d, SHADE_PARAMS, XFORM_PARAMS, type LightP, type XformP } from '../../lib/gen-3d';
import { DEFORM_PARAMS, deformAnimated, deformFeatures, deformGrow, deformKey, deformStepScale, deformUniforms, deformWgsl, type DeformP } from '../../lib/gen-deform';
import { gridFor, occupancy, profileMask, SDF2D_WGSL, signedField, signedFieldOfImage } from '../../lib/gen-sdf2d';
import { materialKey, materialTextures, materialUniforms, materialWgsl } from '../../lib/gen-material';
import { buildImageMesh, meshGrid, readCoverage } from '../../lib/image-mesh';
import { modelPart, modelValue } from '../../lib/model-value';
import type { ParsedModel } from '../../lib/gen-model';
import type { ColorValue, ImageValue, ModelValue } from '../../types';

/**
 * The mesh behind the 3D Model output. The engine already keeps the node's result until something changes; this keeps the small
 * coverage grid (one readback) and the mesh across frames that only turn the object (Rotate / Spin / Move), so a spinning object in a
 * 3D Scene is not rebuilt every frame. A video picture changes every frame, so its key includes the frame.
 */
const MESH_CACHE = new Map<string, { coverage: Float32Array; gw: number; gh: number; mesh: ParsedModel; tex: unknown[] }>();
const MESH_CACHE_MAX = 12;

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
  rim: number;
  ao: number;
  shadows: boolean;
  quality: string;
}

export default defineNode({
  id: 'image-to-3d',
  title: 'Image to 3D',
  category: 'generate',
  description:
    'Turns a picture into a solid object: the picture is its front (and back) face, transparent pixels are holes and it has thickness. Pixel-art sprites become chunky voxel-like objects, logos get colored walls. Mix in a depth map for relief, or spin the silhouette around a vertical axis (Lathe) for a vase or bottle from a drawing. Works on animated and video input every frame; use the Camera node and the depth output for compositing. The 3D Model output puts the object in a 3D Scene together with other 3D models.',
  guide: {
    does: 'Turns a picture into a solid object: the picture is its front (and back) face, transparent pixels are holes and it has thickness.',
    steps: [
      'Wire a picture into Picture.',
      'You can also wire a picture into Side image and a picture into Back image (optional).',
      'Change Mode, Thickness and Relief in the panel until it looks right. Thickness: Scene units. The picture’s longer side is 2 units.',
      'Its Image output is the finished picture of the object. To put it in a 3D Scene with other 3D objects, press Put in a 3D Scene (one tap), or wire its 3D Model output into a 3D Scene.',
      'The 3D Model output keeps the thickness, the walls, the back face, the move, scale, rotate and spin. It leaves out Bevel, Relief from a Depth map, the Displace map and the Deform effects: those only show in the Image output.',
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
    resolution: { advanced: true, type: 'number', default: 0, min: 0, max: 1024, step: 1, integer: true, softMax: 512, label: 'Silhouette grid', group: 'Solid', hint: '0 = automatic: follows the art grid of a pixelated picture, otherwise up to 1024 cells on the long side (about 2 picture pixels per cell on a 1920 wide canvas), so thin lettering keeps its shape.' },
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
    const blocky = p.silhouette === 'blocky' || (p.silhouette === 'auto' && (img.cell ?? 1) > 1.001);

    // --- silhouette field (cached by the engine with the node result) ---------------------------------
    const grid = gridFor(img, p.resolution);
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

    // --- transform / camera / light ----------------------------------------------------------------
    const phase = isSpinning(p) || deformAnimated(p) ? ctx.time.phase : 0;
    const R = spunRotation(p, phase);
    const cam = resolveCamera(p, ctx.in.camera, size.width, size.height);
    const long = Math.max(img.width, img.height);
    const hx = img.width / long;
    const hy = img.height / long;
    const halfD = lathe ? hx : p.depth / 2;
    const reach = (reliefOn ? Math.abs(p.relief) : 0) + p.bevel + deformGrow(p);
    const objScale = Math.max(0.001, p.objectScale);
    const stepScale = Math.min(0.9, deformStepScale(p) / (1 + (reliefOn ? Math.abs(p.relief) * 2.5 : 0)) * (blocky ? 1 : 0.95));
    const cellW = (2 * hx) / grid.gw;

    const sample = blocky ? 'smpNearest' : 'smp';
    const code = build3dShader({
      shadows: p.shadows,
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
${feat && Object.values(feat).some((v) => v) ? deformWgsl(feat) : 'fn dfPoint(p: vec3f) -> vec3f { return p; }\nfn dfDist(p0: vec3f, p1: vec3f, d: f32) -> f32 { return d; }'}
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
    reliefOn
      ? `let ruv = clamp(pc / u.grid, vec2f(0.0), vec2f(1.0));
  let lum = luma(textureSampleLevel(dep, smp, ruv, 0.0).rgb);
  zf += u.relief * lum;
  zbk += u.relief * lum * u.reliefBoth;`
      : ''
  }
  let dz = max(-p1.z - zf, p1.z - zbk);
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
  let dl = vec3f(dot(u.t0, rd), dot(u.t1, rd), dot(u.t2, rd));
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
  let pl = dfPoint(toLocal(pw));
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
  let inset = max(u.cellW * ${blocky ? '0.5' : '0.75'}, u.minInset);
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
      ...(mat ? materialUniforms(mat) : {}),
    };
    const out = run3d(ctx.gpu, {
      label: `image-to-3d ${lathe ? 'lathe' : 'extrude'} ${blocky ? 'blocky' : 'smooth'} ${reliefOn ? 'relief' : ''} ${deformKey(feat)} ${materialKey(mat)}`,
      wgsl: code,
      uniforms,
      textures: { img, fld, occ: blocky ? occ : null, dep: reliefOn ? dep : null, side: sideImg, back: backImg, dmap: feat.map ? dmap : null, ...(mat ? materialTextures(mat) : {}) },
      size,
      quality: p.quality,
      wantDepth: ctx.wants('depth'),
    });
    ctx.gpu.recycle(fld);
    if (occ) ctx.gpu.recycle(occ);

    // --- 3D Model output: the same object as a real mesh, placed exactly as the picture above places it --------------
    let model: ModelValue | null = null;
    if (ctx.wants('model')) {
      const mg = meshGrid(img, p.resolution);
      const key = [
        ctx.nodeId, ctx.inputSignature('image'), ctx.inputVaries('image') ? ctx.time.frame : 0, mg.gw, mg.gh, threshold, blocky ? 1 : 0, p.mode,
        p.depth, p.sides, p.darken, p.backFace, ctx.inputSignature('side'), ctx.inputSignature('back'), JSON.stringify([p.sideColor, p.backColor]),
        ctx.item.index,
      ].join('|');
      const live = [img, sideImg, backImg].map((i) => i?.texture ?? null);
      let hit = MESH_CACHE.get(key);
      if (!hit || hit.tex.some((t, i) => t !== live[i])) {
        const coverage = hit?.coverage ?? (await readCoverage(ctx.gpu, img, mg, blocky));
        const mesh = buildImageMesh({
          coverage, gw: mg.gw, gh: mg.gh, hx, hy, threshold, mode: p.mode, blocky, depth: p.depth,
          sides: p.sides, sideColor: p.sideColor, darken: p.darken, backFace: p.backFace, backColor: p.backColor,
          picture: img, side: p.sides === 'image' ? ctx.in.side ?? null : null, back: lathe ? null : ctx.in.back ?? null,
        });
        hit = { coverage, gw: mg.gw, gh: mg.gh, mesh, tex: live };
        MESH_CACHE.delete(key);
        MESH_CACHE.set(key, hit);
        while (MESH_CACHE.size > MESH_CACHE_MAX) MESH_CACHE.delete(MESH_CACHE.keys().next().value as string);
      }
      model = modelValue(hit.mesh.triangleCount ? [modelPart(hit.mesh, { ...p, autoFit: false, objectScale: objScale, colorMode: 'model', shading: 'smooth', baseColor: [1, 1, 1, 1] }, ctx.time, mat)] : []);
    }
    return { image: out.image, depth: out.depth, model };
  },
});
