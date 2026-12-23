import { defineNode } from '../../define';
import { cameraBasis, PROJECTION_ID, simpleCamera } from '../../lib/gen-camera';
import { applyCameraLight, GROUND_PARAMS, GROUND_WGSL, groundOn, groundUniforms, LIGHT_FROM_CAMERA_PARAM, PIVOT_PARAMS, pivotedPos, RAY_WGSL, STRETCH_PARAMS, stretchOf } from '../../lib/gen-3d';
import { withPictureColor, materialKey, materialShadowFactor, materialTextures, materialUniforms, materialWgsl } from '../../lib/gen-material';
import { DEFORM_PARAMS, deformAnimated, deformFeatures, deformGrow, deformUniforms, deformWgsl, deformStepScale, deformAny, type DeformP, deformPhase } from '../../lib/gen-deform';
import { SPIN_AROUND_PARAM, spunRotation, rgba, rotationZYX, spinPhase } from '../../lib/gen-common';
import { loadParsedModel, modelFilesSummary, modelNameSuffix, renderModel, renderModelParts } from '../../lib/model-render';
import { modelPart, modelValue } from '../../lib/model-value';
import { splitParts } from '../../lib/model-split';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { sdfMove, sdfShape, sdfValue } from '../../lib/sdf-scene';
import { waterObjectUniforms, WATER_OBJECT_WGSL } from '../../lib/gen-water-object';
import type { CameraValue, ImageValue, ModelPart, NodeGpu, SdfShapeKind, Vec3 } from '../../types';

/** The primitive as a solid for 3D Boolean: its shape kind and half sizes in the conventions of lib/sdf-prims.ts, matching mapObj below. */
const SOLIDS: Record<string, { kind: SdfShapeKind; size: Vec3 }> = {
  cube: { kind: 'box', size: [0.55, 0.55, 0.55] },
  sphere: { kind: 'sphere', size: [0.95, 0, 0] },
  cylinder: { kind: 'cylinder', size: [0.7, 0.7, 0] },
  cone: { kind: 'cone', size: [0.8, 0.8, 0] },
  torus: { kind: 'torus', size: [0.68, 0.28, 0] },
  pyramid: { kind: 'pyramid', size: [1, 0, 0] },
  capsule: { kind: 'capsule', size: [0.5, 0.45, 0] },
  octahedron: { kind: 'octa', size: [1, 0, 0] },
  plane: { kind: 'box', size: [0.95, 0.004, 0.95] },
};

/**
 * Support function of each primitive in its own frame (the furthest it reaches along a direction), for the lowest point of the rotated
 * object: where the ground shadow's floor sits. Bevel only rounds the corners a little, so it is ignored (the floor ends up at most a
 * hair under the object).
 */
export function supportOf(shape: string, d: readonly number[], bevel: number): number {
  const [x, y, z] = [Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2])];
  const h = Math.hypot(d[0], d[2]);
  switch (shape) {
    case 'cube': {
      const r = Math.min(bevel, 0.55);
      return (0.55 - r) * (x + y + z) + r;
    }
    case 'sphere': return 0.95;
    case 'cylinder': return 0.7 * h + 0.7 * y;
    case 'cone': return Math.max(0.8 * d[1], -0.8 * d[1] + 0.8 * h);
    case 'torus': return 0.68 * h + 0.28;
    case 'pyramid': return Math.max(0.65 * d[1], -0.55 * d[1] + 0.6 * (x + z));
    case 'capsule': return 0.45 * y + 0.5;
    case 'plane': return 0.95 * (x + z) + 0.004 * y;
    default: return Math.max(x, y, z);
  }
}

