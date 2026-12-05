import { defineNode } from '../../define';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { withPictureColor } from '../../lib/gen-material';
import { rgba } from '../../lib/gen-common';
import { renderModelParts } from '../../lib/model-render';
import { modelPart, modelValue, type ModelPartParams } from '../../lib/model-value';
import { getTreeGeometry, getTreeLods, getTreeMeshes, hash01, kindColors, NO_TWEAKS, STILL_TIME, windClock, windPositions, withPositions, type TreeDetail, type TreeGeometry, type TreeKind, type TreeShape, type TreeTweaks } from '../../lib/environment/tree-gen';
import type { ParsedModel } from '../../lib/gen-model';
import type { ModelPart } from '../../types';

/**
 * Tree: a whole tree (trunk, branches, leaves) grown from a few settings, drawn as a picture and given out as a 3D Model.
 * It looks good the moment it is added: no wires. The growing is ported from ez-tree (see lib/environment/tree-gen.ts).
 *
 * Wires: a picture into "Leaf color" is used as the leaf (cards with see-through cut-outs); a picture into "Bark color" wraps the trunk
 * and the branches. Both travel with the 3D Model as the Material of their part (like the Flag's picture).
 * Variants = N grows N trees from seeds seed, seed+1, ...; each part of the 3D Model carries `variant: i` so a node that places copies
 * can give every copy one whole tree. Every variant stands on y = 0 at the origin, in metres. The node's own picture shows up to five of
 * them side by side.
 * Wind only moves vertices of the already grown meshes (positions are a pure function of the project time), nothing is grown again.
 */

const KIND_LABEL: Record<string, string> = { oak: 'Oak', pine: 'Pine', birch: 'Birch', ash: 'Ash', bush: 'Bush', bare: 'Bare winter tree' };
const SHOWN = 5;

const windWords = (w: number): string => (w <= 0 ? 'still' : w <= 2 ? 'light breeze' : w <= 5 ? 'swaying' : w <= 8 ? 'strong wind' : 'gale');
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

const ambientLight = { ...LIGHT_PARAMS, ambient: { ...LIGHT_PARAMS.ambient, default: 0.5 } };

