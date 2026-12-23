import { rtUnblock } from '../../lib/raytrace/rt-guard';
import { defineNode } from '../../define';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { renderModelPartsFull } from '../../lib/model-render';
import { aaPlan } from '../../lib/scene-aa';
import { depthConvertPass } from '../../lib/depth-heuristic';
import { withLayers } from '../../lib/layers';
import type { ImageLayer, ModelPart } from '../../types';

/**
 * 3D Scene: draws every model wired into `models` (the 3D Model output of 3D Object, 3D Character and 3D Modeler) in ONE picture
 * with one shared depth buffer, so they hide behind each other correctly. It only knows what is wired into it: each part carries
 * its own place (see lib/model-value.ts), the camera and the light come from this node (or a wired Camera). Without a Camera the
 * built-in one frames all parts, so a first scene is in view without touching a setting.
 * Each part is drawn with the Material it was made with (the 3D Model wire carries it). A wired Sky lights and reflects in the models and,
 * with "Sky behind", is drawn as the background. The `depth` output is the same picture as 3D Object's depth (distance from the camera),
 * so Depth Convert + Lens Blur give depth of field.
 * Raytraced (a tick under Lighting, on a computer): the picture is traced with real light: soft sun shadows, light bouncing between things,
 * true reflections. The normal picture shows first and sharpens in a few seconds (`ctx.provisional`); what it cannot draw yet stays the normal
 * picture, with a note saying what (lib/raytrace/rt-render.ts). Only this node's picture is affected: nothing global, no new wire.
 * LIMITS: wireframe and Deform of the source nodes are not carried by the wire.
 */
// Samples: "Viewport samples" is how far the picture sharpens while you work, "Render samples" what an export (High quality render) takes.
// Projects saved before these two settings have the old Raytrace quality (rtQuality): Quick 16, Good 64, Best 256 samples for both. A node
// that never stored them reads 64 (what Good was), so an old Quick or Best still gives its old number until the new setting is touched.
const RT_LEGACY: Record<string, number> = { quick: 16, good: 64, best: 256 };
export const RT_UNSET_SAMPLES = 64;
const raytraced = (p: Record<string, unknown>) => p.raytraced === true;
const samplesOf = (v: unknown, legacy: unknown): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : RT_UNSET_SAMPLES;
  return n === RT_UNSET_SAMPLES && typeof legacy === 'string' && legacy in RT_LEGACY ? RT_LEGACY[legacy] : n;
};
/** Samples the picture sharpens to while you work (the Viewport samples), and for an export (the Render samples). */
export const rtViewSamples = (p: Record<string, unknown>): number => samplesOf(p.rtViewSamples, p.rtQuality);
export const rtRenderSamples = (p: Record<string, unknown>): number => samplesOf(p.rtRenderSamples, p.rtQuality);