/** A catcher object is not drawn by itself: its own picture is empty (only a 3D Scene shows what it catches). */
function clearedImage(ctx: { gpu: NodeGpu }, size: { width: number; height: number; unit?: number }): ImageValue {
  return ctx.gpu.pass({ label: 'object-3d catcher', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' });
}
/** Mark the part as a catcher when the switch is on. */
const catchIf = (p: { catcher?: boolean }, part: ModelPart): ModelPart => (p.catcher ? { ...part, catcher: true } : part);

const SHAPES = { cube: 0, sphere: 1, cylinder: 2, cone: 3, torus: 4, pyramid: 5, capsule: 6, octahedron: 7, plane: 8 } as const;

export default defineNode({
  id: 'object-3d',
  // the basic set: what, color, and ONE dot each for Position, Rotation and Size (the Position and Rotation dots take a whole vector wire)
  defaultPins: ['shape', 'baseColor', 'pos@xyz', 'rot@xyz', 'objectScale'],
  compactBundles: true,
  title: '3D Object',
  category: 'generate',
  description:
    'A lit 3D object that can spin in a perfect loop: a primitive (cube, sphere, cylinder, cone, torus, pyramid, capsule, octahedron, plane) or your own model (choose "Custom model…" in Shape, then add a .glb, .gltf or .obj file). Transparent background.',
  guide: {
    does: 'A lit 3D object with a transparent background. A camera only affects the objects wired to it, and you can use several cameras.',
    steps: [
      'Pick a shape (or your own model) and set its size and turn.',
      'To make a 3D thing sit in your footage, turn on Catch shadows (it catches light and shadows) on a Plane lying on the ground and put it in the same 3D Scene: the plane stays invisible and only shows the shadows and fire light that fall on it.',
      'To see it in your room, press Show in AR in its Camera section, then Start AR (Android Chrome) and tap the floor. To float it on water, press Put in water. To cut a hole, press Cut with another shape.',
      'To put it in one scene with other models (they hide behind each other correctly), press Put in a 3D Scene. The 3D Model output carries the real shape; Edge bevel is not part of it.',
    ],
    seeAlso: ['world-ar', 'camera', 'physics', 'boolean-3d', 'transform-3d'],
  },
  keywords: ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'donut', 'pyramid', 'capsule', 'octahedron', 'plane', 'floor', 'ground', 'quad', 'card', '3d', 'model', 'spin', 'rotate', 'raymarch', 'cel', 'toon', 'glb', 'gltf', 'obj', 'mesh', 'import', 'upload', 'custom', 'wavefront', 'low poly', 'displace 3d', 'morph', 'melt', 'wobble', 'deform', 'twist', 'bend', 'explode', 'depth', 'material'],
  inputs: { size: { type: 'image', label: 'Size from' }, camera: { type: 'camera', label: 'Camera' }, displaceMap: { type: 'image', label: 'Displace map' }, material: { type: 'material', label: 'Material' }, water: { type: 'water', label: 'Water', visibleIf: () => false } },
  outputs: { image: { type: 'image', label: 'Image' }, depth: { type: 'image', label: 'Depth' }, solid: { type: 'sdf', label: 'Solid' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['depth', 'solid', 'model'],
  skippableOutputs: ['image'],
  params: {
    shape: {
      type: 'enum',
      default: 'cube',
      label: 'Shape',
      options: [
        { value: 'cube', label: 'Cube' },
        { value: 'sphere', label: 'Sphere' },
        { value: 'cylinder', label: 'Cylinder' },
        { value: 'cone', label: 'Cone' },
        { value: 'torus', label: 'Torus' },
        { value: 'pyramid', label: 'Pyramid' },
        { value: 'capsule', label: 'Capsule' },
        { value: 'octahedron', label: 'Octahedron' },
        { value: 'plane', label: 'Plane' },
        { value: 'custom', label: 'Custom model…' },
      ],
    },
    model: {
      type: 'assets',
      default: [],
      accept: 'model',
      label: '3D model',
      hint: 'A .glb, .gltf or .obj file (up to 2 million triangles; not Draco/meshopt-compressed, not multi-file .gltf). With several files, each batch item uses its own.',
      visibleIf: (p) => p.shape === 'custom',
    },
    baseColor: { type: 'color', default: [0.35, 0.6, 0.95, 1], label: 'Color', perPixel: true, hint: 'Wire a picture to wrap it around the object like a Material color map (the object\'s own UVs, otherwise projected from three sides). A Material that has its own Color map wins.', visibleIf: (p) => p.shape !== 'custom' || p.colorMode !== 'model' },
    // absent = off: a project saved before this setting keeps its one part, so its Part numbers stay as they were
    splitParts: { advanced: true, type: 'bool', default: true, absent: false, label: 'Split into parts', group: 'Custom model', hint: 'Keeps the named objects of the file as separate parts, so a 3D Scene lists them and you can pop one out. Off: the whole file is one part.', visibleIf: (p) => p.shape === 'custom' },
    colorMode: { advanced: true,
      type: 'enum',
      default: 'model',
      label: 'Model color',
      group: 'Custom model',
      visibleIf: (p) => p.shape === 'custom',
      options: [
        { value: 'model', label: 'As in the file' },
        { value: 'tint', label: 'Tint file colors' },
        { value: 'override', label: 'One flat color' },
      ],
    },
    autoFit: { advanced: true, type: 'bool', default: true, label: 'Fit to view', group: 'Custom model', hint: 'Center the model and scale it to fill the same space as the primitives.', visibleIf: (p) => p.shape === 'custom' },
    shading: { advanced: true,
      type: 'enum',
      default: 'smooth',
      label: 'Model shading',
      group: 'Custom model',
      visibleIf: (p) => p.shape === 'custom',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'flat', label: 'Flat' },
        { value: 'unlit', label: 'Unlit' },
      ],
    },
    nearestTexture: { advanced: true, type: 'bool', default: false, label: 'Crisp texture', group: 'Custom model', hint: 'Nearest-neighbor texture sampling, for pixel-art textures.', visibleIf: (p) => p.shape === 'custom' },
    backFaces: { advanced: true, type: 'bool', default: false, label: 'Show back faces', group: 'Custom model', hint: 'Draw both sides of every triangle, not only the ones the file marks double-sided.', visibleIf: (p) => p.shape === 'custom' },
    wireframe: { advanced: true, type: 'bool', default: false, label: 'Wireframe overlay', group: 'Custom model', hint: 'Limited to 300,000 triangles.', visibleIf: (p) => p.shape === 'custom' },
    wireColor: { advanced: true, type: 'color', default: [0, 0, 0, 0.6], label: 'Wireframe color', group: 'Custom model', visibleIf: (p) => p.shape === 'custom' && p.wireframe === true },
    posX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Position X', group: 'Object', hint: 'Scene units (the object is about 2 wide). Wire a number here to move it.' },
    posY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Position Y', hint: 'Up is positive.', group: 'Object' },
    posZ: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Position Z', hint: 'Away from the camera is positive.', group: 'Object' },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', advanced: true, group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', hint: 'Position in the frame (built-in camera only).', advanced: true, group: 'Built-in camera' },
    scale: { type: 'number', default: 0.6, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', advanced: true, group: 'Built-in camera', hint: 'Fraction of the frame’s shorter side. Ignored when a Camera is wired in.' },
    cameraType: {
      type: 'enum',
      default: 'perspective',
      label: 'Built-in camera',
      advanced: true, group: 'Built-in camera',
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'orthographic', label: 'Orthographic' },
      ],
    },
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', advanced: true, group: 'Built-in camera', hint: 'Higher = camera closer, stronger perspective.', visibleIf: (p) => p.cameraType === 'perspective' },
    rotX: { type: 'number', default: 25, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotation X', hint: 'Tilt.', group: 'Rotation' },
    rotY: { type: 'number', default: 35, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotation Y', hint: 'Turn.', group: 'Rotation' },
    rotZ: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotation Z', hint: 'Roll.', group: 'Rotation' },
    objectScale: { type: 'number', default: 1, min: 0.01, max: 500, softMax: 20, step: 0.01, scrubSpan: 4, label: 'Size', group: 'Object', hint: 'How big the object is: 1 is the normal size, 2 is twice as big.' },
    ...STRETCH_PARAMS,
    spinX: { advanced: true, type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin X', group: 'Rotation', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinY: { advanced: true, type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin Y', group: 'Rotation', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinZ: { advanced: true, type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin Z', group: 'Rotation', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinAround: { ...SPIN_AROUND_PARAM, advanced: true },
    ...PIVOT_PARAMS,
    catcher: { type: 'bool', default: false, label: 'Catch shadows', group: 'Object', hint: 'Catch light and shadows: the object is not drawn. Instead, shadows from other objects and light from fire in the same 3D Scene fall on it, as a darker or brighter layer over your footage. Use it on a Plane laid on the ground.' },
    bevel: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Edge bevel', group: 'Object', hint: '0 = perfectly sharp edges and corners. About 0.07 gives the slightly soft edge older versions had; 1 rounds the shape right off. Applies to cube, cylinder, cone, pyramid and octahedron.', visibleIf: (p) => p.shape !== 'custom' },
    lightAzimuth: { type: 'number', default: -35, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light azimuth', hint: 'Left to right.', advanced: true, group: 'Lighting' },
    lightElevation: { type: 'number', default: 40, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', advanced: true, group: 'Lighting' },
    ambient: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient light', advanced: true, group: 'Lighting' },
    specular: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Shininess', advanced: true, group: 'Lighting' },
    gloss: { type: 'number', default: 32, min: 2, max: 256, step: 1, label: 'Highlight focus', advanced: true, group: 'Lighting' },
    cel: { type: 'bool', default: false, label: 'Cel shading', advanced: true, group: 'Lighting', hint: 'Posterises the light into a few flat bands. Great for pixel art.' },
    celSteps: { type: 'number', default: 3, min: 2, max: 8, step: 1, integer: true, label: 'Shading bands', advanced: true, group: 'Lighting', visibleIf: (p) => p.cel === true },
    ...LIGHT_FROM_CAMERA_PARAM,
    ...GROUND_PARAMS,
    ...DEFORM_PARAMS,
  },
  titleSuffix: (p, { assetName }) => (p.shape === 'custom' ? modelNameSuffix(p.model, assetName) : String(p.shape).replace(/^./, (c) => c.toUpperCase())),
  summary: (p) => `${p.catcher ? 'catches light and shadows (not drawn) · ' : ''}${p.shape === 'custom' ? modelFilesSummary(p) : p.shape} · ${p.cameraType}${p.cel ? ` · ${p.celSteps}-band cel` : ''}${p.spinX || p.spinY || p.spinZ ? ' · spinning' : ''}`,
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const size = ctx.in.size ?? ctx.canvas;
    const pic = p.shape === 'custom' && p.colorMode === 'model' ? null : ctx.colorMaps?.baseColor;
    const mat = withPictureColor(ctx.in.material, pic);
    if (mat?.maps.relief && ctx.wants('image')) ctx.note('Displacement shows in a 3D Scene. This picture does not move the surface.');
    const dp = p as unknown as DeformP;
    const feat = deformFeatures(dp, !!ctx.in.displaceMap);
    const hasDf = deformAny(feat);
    if (p.shape === 'custom') {
      // Same renderer as the legacy 3D Model node (lib/model-render.ts): imported mesh, same camera and lighting params.
      // Deform runs in its vertex shader. The depth output is not produced for custom models (rasterised, no ray distance).
      // A wired Material is applied in the rasteriser's fragment stage (the model's own UVs when it has them, triplanar otherwise).
      let model = null;
      // a layered material (worn edges, dirt) is drawn from the model part, which the single-model draw cannot do
      const layered = !!mat?.layers && !hasDf && !p.catcher && ctx.wants('image');
      if (ctx.wants('model') || layered) {
        // The loaded file, placed exactly as the picture places it (Fit to view, Move, scale, rotation, spin, pivot).
        const file = p.model.length ? await loadParsedModel(ctx.host, p.model[ctx.item.index % p.model.length]) : null;
        const fileName = file ? ctx.host.assetInfo(p.model[ctx.item.index % p.model.length])?.name?.replace(/\.[^.]*$/, '').trim() : '';
        const pieces = file && p.splitParts ? splitParts(file.model, fileName) : [];
        if (file && pieces.length) model = modelValue(pieces.map((q) => ({ ...catchIf(p, modelPart(q.mesh, p, ctx.time, mat, file.model.bounds)), name: q.name })));
        else model = modelValue(file ? [{ ...catchIf(p, modelPart(file.model, p, ctx.time, mat)), ...(fileName ? { name: fileName } : {}) }] : []);
      }
      const image = !ctx.wants('image') ? null : p.catcher ? clearedImage(ctx, size)
        : layered && model ? await renderModelParts(ctx, p, size, ctx.in.camera ?? simpleCamera({ ortho: p.cameraType === 'orthographic', fovDeg: p.fov, frameSize: p.scale, x: p.x, y: p.y, width: size.width, height: size.height }), model.parts)
        : await renderModel(ctx, pic ? { ...p, baseColor: [1, 1, 1, p.baseColor[3] ?? 1] } : p, size, ctx.in.camera, null, hasDf ? { p: dp, map: feat.map ? ctx.in.displaceMap : null } : null, mat);
      return { image, depth: null, solid: ctx.wants('solid') ? sdfValue(null) : null, model };
    }
    const spinning = p.spinX !== 0 || p.spinY !== 0 || p.spinZ !== 0;
    const R = spunRotation(p, spinning ? spinPhase(ctx.time, p) : 0);
    const phase = deformAnimated(dp) ? deformPhase(ctx.time, dp) : 0;
    const pw = pivotedPos(p, R);
    const az = (p.lightAzimuth * Math.PI) / 180;
    const el = (p.lightElevation * Math.PI) / 180;
    const light = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];

    // The wired camera wins; otherwise build the equivalent of the simple built-in camera.
    let cam: CameraValue | null = ctx.in.camera;
    if (!cam) cam = simpleCamera({ ortho: p.cameraType === 'orthographic', fovDeg: p.fov, frameSize: p.scale, x: p.x, y: p.y, width: size.width, height: size.height });
    const basis = cameraBasis(cam);
    // Water carried by the Motion wire (a Physics node with Water wired in): this object draws itself in it
    const water = ctx.in.water && ctx.in.water.kind === 'water' ? ctx.in.water : null;
    const ground = groundOn(p);
    const stretch = stretchOf(p);
    const stretchMin = Math.min(...stretch);
    const stretchMax = Math.max(...stretch);
    // the lowest point of the rotated object: world y of its local point furthest along -y (stretched: the support along the scaled direction)
    const down = [-R[3] * stretch[0], -R[4] * stretch[1], -R[5] * stretch[2]];
    const len = Math.hypot(...down);
    const lowest = ground ? pw[1] - Math.max(0.001, p.objectScale) * len * supportOf(p.shape, down.map((v) => v / len), p.bevel * 0.55) : 0;
    const uniforms = {
      ...(ground ? groundUniforms(p, cam, { bottom: lowest, center: pw, radius: Math.max(0.001, p.objectScale) * stretchMax * (hasDf ? 1.2 + deformGrow(dp) : p.shape === 'plane' ? 1.4 : 1), opacity: materialShadowFactor(mat) }) : {}),
      ...(mat ? materialUniforms(mat) : {}),
      ...(water ? waterObjectUniforms(water) : {}),
      ...(hasDf ? { ...deformUniforms(dp, phase), dfGrow: deformGrow(dp), dfStepK: (deformStepScale(dp) * 0.8) / 0.9 } : {}),
        shape: SHAPES[p.shape as keyof typeof SHAPES] ?? 0,
        proj: PROJECTION_ID[cam.projection] ?? 1,
        camPos: basis.position,
        camRight: basis.right,
        camUp: basis.up,
        camFwd: basis.forward,
        fovTan: Math.tan((Math.min(cam.projection === 'fisheye' ? 359 : 179, Math.max(1, cam.fov)) * Math.PI) / 360),
        fovRad: (Math.min(360, Math.max(1, cam.fov)) * Math.PI) / 180,
        orthoHalf: Math.max(0.001, cam.orthoSize) / 2,
        shift: cam.shift,
        objPos: pw,
        objScale: Math.max(0.001, p.objectScale),
        stretch,
        stretchMin,
        stretchMax,
        // a stretched round shape marches in shorter steps (see map), so it gets more of them
        iters: Math.round(128 * Math.min(3, Math.sqrt(stretchMax / stretchMin))),
        t0: [R[0], R[3], R[6]],
        t1: [R[1], R[4], R[7]],
        t2: [R[2], R[5], R[8]],
        base: rgba(p.baseColor),
        light,
        ambient: p.ambient,
        spec: p.specular,
        gloss: p.gloss,
        bevel: p.bevel * 0.55,
        cel: p.cel,
        steps: Math.max(2, Math.round(p.celSteps)),
    };
    const wgsl = /* wgsl */ `
fn sdBox(p: vec3f, b: vec3f, r: f32) -> f32 {
  let q = abs(p) - b + vec3f(r);
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
fn sdCone(p: vec3f, c: vec2f, h: f32) -> f32 {
  let q = h * vec2f(c.x / c.y, -1.0);
  let w = vec2f(length(p.xz), p.y);
  let a = w - q * clamp(dot(w, q) / dot(q, q), 0.0, 1.0);
  let b = w - q * vec2f(clamp(w.x / q.x, 0.0, 1.0), 1.0);
  let k = sign(q.y);
  let d = min(dot(a, a), dot(b, b));
  let s = max(k * (w.x * q.y - w.y * q.x), k * (w.y - q.y));
  return sqrt(d) * sign(s);
}
// square pyramid (base at y=-0.55, apex at y=0.65) from 3 plane distances; with r > 0 the planes are inset by r and the
// positive parts are combined with a length(), which rounds edges and corners (exact for the base edges, close elsewhere)
fn sdPyramid(p: vec3f, r: f32) -> f32 {
  let side = vec2f(0.8944272, 0.4472136);
  let v = vec3f(-p.y - 0.55, side.x * abs(p.x) + side.y * p.y - 0.2906841, side.x * abs(p.z) + side.y * p.y - 0.2906841) + vec3f(r);
  return length(max(v, vec3f(0.0))) + min(max(v.x, max(v.y, v.z)), 0.0) - r;
}
fn sdOcta(pin: vec3f, s: f32) -> f32 {
  let p = abs(pin);
  let m = p.x + p.y + p.z - s;
  var q = vec3f(0.0);
  if (3.0 * p.x < m) { q = p; }
  else if (3.0 * p.y < m) { q = p.yzx; }
  else if (3.0 * p.z < m) { q = p.zxy; }
  else { return m * 0.57735027; }
  let k = clamp(0.5 * (q.z - q.y + s), 0.0, s);
  return length(vec3f(q.x, q.y - s + k, q.z - k));
}

fn mapObj(p: vec3f) -> f32 {
  let k = i32(u.shape);
  if (k == 0) { return sdBox(p, vec3f(0.55), min(u.bevel, 0.55)); }
  if (k == 1) { return length(p) - 0.95; }
  if (k == 2) {
    let r = min(u.bevel, 0.69);
    let d = vec2f(length(p.xz) - 0.7, abs(p.y) - 0.7) + vec2f(r);
    return min(max(d.x, d.y), 0.0) + length(max(d, vec2f(0.0))) - r;
  }
  if (k == 3) {
    // rounding = the cone inset by r, then offset by r (tip drops 2.236 r, base rises r)
    let r = min(u.bevel, 0.45);
    return sdCone(p - vec3f(0.0, 0.8 - 2.236 * r, 0.0), vec2f(0.4472136, 0.8944272), 1.6 - 3.236 * r) - r;
  }
  if (k == 4) { return length(vec2f(length(p.xz) - 0.68, p.y)) - 0.28; }
  if (k == 5) { return sdPyramid(p, min(u.bevel, 0.3)); }
  if (k == 6) { return length(vec3f(p.x, p.y - clamp(p.y, -0.45, 0.45), p.z)) - 0.5; }
  if (k == 8) { return sdBox(p, vec3f(0.95, 0.004, 0.95), 0.0); }
  let r = min(u.bevel, 0.5);
  return sdOcta(p, 1.0 - 1.7320508 * r) - r;
}
${hasDf ? deformWgsl(feat) : ''}
// Scale X / Y / Z is not distance preserving. A box (cube, plane) just gets longer sides, which stays exact. Every other shape, and a deformed
// one, is read in squashed space and the distance multiplied by the smallest scale: never longer than the truth, so rays and shadows stay right.
fn map(pw: vec3f) -> f32 {
  let q = pw - u.objPos;
  let l = vec3f(dot(u.t0, q), dot(u.t1, q), dot(u.t2, q)) / u.objScale;
  ${hasDf ? `let p0 = l / u.stretch;
  let p1 = dfPoint(p0);
  return dfDist(p0, p1, mapObj(p1)) * u.objScale * u.stretchMin;` : `let k = i32(u.shape);
  if (k == 0) { return sdBox(l, vec3f(0.55) * u.stretch, min(u.bevel, 0.55) * u.stretchMin) * u.objScale; }
  if (k == 8) { return sdBox(l, vec3f(0.95, 0.004, 0.95) * u.stretch, 0.0) * u.objScale; }
  return mapObj(l / u.stretch) * u.objScale * u.stretchMin;`}
}
fn calcNormal(p: vec3f) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.0008;
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}

${RAY_WGSL}
${mat ? `${materialWgsl(mat)}
var<private> gScr: vec2f;
var<private> gA: f32;` : ''}
// Distance along the ray to the surface, or -1. (Shared by the picture and the depth output.)
fn trace(ro: vec3f, rd: vec3f) -> f32 {
  // bounding sphere around the object: cheap reject, and a tight start/end for the march
  let bc = u.objPos - ro;
  // the plane's corners reach 0.95 * sqrt(2) = 1.34 from the middle, so it gets a larger bounding sphere
  let br0 = select(1.2, 1.4, i32(u.shape) == 8);
  let br = ${hasDf ? '(br0 + u.dfGrow) * u.objScale' : 'br0 * u.objScale'} * u.stretchMax;
  let tca = dot(bc, rd);
  let d2 = dot(bc, bc) - tca * tca;
  if (d2 > br * br) { return -1.0; }
  let thc = sqrt(br * br - d2);
  var t = max(0.0, tca - thc);
  let tmax = tca + thc;
  if (tmax < 0.0) { return -1.0; }
  var hit = false;
  var h = 1.0;
  var iters = 0;
  for (var i = 0; i < i32(u.iters); i++) {
    iters = i;
    h = map(ro + rd * t);
    if (h < 0.0007 * u.objScale * u.stretchMin) { hit = true; break; }
    t += h * ${hasDf ? 'u.dfStepK' : '0.8'};
    if (t > tmax) { break; }
  }
  // grazing rays along a flat face can run out of steps while skimming the surface: count them as hits
  if (!hit && iters == i32(u.iters) - 1 && h < 0.01 * u.objScale * u.stretchMin) { hit = true; }
  if (!hit) { return -1.0; }
  return t;
}

${water ? WATER_OBJECT_WGSL.slice(0, WATER_OBJECT_WGSL.indexOf('// splash rings')) : ''}
${ground ? GROUND_WGSL + '\nvar<private> gGnd: f32;\n' : ''}
fn shade(uf: vec2f, ff: vec2f) -> vec4f {
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  ${ground ? 'gGnd = 0.0;' : ''}
  if (!makeRay(uf, ff, &ro, &rd)) { return vec4f(0.0); }
  let t = trace(ro, rd);
  if (t < 0.0) { ${ground ? 'gGnd = groundAlpha(ro, rd); ' : ''}return vec4f(0.0); }
  let pos = ro + rd * t;
  let n = calcNormal(pos);
  let L = normalize(u.light); // world space: the light does not follow the camera
  let diff = max(dot(n, L), 0.0);
  let H = normalize(L - rd);
  var s = pow(max(dot(n, H), 0.0), u.gloss) * select(1.0, 0.0, diff <= 0.0);
  var lit = diff;
  if (u.cel > 0.5) {
    let st = u.steps;
    lit = min(floor(diff * st), st - 1.0) / (st - 1.0);
    s = step(0.55, s);
  }
${mat ? `let q0 = pos - u.objPos;
  let pl = vec3f(dot(u.t0, q0), dot(u.t1, q0), dot(u.t2, q0)) / u.objScale / u.stretch;
  let nl = vec3f(dot(u.t0, n), dot(u.t1, n), dot(u.t2, n));
  let mc = matShade(vec3f(1.0), n, rd, 1.0, 1.0, pl, nl, gScr);
  gA = mc.a;
  return vec4f(${water ? 'wTint(pos, mc.rgb)' : 'mc.rgb'}, 1.0);` : `let col = u.base.rgb * (u.ambient + (1.0 - u.ambient) * lit) + vec3f(u.spec * s);
  return vec4f(${water ? 'wTint(pos, clamp(col, vec3f(0.0), vec3f(1.0)))' : 'clamp(col, vec3f(0.0), vec3f(1.0))'}, 1.0);`}
}

fn frameUV(px: vec2f) -> vec4f {
  let short = min(u.size.x, u.size.y);
  let c = u.size * 0.5;
  let p = vec2f(px.x - c.x, -(px.y - c.y));
  return vec4f(p / (short * 0.5) - u.shift * 2.0, vec2f(p.x / c.x, p.y / c.y) - vec2f(u.shift.x * 2.0 * short / u.size.x, u.shift.y * 2.0 * short / u.size.y));
}

fn sampleAt(px: vec2f) -> vec4f {
  let f = frameUV(px);
  return shade(f.xy, f.zw);
}

fn ${water ? 'objFx' : 'fx'}(uv: vec2f, px: vec2f) -> vec4f {
  // 4 rotated-grid samples per pixel: antialiased silhouette
  ${mat ? 'gScr = px / u.size; gA = 1.0;' : ''}
  let s0 = sampleAt(px + vec2f(-0.375, -0.125));
  ${ground ? 'let g0 = gGnd;' : ''}
  ${mat ? 'let a0 = gA;' : ''}
  let s1 = sampleAt(px + vec2f(0.125, -0.375));
  ${ground ? 'let g1 = gGnd;' : ''}
  ${mat ? 'let a1 = gA;' : ''}
  let s2 = sampleAt(px + vec2f(0.375, 0.125));
  ${ground ? 'let g2 = gGnd;' : ''}
  ${mat ? 'let a2 = gA;' : ''}
  let s3 = sampleAt(px + vec2f(-0.125, 0.375));
  ${ground ? 'let g3 = gGnd;' : ''}
  ${mat ? 'let a3 = gA;' : ''}
  let sum = s0 + s1 + s2 + s3;
  ${ground ? 'let gnd = (g0 + g1 + g2 + g3) * 0.25;' : ''}
  if (sum.a < 0.5) { return ${ground ? 'vec4f(0.0, 0.0, 0.0, gnd)' : 'vec4f(0.0)'}; }
  let cov = sum.a * 0.25;
  var col = sum.rgb / sum.a;
  if (u.cel > 0.5) {
    // keep the shading bands crisp: one sample's colour, only the silhouette is blended
    col = select(select(select(s3.rgb, s2.rgb, s2.a > 0.5), s1.rgb, s1.a > 0.5), s0.rgb, s0.a > 0.5);
  }
  ${mat ? 'let a = cov * u.base.a * (a0 * s0.a + a1 * s1.a + a2 * s2.a + a3 * s3.a) / sum.a;' : 'let a = cov * u.base.a;'}
  return vec4f(col * a, ${ground ? 'min(a + gnd, 1.0)' : 'a'});
}
${water ? WATER_OBJECT_WGSL.slice(WATER_OBJECT_WGSL.indexOf('// splash rings')) : ''}`;
    const depthFx = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let f = frameUV(px);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!makeRay(f.xy, f.zw, &ro, &rd)) { return vec4f(0.0); }
  let t = trace(ro, rd);
  if (t < 0.0) { return vec4f(0.0); }
  return vec4f(t, t, t, 1.0);
}`;
    // the Displace map picture is bound as `dmap` whenever the deform shader samples it (without it the shader does not compile)
    const textures = mat || feat.map ? { ...(mat ? materialTextures(mat) : {}), dmap: feat.map ? ctx.in.displaceMap : null } : undefined;
    // The primitive as a real mesh, placed as drawn here (Edge bevel and Deform are not part of the mesh)
    const meshPart = (): ModelPart | null => {
      const mesh = primitiveMesh(p.shape);
      return mesh ? { name: p.shape.replace(/^./, (c) => c.toUpperCase()), ...catchIf(p, modelPart(mesh, { ...p, autoFit: false, objectScale: Math.max(0.001, p.objectScale), colorMode: 'override', shading: 'smooth', ...(mat ? { baseColor: [1, 1, 1, rgba(p.baseColor)[3]] } : {}) }, ctx.time, mat)) } : null;
    };
    // Layers placed by shape (Mix Material with a Wear Mask) need the mesh: the picture is then drawn from it, unless something here
    // only the raymarcher has is on
    const layered = !!mat?.layers && !hasDf && !ground && !water && !p.catcher && ctx.wants('image') ? meshPart() : null;
    if (mat?.layers && !layered && !p.catcher && ctx.wants('image')) ctx.note('Layers placed by shape do not show with Deform, a floor or water: use a 3D Scene.');
    const image = !ctx.wants('image') ? null : p.catcher ? clearedImage(ctx, size) : layered ? await renderModelParts(ctx, p, size, cam, [layered]) : ctx.gpu.pass({ label: mat ? `object-3d ${materialKey(mat)}` : 'object-3d', size, uniforms, textures, wgsl });
    // depth: rgba16float, r = g = b = distance from the camera along the ray (scene units), a = 1 on a hit (see lib/gen-3d.ts)
    const depth = ctx.wants('depth') ? ctx.gpu.pass({ label: 'object-3d depth', size, uniforms, textures, wgsl: wgsl.slice(0, wgsl.indexOf('fn fx(uv: vec2f, px: vec2f)')) + depthFx, format: 'rgba16float' }) : null;
    // Solid: the same primitive as a shape tree for 3D Boolean (position, spun rotation, scale and colour as drawn; bevel and deform are not part of it)
    let solid = null;
    if (ctx.wants('solid')) {
      const sd = SOLIDS[p.shape];
      const c = rgba(p.baseColor);
      const shape = sd ? sdfShape(ctx.path, sd.kind, { size: sd.size, color: [c[0], c[1], c[2]] }) : null;
      solid = sdfValue(shape ? sdfMove(`${ctx.path}/solid`, shape, { pos: pw, scale: Math.max(0.001, p.objectScale), stretch, matrix: [...R] }) : null);
    }
    let model = null;
    if (ctx.wants('model')) {
      const part = layered ?? meshPart();
      model = modelValue(part ? [part] : []);
    }
    return { image, depth, solid, model };
  },
});