export default defineNode({
  id: 'tree',
  title: 'Tree',
  category: 'environment',
  description:
    'A whole tree that grows from a few settings: oak, pine, birch, ash, bush or a bare winter tree. It draws itself with a see-through background the moment you add it, so it can go straight into Pixel Art nodes for a sprite. Turn Wind up and the branches sway and the leaves flutter. Give the 3D Model output to a 3D Scene, or ask for several Variants and plant a forest with Scatter on Terrain.',
  keywords: ['tree', 'forest', 'wood', 'woods', 'oak', 'pine', 'birch', 'aspen', 'ash', 'bush', 'shrub', 'plant', 'nature', 'environment', 'leaves', 'foliage', 'branches', 'trunk', 'bark', 'winter', 'wind', 'sway', 'scenery', 'landscape', 'sprite', '3d'],
  guide: {
    does: 'Grows a tree and shows it as a picture. Pick a Kind, change the Seed for a different tree, and set its Height in metres. The picture has a see-through background, so you can use it as a sprite, or hand the 3D Model to a 3D Scene.',
    steps: [
      'Add Tree: an oak stands there straight away. Nothing to wire.',
      'Pick a Kind (Oak, Pine, Birch, Ash, Bush or Bare for winter). Change Seed to grow another tree of the same kind. Set Height in metres (a Bush looks right at about 1.5).',
      'Pick Leaf color and Bark color, or wire your own picture into either one: a leaf picture with see-through edges becomes the leaves, a bark picture wraps around the trunk and the branches.',
      'Use Turn to see the tree from another side. Use Leaves to make it fuller or thinner.',
      'Turn Wind up and the tree sways and the leaves flutter. At 0 it stands still. Playing or exporting always moves it the same way.',
      'For a sprite: wire the Image into Pixel Art nodes (Pixelate, Palette and so on).',
      'For a forest: set Variants to 6 or more (each one grows from the next seed, with a slightly different leaf colour: Color variety sets how much), then wire the 3D Model into Scatter on Terrain.',
      'To put it in a 3D Scene, wire the 3D Model into the scene. Tick Advanced settings for branch layers, crookedness, thickness and more.',
    ],
    seeAlso: ['scene-3d', 'camera', 'flag'],
  },
  inputs: {
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['image', 'model'],
  defaultPins: ['kind', 'wind'],
  params: {
    kind: {
      type: 'enum',
      default: 'oak',
      label: 'Kind',
      hint: 'The kind of tree. Everything else fine-tunes it.',
      options: [
        { value: 'oak', label: 'Oak' },
        { value: 'pine', label: 'Pine' },
        { value: 'birch', label: 'Birch / Aspen' },
        { value: 'ash', label: 'Ash' },
        { value: 'bush', label: 'Bush' },
        { value: 'bare', label: 'Bare winter tree' },
      ],
    },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Change it to grow a different tree of the same kind.' },
    height: { type: 'number', default: 6, min: 0.2, max: 60, step: 0.1, scrubSpan: 20, label: 'Height', hint: 'How tall the whole tree is, in metres. A Bush looks right at about 1.5.' },
    leafColor: {
      type: 'color',
      default: [0.28, 0.55, 0.18, 1],
      label: 'Leaf color',
      perPixel: true,
      hint: 'Wire a picture with see-through edges to use it as the leaf. Without one the leaves are small leaf shapes (needles for Pine) in this colour. Each Kind picks its own colours until you set one.',
    },
    barkColor: {
      type: 'color',
      default: [0.52, 0.38, 0.26, 1],
      label: 'Bark color',
      perPixel: true,
      hint: 'Wire a picture to wrap it around the trunk and the branches. Without one the bark is this plain colour. Each Kind picks its own colours until you set one.',
    },
    leafAmount: { type: 'number', default: 1, min: 0, max: 2, step: 0.05, label: 'Leaves', hint: '0 = no leaves, 1 = a normal amount, 2 = very full.' },
    wind: { type: 'number', default: 0, min: 0, max: 10, step: 0.1, label: 'Wind', hint: '0 = the tree stands still. Higher: the branches sway and the leaves flutter.' },
    variants: { type: 'number', default: 1, min: 1, max: 12, step: 1, integer: true, label: 'Variants', hint: 'How many different trees to grow (each from the next seed). The picture shows the first five; the 3D Model carries all of them, for Scatter on Terrain.' },
    leafVariation: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Color variety', hint: 'How much the leaf colour differs from tree to tree (Variants) and from leaf to leaf.' },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn', hint: 'Look at the tree from another side (the picture only; a wired Camera decides for itself).' },

    detail: {
      type: 'enum',
      default: 'normal',
      label: 'Detail',
      advanced: true,
      group: 'Shape',
      hint: 'Low is lightest for a phone, High is smoothest and leafiest.',
      options: [
        { value: 'low', label: 'Low' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    levels: { type: 'number', default: -1, min: -1, max: 3, step: 1, integer: true, label: 'Branch layers', advanced: true, group: 'Shape', hint: '-1 = the kind\'s own. 0 = just a trunk, 3 = branches on branches on branches.' },
    branchCount: { type: 'number', default: 1, min: 0, max: 2.5, step: 0.05, label: 'Branch count', advanced: true, group: 'Shape', hint: '1 = the kind\'s own. Lower: fewer branches. Higher: more.' },
    spread: { type: 'number', default: 1, min: 0.3, max: 1.6, step: 0.01, label: 'Branch spread', advanced: true, group: 'Shape', hint: 'How far out the branches reach from their parent. Lower: upright. Higher: wide and flat.' },
    crooked: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: 'Crookedness', advanced: true, group: 'Shape', hint: '0 = straight branches, higher = more bent and twisted.' },
    twist: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: 'Twist', advanced: true, group: 'Shape', hint: 'How much the trunk and branches spiral as they grow.' },
    trunkLength: { type: 'number', default: 1, min: 0.2, max: 2, step: 0.01, label: 'Trunk length', advanced: true, group: 'Shape', hint: 'Longer: a taller bare trunk.' },
    branchLength: { type: 'number', default: 1, min: 0.2, max: 2.5, step: 0.01, label: 'Branch length', advanced: true, group: 'Shape' },
    trunkThickness: { type: 'number', default: 1, min: 0.3, max: 3, step: 0.01, label: 'Trunk thickness', advanced: true, group: 'Shape' },
    taper: { type: 'number', default: 1, min: 0, max: 1.4, step: 0.01, label: 'Thin tips', advanced: true, group: 'Shape', hint: 'How much the trunk and branches get thinner toward their ends.' },
    leafSize: { type: 'number', default: 1, min: 0.2, max: 3, step: 0.01, label: 'Leaf size', advanced: true, group: 'Shape' },

    posX: { type: 'number', default: 0, min: -50, max: 50, step: 0.01, scrubSpan: 8, label: 'Move X', advanced: true, group: 'Place', hint: 'Scene units (metres).' },
    posY: { type: 'number', default: 0, min: -50, max: 50, step: 0.01, scrubSpan: 8, label: 'Move Y', advanced: true, group: 'Place', hint: 'Up is positive.' },
    posZ: { type: 'number', default: 0, min: -50, max: 50, step: 0.01, scrubSpan: 8, label: 'Move Z', advanced: true, group: 'Place', hint: 'Away from the camera is positive.' },
    objectScale: { type: 'number', default: 1, min: 0.01, max: 20, step: 0.01, scrubSpan: 4, label: 'Size', advanced: true, group: 'Place', hint: 'Scales the whole tree (and every variant) in the 3D Model.' },
    rotY: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate', advanced: true, group: 'Place', hint: 'Turns the tree itself around its trunk (in the 3D Model too).' },
    ...ambientLight,
    ...LIGHT_FROM_CAMERA_PARAM,
    ...GROUND_PARAMS,
    cameraType: {
      type: 'enum',
      default: 'perspective',
      label: 'Built-in camera',
      advanced: true,
      group: 'Built-in camera',
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'orthographic', label: 'Orthographic' },
      ],
    },
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', advanced: true, group: 'Built-in camera', visibleIf: (p) => p.cameraType === 'perspective' },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', advanced: true, group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', advanced: true, group: 'Built-in camera', hint: 'Position in the frame (built-in camera only).' },
    scale: { type: 'number', default: 1.4, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', advanced: true, group: 'Built-in camera', hint: 'Fraction of the frame\'s shorter side. Ignored when a Camera is wired in.' },
  },
  summary: (p, wired) => {
    const n = Math.max(1, Math.round(num(p.variants, 1)));
    const leaves = wired?.has('leafColor') ? 'your leaf picture' : p.kind === 'bare' ? 'no leaves' : '';
    return [`${KIND_LABEL[p.kind] ?? 'Tree'}, ${Math.round(p.height * 10) / 10} m`, n > 1 ? `${n} variants` : '', leaves, `wind: ${windWords(p.wind)}`].filter(Boolean).join(' · ');
  },
  async render(ctx) {
    const lit = applyCameraLight(ctx.params, ctx.in.camera);
    // the built-in camera walks around the tree: the light goes with it, so the side we look at stays lit
    const turn = ctx.in.camera ? 0 : num(ctx.params.turn, 0);
    const p = { ...lit, viewAzimuth: turn, viewElevation: ctx.in.camera ? 0 : 6, lightAzimuth: lit.lightAzimuth - turn };
    const size = ctx.in.size ?? ctx.canvas;
    const leafPic = ctx.colorMaps?.leafColor ?? null;
    const barkPic = ctx.colorMaps?.barkColor ?? null;

    const n = Math.max(1, Math.min(12, Math.round(num(p.variants, 1))));
    const tweaks: TreeTweaks = {
      ...NO_TWEAKS,
      levels: p.levels >= 0 ? p.levels : null,
      leafAmount: p.leafAmount,
      leafSize: p.leafSize,
      branches: p.branchCount,
      spread: p.spread,
      twist: p.twist,
      crooked: p.crooked,
      taper: p.taper,
      trunkLength: p.trunkLength,
      branchLength: p.branchLength,
      trunkThickness: p.trunkThickness,
    };
    const kc = kindColors(p.kind as TreeKind, p.leafColor, p.barkColor);
    const bark = rgba(kc.bark);
    const leaf = rgba(kc.leaf);
    const place: ModelPartParams & { autoFit: false } = {
      autoFit: false,
      posX: p.posX, posY: p.posY, posZ: p.posZ,
      objectScale: p.objectScale,
      rotX: 0, rotY: p.rotY, rotZ: 0,
      spinX: 0, spinY: 0, spinZ: 0,
      shading: 'smooth',
      colorMode: 'model',
    };
    const wantModel = ctx.wants('model');
    const clock = windClock(p.wind > 0 ? { seconds: ctx.time.seconds, phase: ctx.time.phase, loop: ctx.time.loop, duration: ctx.time.duration } : STILL_TIME); // the clock is read only when there is wind, so a still plant stays cached
    const barkMat = withPictureColor(null, barkPic);
    const leafMat = withPictureColor(null, leafPic);

    const all: ModelPart[] = [];
    const shown: ModelPart[] = [];
    for (let i = 0; i < n; i++) {
      const forPicture = i < SHOWN;
      if (!forPicture && !wantModel) break;
      const shape: TreeShape = { kind: p.kind as TreeKind, seed: p.seed + i, tweaks, detail: p.detail as TreeDetail, cards: !!leafPic };
      // trees of one forest are not all exactly the same height
      const height = p.height * (i === 0 ? 1 : 1 + (hash01(i * 91 + p.seed) - 0.5) * 0.12);
      const look = {
        barkColor: barkPic ? [1, 1, 1, 1] : [bark[0], bark[1], bark[2], 1],
        leafColor: [leaf[0], leaf[1], leaf[2], leaf[3]],
        leafPicture: !!leafPic,
        variation: p.leafVariation,
        variant: i,
        height,
      };
      const m = getTreeMeshes(shape, look);
      const g = getTreeGeometry(shape);
      let barkMesh = m.bark;
      let leafMesh = m.leaves;
      if (p.wind > 0) {
        barkMesh = withPositions(m.bark, windPositions(m.bark.positions, 'bark', g, m.scale, height, p.wind, clock), `${ctx.path}:${i}:bark`);
        if (m.leaves) leafMesh = withPositions(m.leaves, windPositions(m.leaves.positions, 'leaves', g, m.scale, height, p.wind, clock), `${ctx.path}:${i}:leaves`);
      }
      const parts: ModelPart[] = [{ ...modelPart(barkMesh, place, ctx.time), material: barkMat, variant: i }];
      if (leafMesh) parts.push({ ...modelPart(leafMesh, place, ctx.time), material: leafMat, variant: i });
      if (wantModel) {
        // lighter versions for a node that plants many copies (Scatter on Terrain); they sway like the full one
        const lods = getTreeLods(g, m);
        const swayed = (mesh: ParsedModel, kind: 'bark' | 'leaves', wg: TreeGeometry, key: string): ParsedModel => (p.wind > 0 ? withPositions(mesh, windPositions(mesh.positions, kind, wg, m.scale, height, p.wind, clock), key) : mesh);
        parts[0].lod = lods.map((l, k) => swayed(l.bark, 'bark', l.wind, `${ctx.path}:${i}:bark:lod${k}`));
        if (leafMesh && parts[1]) parts[1].lod = lods.map((l, k) => (l.leaves ? swayed(l.leaves, 'leaves', l.wind, `${ctx.path}:${i}:leaves:lod${k}`) : leafMesh!));
      }
      all.push(...parts);
      if (forPicture) shown.push(...parts);
    }

    // the node's own picture: the first few variants in a row (the 3D Model keeps them all at the origin, for a node that places copies)
    let picture = shown;
    const rows = Math.min(n, SHOWN);
    if (rows > 1) {
      let width = 1;
      for (const q of shown) width = Math.max(width, q.mesh.bounds.max[0] - q.mesh.bounds.min[0], q.mesh.bounds.max[2] - q.mesh.bounds.min[2]);
      const spacing = width * 0.95 * p.objectScale;
      picture = shown.map((q) => {
        const m = [...q.matrix];
        m[12] += ((q.variant ?? 0) - (rows - 1) / 2) * spacing;
        return { ...q, matrix: m };
      });
    }
    // a row of trees needs a wider frame
    const framed = rows > 1 ? { ...p, scale: p.scale / (1 + 0.45 * (rows - 1)) } : p;
    const image = !ctx.wants('image') ? null : await renderModelParts(ctx, framed, size, ctx.in.camera, picture);
    return { image, model: wantModel ? modelValue(all) : null };
  },
});