export default defineNode({
  id: 'scene-3d',
  title: '3D Scene',
  category: 'generate',
  description: 'Puts several 3D models in one picture so they hide behind each other correctly. Wire the 3D Model output of 3D Objects, 3D Characters and 3D Modelers into it.',
  keywords: ['scene', '3d', 'models', 'combine', 'together', 'group', 'world', 'stage', 'character', 'cube', 'depth', 'occlusion', 'merge', 'send depth', 'send normals', 'layers', 'aov', 'passes', 'samples', 'quality', 'noise', 'preview', 'render'],
  guide: {
    does: 'Draws several 3D models together, in one picture, as real 3D: a model in front hides the one behind it.',
    steps: [
      'On a 3D Object, Image to 3D, 3D Character, 3D Modeler, Flag, Cape or Cloth, press Put in a 3D Scene. It adds this node and wires the model in for you. (By hand: turn on the 3D Model output of that node and wire it into 3D Models.)',
      'Add more models with + add model, or press Put in a 3D Scene on another node. Each keeps its own place, size and turn: move it on its own node. Wire a Camera into Camera to look from somewhere else, and a Sky into Sky to light the models from all around and give shiny ones something to reflect.',
      'Set the light here (for lamps, add a Light: Add a light on this node does it. Turn on Shadows for real shadows between the models; with a Smoke & Fire 3D in the scene the smoke then shades the floor and models behind it). It lights every model in the scene the same. For depth of field, wire the Depth output into Depth Remap and that into the Depth input of Defocus.',
      'For real light, tick Raytraced under Lighting (on a computer). Orbiting shows a small quick picture; when you stop it sharpens to the Viewport samples. A High quality render uses the Render samples.',
    ],
    needs: [{ input: 'models', hint: 'Wire the 3D Model output of a 3D Object, 3D Character or 3D Modeler in.' }],
    seeAlso: ['light-3d', 'relight', 'sky', 'object-3d', 'character-3d', 'modeler-3d', 'camera', 'depth-convert', 'lens-blur'],
  },
  inputs: {
    models: { type: 'model', multi: true, label: '3D Models', addLabel: '+ add model' },
    camera: { type: 'camera', label: 'Camera' },
    sky: { type: 'sky', label: 'Sky light' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, depth: { type: 'image', label: 'Depth' } },
  optionalOutputs: ['depth'],
  params: {
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', hint: 'Position in the frame (built-in camera only).', group: 'Built-in camera' },
    scale: { type: 'number', default: 0.8, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', group: 'Built-in camera', hint: 'How much of the frame all the models fill together. Ignored when a Camera is wired in.' },
    cameraType: {
      type: 'enum',
      default: 'perspective',
      label: 'Built-in camera',
      group: 'Built-in camera',
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'orthographic', label: 'Orthographic' },
      ],
    },
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', group: 'Built-in camera', hint: 'Higher = camera closer, stronger perspective.', visibleIf: (p) => p.cameraType === 'perspective' },
    skyBehind: { type: 'bool', default: true, label: 'Sky behind', hint: 'Only used when a Sky is wired in: shows it as the background. Turn off to keep the background see-through.', group: 'Sky' },
    sunGlow: { type: 'bool', default: true, absent: false, label: 'Sun glow', group: 'Sky', aka: ['bloom', 'sun disc'], hint: 'The sun in the background is bright white with a soft glow instead of a flat spot.', visibleIf: (p) => p.skyBehind !== false },
    sunDisc: { type: 'number', default: 0, min: 0, max: 30, softMax: 10, step: 0.1, unit: 'deg', label: 'Sun disc', group: 'Sky', aka: ['visible sun', 'sunrise', 'sunset'], hint: 'Draws a round sun with a glow in the background, where the light comes from (Light azimuth and elevation), behind everything in the scene. 0 = none.', visibleIf: (p) => p.skyBehind !== false },
    ...LIGHT_PARAMS,
    sun: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Sunlight', advanced: true, group: 'Lighting', hint: 'How strongly the sun (the light set by azimuth and height) shines. Turn down to 0 for a night scene lit by 3D Lights; Ambient light sets how dark the shadows are.' },
    // what Raytraced replaces (the traced picture has its own shininess and shadows) is hidden while it is ticked
    sunColor: { type: 'color', default: [1, 1, 1, 1], absent: [1, 1, 1, 1], label: 'Sun color', advanced: true, group: 'Lighting', hint: 'The colour of the sun: orange for a sunrise, pale blue for moonlight. It tints what the sun lights, the sun disc and its glow. Shadows keep the colour of the ambient light.' },
    specular: { ...LIGHT_PARAMS.specular, visibleIf: (p) => !raytraced(p) },
    gloss: { ...LIGHT_PARAMS.gloss, visibleIf: (p) => !raytraced(p) },
    ...LIGHT_FROM_CAMERA_PARAM,
    air: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Light in the air', advanced: true, group: 'Lighting', aka: ['fog', 'haze', 'beam', 'god rays', 'volumetric', 'glow'], hint: 'Haze that shows the light of the Light nodes: a glow around each lamp and the beam of a spot. Things in front of a lamp hide it. A Sun makes none.' },
    raytraced: { type: 'bool', default: false, label: 'Raytraced', group: 'Lighting', desktopOnly: true, hint: 'Real light: soft shadows, light bouncing between things, true reflections. Slower: the picture sharpens while you wait. Smoke and fire take part in the real light: they cast shadows and are lit by the Sky and the fire. Toon, Hologram, Matcap and Wire looks and fog are drawn on top the normal way.' },
    rtViewSamples: {
      type: 'number',
      default: 16,
      absent: RT_UNSET_SAMPLES,
      min: 1,
      max: 4096,
      step: 1,
      integer: true,
      label: 'Viewport samples',
      group: 'Lighting',
      desktopOnly: true,
      aka: ['quality', 'passes', 'samples', 'noise', 'preview'],
      hint: 'How many samples the picture takes while you work. More is cleaner and slower: it sharpens for longer after you stop moving. While you orbit or drag, a small quick picture shows instead.',
      visibleIf: (p) => raytraced(p),
    },
    rtRenderSamples: {
      type: 'number',
      default: 256,
      absent: RT_UNSET_SAMPLES,
      min: 1,
      max: 4096,
      step: 1,
      integer: true,
      label: 'Render samples',
      group: 'Lighting',
      desktopOnly: true,
      aka: ['quality', 'passes', 'samples', 'noise', 'render', 'export'],
      hint: 'How many samples a final render or export takes. Use a high number here (256 is clean, 1024 is very clean); the picture on screen stays quick.',
      visibleIf: (p) => raytraced(p),
    },
    // Old projects: the choice that Viewport and Render samples replace. Hidden; it only sets the sample counts of a node that never stored them.
    rtQuality: {
      type: 'enum',
      default: 'good',
      label: 'Raytrace quality',
      group: 'Lighting',
      advanced: true,
      desktopOnly: true,
      hint: 'Old setting, replaced by Viewport samples and Render samples.',
      options: [
        { value: 'quick', label: 'Quick' },
        { value: 'good', label: 'Good' },
        { value: 'best', label: 'Best' },
      ],
      visibleIf: () => false,
    },
    antialiasing: {
      type: 'enum',
      default: 'auto',
      absent: 'fast', // scenes saved before this setting draw as they did
      label: 'Antialiasing',
      group: 'Quality',
      aka: ['anti aliasing', 'AA', 'jagged', 'pixelated', 'smooth edges', 'stairs', 'shimmer', 'flicker', 'supersampling', 'MSAA'],
      hint: 'Smooth edges, highlights and fine textures. Automatic: quick while you work, sharpens while the view stands still, High in a render. High draws the picture 4 times, Best 16 times: slower, cleanest.',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'fast', label: 'Fast' },
        { value: 'high', label: 'High' },
        { value: 'best', label: 'Best' },
      ],
    },
    shadows: { type: 'bool', default: false, label: 'Shadows', group: 'Lighting', hint: 'Real shadows from the light: models shadow each other and themselves, and fall on a model used as the floor. Turn on for a table under a donut.', visibleIf: (p) => !raytraced(p) },
    shadowSoftness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Shadow softness', group: 'Lighting', advanced: true, hint: 'How blurry the edge of the shadows is. With Raytraced: the size of the sun.', visibleIf: (p) => p.shadows === true || raytraced(p) },
    contactShading: {
      type: 'number',
      default: 0,
      min: 0,
      max: 1,
      step: 0.01,
      label: 'Contact shading',
      group: 'Lighting',
      aka: ['ambient occlusion', 'AO', 'SSAO', 'contact shadow', 'grounding', 'floating'],
      hint: 'A soft darkening where things meet, so they look like they stand on each other and not float. 0.5 suits most scenes.',
      visibleIf: (p) => !raytraced(p),
    },
    contactFirm: {
      type: 'bool',
      default: true,
      absent: false, // scenes saved before this setting keep their contact shading as it was
      label: 'Firm contact',
      group: 'Lighting',
      advanced: true,
      aka: ['contact shadow', 'grounding', 'floating', 'round bottom'],
      hint: 'Contact shading also darkens right under things that curve away from where they touch: a cup with a rounded foot, a ball.',
      visibleIf: (p) => !raytraced(p) && (p.contactShading as number) > 0,
    },
    shadowDetail: {
      type: 'enum',
      default: 'sharp',
      absent: 'classic', // scenes saved before this setting keep their shadows as they were
      label: 'Shadow detail',
      group: 'Lighting',
      advanced: true,
      aka: ['soft shadows', 'contact', 'cascade', 'quality', 'blocky', 'swim', 'shimmer'],
      hint: 'Sharp: extra shadow detail where the camera looks, so small things touch their shadow, and edges soften with distance. Classic: the older, single shadow map.',
      options: [
        { value: 'classic', label: 'Classic' },
        { value: 'sharp', label: 'Sharp' },
      ],
      visibleIf: (p) => !raytraced(p),
    },
    skyLight: {
      type: 'enum',
      default: 'classic', // as every scene drew so far; make_scene picks Matched
      label: 'Sky light',
      group: 'Lighting',
      advanced: true,
      aka: ['brightness', 'exposure', 'tone', 'match raytraced'],
      hint: 'How a wired Sky lights materials. Matched: about as bright as the raytraced picture. Classic: the flatter, older look.',
      options: [
        { value: 'classic', label: 'Classic' },
        { value: 'matched', label: 'Matched' },
      ],
      visibleIf: (p) => !raytraced(p),
    },
    reflections: {
      type: 'enum',
      default: 'floor',
      absent: 'off', // scenes saved before this setting keep their floors as they were
      label: 'Reflections',
      group: 'Lighting',
      options: [
        { value: 'off', label: 'Off' },
        { value: 'floor', label: 'Flat floor, water' },
      ],
      aka: ['mirror', 'wet', 'puddle', 'glossy floor', 'water reflection', 'planar', 'shiny ground'],
      hint: 'The largest flat, glossy surface mirrors what stands on it: a polished floor, a wet street, a sea. Its Material decides: plastic or metal with Roughness under 0.45.',
      visibleIf: (p) => !raytraced(p),
    },
    fireShadows: { type: 'bool', default: true, label: 'Fire shadows', group: 'Lighting', hint: 'Things near a fire in the scene throw flickering shadows away from it. Has no effect without a fire.', visibleIf: (p) => !raytraced(p) },
    vertexSnap: {
      type: 'number',
      default: 0,
      min: 0,
      max: 1080,
      step: 1,
      integer: true,
      autoUnder: 60,
      label: 'Vertex snap',
      group: 'Retro 3D',
      advanced: true,
      aka: ['PSX', 'PS1', 'wobble', 'jitter', 'retro', 'low poly'],
      hint: 'Corners of the models snap to a grid of this many lines of the picture, so they wobble when things or the camera move. 0 = off, 240 is the classic.',
      visibleIf: (p) => !raytraced(p),
    },
    textureWarp: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Texture warp', group: 'Retro 3D', advanced: true, aka: ['PSX', 'affine', 'swim'], hint: 'Textures ignore perspective, so they bend and swim on large faces seen at an angle.', visibleIf: (p) => !raytraced(p) },
    vertexLight: { type: 'bool', default: false, label: 'Vertex light', group: 'Retro 3D', advanced: true, aka: ['PSX', 'gouraud'], hint: 'Light is worked out at the corners and blended between them, without highlights. Looks chunky on large faces.', visibleIf: (p) => !raytraced(p) },
    hardPixels: { type: 'bool', default: false, label: 'Hard pixels', group: 'Retro 3D', advanced: true, aka: ['PSX', 'nearest', 'aliased', 'jagged'], hint: 'Blocky textures and jagged edges: no smoothing at all, whatever Antialiasing says.', visibleIf: (p) => !raytraced(p) },
    pictureLines: {
      type: 'number',
      default: 0,
      min: 0,
      max: 1080,
      step: 1,
      integer: true,
      autoUnder: 60,
      label: 'Pixel lines',
      group: 'Retro 3D',
      advanced: true,
      aka: ['PSX', 'low resolution', '320x240', 'pixel art', 'render size'],
      hint: 'Draws the picture this many lines high, so it comes out small (0 = full size). Scale it back up at the end with Resize set to Sharp; the Retro 3D look button does that.',
    },
    ...GROUND_PARAMS,
    groundSoftness: { ...GROUND_PARAMS.groundSoftness, hint: 'Sharp to very soft edge. With Raytraced: Shadow softness under Lighting sets it.', visibleIf: (p) => p.groundShadow === true && !raytraced(p) },
    sendLayers: {
      type: 'bool',
      default: false,
      label: 'Output AOVs',
      group: 'Layers',
      advanced: true,
      aka: ['send layers', 'send depth', 'send normals', 'layers', 'AOV', 'render passes'],
      hint: "Adds the scene's depth and normals to the picture so Defocus, Depth Slice and Pick Layer can use them.",
    },
  },
  // a High quality render takes the Render samples (never fewer than the viewport shows)
  heavy: { best: (p) => (p.raytraced === true ? { rtViewSamples: Math.max(rtViewSamples(p), rtRenderSamples(p)) } : {}) },
  summary: (p, wired) =>
    wired?.has('models')
      ? `The wired models${wired.has('sky') ? ' · lit by the Sky' : ''}${p.raytraced ? ` · raytraced (${rtViewSamples(p)} samples)` : `${p.shadows ? ' · shadows' : p.fireShadows !== false ? ' · fire shadows' : ''}`}${p.groundShadow ? ' · ground shadow' : ''}`
      : 'Wire 3D Models in',
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const full = ctx.in.size ?? ctx.canvas;
    // "Pixel lines": the picture itself is made that small (cheaper than drawing it big and reducing it, and truer)
    const lines = typeof p.pictureLines === 'number' ? Math.min(p.pictureLines, full.height) : 0;
    const size = lines > 0 ? { width: Math.max(1, Math.round((full.width * lines) / full.height)), height: lines, unit: ((full.unit ?? 1) * lines) / full.height } : full;
    const parts: ModelPart[] = (ctx.in.models ?? []).flatMap((m) => (m && m.kind === 'model' ? m.parts : []));
    const sky = ctx.in.sky ?? null;
    const rt = p.raytraced === true;
    const layers = p.sendLayers === true;
    if (!rt) rtUnblock(); // unticking Raytraced lets the next tick try again after a failure
    // "Retro 3D": only what is switched on is passed, so a scene without it draws as it always did
    const num = (v: unknown) => (typeof v === 'number' ? v : 0);
    const retro = { snap: num(p.vertexSnap), warp: num(p.textureWarp), vertexLight: p.vertexLight === true, hard: p.hardPixels === true };
    const psx = retro.snap > 0 || retro.warp > 0 || retro.vertexLight || retro.hard;
    if (psx && rt) ctx.note?.('Retro 3D is not drawn raytraced');
    const r = await renderModelPartsFull(ctx, p, size, ctx.in.camera, parts, {
      psx: psx && !rt ? retro : undefined,
      sky,
      skyBehind: !!sky && p.skyBehind !== false,
      sunGlow: p.sunGlow !== false,
      sunDisc: typeof p.sunDisc === 'number' ? p.sunDisc : 0,
      wantDepth: ctx.wants('depth') || layers,
      wantNormal: layers,
      shadows: p.shadows === true,
      shadowSoftness: typeof p.shadowSoftness === 'number' ? p.shadowSoftness : 0.5,
      fireShadows: p.fireShadows !== false,
      // these are of the normal picture, which also stands in when the scene cannot be raytraced: it looks as with Raytraced off
      sharp: p.shadowDetail === 'sharp',
      contact: typeof p.contactShading === 'number' ? p.contactShading : 0,
      contactFirm: p.contactFirm === true,
      skyMatched: p.skyLight === 'matched',
      air: typeof p.air === 'number' ? p.air : 0,
      raytraced: rt,
      rtPasses: ctx.quality === 'final' ? rtRenderSamples(p) : rtViewSamples(p),
      aa: aaPlan(p.antialiasing, ctx.quality),
      reflections: p.reflections === 'floor',
    });
    const wantsDepth = ctx.wants('depth');
    let image = r.image;
    if (layers && r.depth && r.normal) {
      // the picture carries the scene's depth as a depth MAP (white = near, 0..1, no hit = black: Depth Convert's conversion over the camera's distance to its target, +-2 units, the convention every depth consumer reads) and its world normals; both are this picture's size
      const layer = (v: { texture: GPUTexture }): ImageLayer => ({ texture: v.texture, format: v.texture.format });
      const c = r.cam;
      const dd = c ? Math.hypot(c.position[0] - c.target[0], c.position[1] - c.target[1], c.position[2] - c.target[2]) : 4.5;
      image = withLayers(image, { depth: layer(depthConvertPass(ctx.gpu, r.depth, true, Math.max(0.05, dd - 2), dd + 2, false)), normal: layer(r.normal) });
    }
    return { image, depth: wantsDepth ? r.depth : null };
  },
});
