import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { renderModel, type LiveModel, type ModelRenderParams } from '../../lib/model-render';
import { animalMannequin, type AnimalKind, type AnimalRest } from '../../lib/animal-mannequin';
import { animalAngles, idleAngles, poseAnimal, restAngles, walkSteps } from '../../lib/animal-retarget';
import { applyPose, newSkeleton, rememberPose, type Skeleton } from '../../lib/character-skin';
import { modelPart, modelValue, namedPart } from '../../lib/model-value';
import type { ParsedModel } from '../../lib/gen-model';

/** Reusable posing arrays, made once per built animal (a pure cache of the model: nothing is remembered between frames). */
interface Rigged {
  key: object;
  skeleton: Skeleton;
}
const riggedOf = new WeakMap<ParsedModel, Rigged>();
function rigged(model: ParsedModel): Rigged {
  let r = riggedOf.get(model);
  if (!r) {
    r = { key: {}, skeleton: newSkeleton(model) };
    riggedOf.set(model, r);
  }
  return r;
}

const NAME: Record<string, string> = { cat: 'Cat', dog: 'Dog' };

export default defineNode({
  id: 'animal-3d',
  title: '3D Animal',
  category: 'generate',
  description:
    'A 3D cat or dog with bones. It walks on the spot by itself, and when you wire in an Animal Pose it copies the moves of a real animal in a video, camera or picture, like a puppet seen from the side.',
  keywords: ['animal', 'cat', 'dog', 'pet', 'kitten', 'puppy', 'puppet', 'mocap', 'motion capture', 'character', 'rig', 'bones', 'skeleton', 'walk', 'paws', 'legs', 'tail', '3d', 'four-legged', 'quadruped'],
  guide: {
    does: 'Shows a 3D cat or dog that walks on the spot, or copies the moves of a real animal in a video, your camera or a picture.',
    steps: [
      'Add this node: a ginger cat starts walking on the spot straight away. Pick Cat or Dog in "Animal", and change its "Color".',
      'To copy a real animal, wire an Animal Pose into "Animal pose" and give that Animal Pose a video, camera or picture of a cat or dog. It copies the pose as the camera sees it, like a puppet. A picture is flat, so depth is guessed; it works best seen from the side.',
      'If a leg or the head is hard to see, that part rests in a neutral pose instead of guessing. With several animals in the picture, "Which animal" picks the one to copy.',
      '3D Model: the real posed animal as one 3D Model wire. Press Put in a 3D Scene to draw it together with other models.',
    ],
    seeAlso: ['animal-pose', 'character-3d', 'object-3d', 'camera'],
  },
  inputs: {
    animal: { type: 'animal', label: 'Animal pose' },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['model'],
  skippableOutputs: ['image'],
  defaultPins: ['kind', 'color'],
  params: {
    kind: {
      type: 'enum',
      default: 'cat',
      label: 'Animal',
      options: [
        { value: 'cat', label: 'Cat' },
        { value: 'dog', label: 'Dog' },
      ],
      hint: 'A cat is smaller with pointy ears and a long tail. A dog has longer legs and a longer nose.',
    },
    color: { type: 'color', default: [0.86, 0.5, 0.2, 1], label: 'Color', hint: 'The color of its fur. Paws and nose are a lighter tone of it.' },
    which: { type: 'number', default: 1, min: 1, max: 4, step: 1, integer: true, label: 'Which animal', group: 'Copy', hint: 'Which of the animals found in the picture the 3D animal copies (1 = the first).' },
    posX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move X', group: 'Place', hint: 'Scene units.' },
    posY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Y', group: 'Place', hint: 'Up is positive.' },
    posZ: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Z', group: 'Place', hint: 'Away from the camera is positive.' },
    objectScale: { type: 'number', default: 1, min: 0.01, max: 20, step: 0.01, scrubSpan: 4, label: 'Size', group: 'Place' },
    rotY: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn', group: 'Place', hint: 'Turn the animal around. The pose already turns it to face the way the real animal faces, this adds to that.' },
    shading: {
      advanced: true,
      type: 'enum',
      default: 'smooth',
      label: 'Shading',
      group: 'Look',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'flat', label: 'Flat' },
        { value: 'unlit', label: 'Unlit' },
      ],
    },
    lightAzimuth: { type: 'number', default: -35, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light azimuth', hint: 'Left to right. A wired Camera brings its own light.', advanced: true, group: 'Lighting' },
    lightElevation: { type: 'number', default: 40, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', advanced: true, group: 'Lighting' },
    ambient: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient light', advanced: true, group: 'Lighting' },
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
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', advanced: true, group: 'Built-in camera', visibleIf: (p) => p.cameraType === 'perspective' },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', advanced: true, group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', advanced: true, group: 'Built-in camera', hint: 'Position in the frame (built-in camera only).' },
    scale: { type: 'number', default: 0.85, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', advanced: true, group: 'Built-in camera', hint: 'Fraction of the frame’s shorter side. Ignored when a Camera is wired in.' },
  },
  summary: (p, wired) => {
    const who = NAME[p.kind] ?? 'Animal';
    if (wired?.has('animal')) return `${who}, copying animal ${Math.max(1, Math.round(p.which))}`;
    return `${who}, walking. Wire Animal pose to copy`; // short: the node face shows one line (the guide says it in full)
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const size = ctx.in.size ?? ctx.canvas;
    const rest: AnimalRest = animalMannequin(p.kind as AnimalKind, p.color);
    const r = rigged(rest.model);
    const sk = r.skeleton;
    const wired = ctx.in.animal ?? null;
    const found = wired ? (wired.animals[Math.min(4, Math.max(1, Math.round(p.which))) - 1] ?? null) : null;
    // The clock is read only when nothing is wired (the animal then walks by itself, a whole number of steps per project loop); a copied pose is a function of the wire alone.
    const angles = wired ? (found ? animalAngles(found) : restAngles(rest)) : idleAngles(rest, ctx.time.phase * walkSteps(ctx.time.loopSeconds));

    const base: ModelRenderParams = {
      model: [],
      autoFit: true,
      posX: p.posX, posY: p.posY, posZ: p.posZ,
      objectScale: p.objectScale,
      rotX: 0,
      rotY: p.rotY,
      rotZ: 0,
      spinX: 0, spinY: 0, spinZ: 0,
      shading: p.shading,
      colorMode: 'model',
      baseColor: [1, 1, 1, 1],
      nearestTexture: false,
      backFaces: false,
      wireframe: false,
      wireColor: [0, 0, 0, 0.6],
      cameraType: p.cameraType,
      fov: p.fov, x: p.x, y: p.y, scale: p.scale,
      lightAzimuth: p.lightAzimuth,
      lightElevation: p.lightElevation,
      ambient: p.ambient,
      specular: 0.2,
      gloss: 32,
      cel: false,
      celSteps: 3,
    };
    const live: LiveModel = {
      key: r.key,
      model: sk.posed,
      prepare() {
        poseAnimal(rest, angles, sk.pose);
        applyPose(sk);
      },
    };
    const image = ctx.wants('image') ? await renderModel(ctx, base, size, ctx.in.camera, null, null, null, false, live) : null;
    let modelOut = null;
    if (ctx.wants('model')) {
      // The posed animal of THIS frame, copied into new arrays (a model value never changes after it is output).
      poseAnimal(rest, angles, sk.pose);
      applyPose(sk);
      const { rig: _r, skin: _s, clips: _c, morph: _m, ...restOfModel } = sk.posed;
      const mesh: ParsedModel = { ...restOfModel, positions: sk.posed.positions.slice(), normals: sk.posed.normals.slice(), liveKey: ctx.path };
      rememberPose(mesh, rest.model, sk.pose);
      modelOut = modelValue([namedPart(modelPart(mesh, base, ctx.time), NAME[p.kind] ?? 'Animal')]);
    }
    return { image, model: modelOut };
  },
});
