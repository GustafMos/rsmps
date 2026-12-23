import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { loadParsedModel, modelNameSuffix, modelPlacement, renderModel, renderModelParts, type LiveModel, type ModelRenderParams } from '../../lib/model-render';
import { mannequin, mannequinRadii } from '../../lib/character-mannequin';
import { findHumanoid, type HumanoidFind } from '../../lib/humanoid-bones';
import { qConj, qMul, restFacing, restRotation, retarget } from '../../lib/character-retarget';
import { driveFace } from '../../lib/character-face';
import { applyPose, fitToRestPose, newSkeleton, rememberPose, resetPose, sampleClip, worldMatrices, type Skeleton } from '../../lib/character-skin';
import { characterBody, characterSolid, solidRigOf } from '../../lib/character-solid';
import { sdfValue } from '../../lib/sdf-scene';
import { assetBaseName, modelPart, modelValue, namedPart } from '../../lib/model-value';
import { pivotedPos } from '../../lib/gen-3d';
import { rgba, spunRotation } from '../../lib/gen-common';
import type { ParsedModel } from '../../lib/gen-model';
import { dressBody, figurePlace } from '../../lib/body-parts';
import { objectRotation, quatFromMat } from '../../lib/motion-math';
import type { HumanoidSlot } from '../../lib/character-rig';
import type { ModelPart, MotionValue } from '../../types';
import type { Quat } from '../../lib/character-skin';
import { ragdollPose, type RagdollFrame } from '../../lib/ragdoll';
import { characterPlacement } from '../../lib/ragdoll/placement';
import { newPose } from '../../lib/character-skin';

/** What is worked out once per model (a pure function of the model): its humanoid bones, its GPU key, its reusable posing arrays. */
interface Rigged {
  humanoid: HumanoidFind | null;
  key: object;
  skeleton: Skeleton | null;
  /** The model looks away from the camera at rest (VRM 0.x): turn it round when nothing is posing it. */
  facesAway: boolean;
}
const riggedOf = new WeakMap<ParsedModel, Rigged>();

function rigged(model: ParsedModel, preset?: HumanoidFind): Rigged {
  let r = riggedOf.get(model);
  if (!r) {
    const humanoid = preset ?? (model.rig && model.skin ? findHumanoid(model.rig) : null);
    r = {
      humanoid,
      key: {},
      skeleton: model.rig && model.skin ? newSkeleton(model) : null,
      facesAway: !!(humanoid && model.rig && restFacing(model.rig, humanoid.slots)[2] < -0.5),
    };
    riggedOf.set(model, r);
  }
  return r;
}

/** Where a bone is in the scene and how it has turned from rest: a Motion (degrees). */
function boneMotion(world: ArrayLike<number>, node: number, place: ArrayLike<number>, rest: readonly number[]): MotionValue {
  const o = node * 16;
  const at = [0, 1, 2].map((r) => place[r] * world[o + 12] + place[4 + r] * world[o + 13] + place[8 + r] * world[o + 14] + place[12 + r]) as [number, number, number];
  const unit = (v: number[]) => v.map((x) => x / (Math.hypot(...v) || 1));
  const axes = [0, 1, 2].map((c) => unit([0, 1, 2].map((r) => place[r] * world[o + c * 4] + place[4 + r] * world[o + c * 4 + 1] + place[8 + r] * world[o + c * 4 + 2])));
  const now = quatFromMat([axes[0][0], axes[1][0], axes[2][0], axes[0][1], axes[1][1], axes[2][1], axes[0][2], axes[1][2], axes[2][2]]);
  return { kind: 'motion', pos: at, rot: objectRotation(qMul(now, qConj(rest as Quat))) };
}

const NO_BONES = 'This model has no bones RSMPS recognises. Use a rigged character (.glb or .vrm) with a hips, arms and legs, or leave the character empty for the mannequin.';

export default defineNode({
  id: 'character-3d',
  title: '3D Character',
  category: 'generate',
  description:
    'A 3D character with bones that copies the movement of a body found in a camera or a video, and the face of a Face Capture (eyes, mouth, brows, head turn). Starts as a plain mannequin with a simple face; choose your own rigged .glb or .vrm file to use another character. Without a Body Pose or Face Capture it plays the animation inside the file, if there is one.',
  keywords: ['character', 'mocap', 'motion capture', 'avatar', 'rig', 'bones', 'skeleton', 'puppet', 'mannequin', 'body', 'pose', 'animation', 'vrm', 'glb', 'mixamo', 'skin', 'humanoid', '3d', 'face', 'facial', 'vtuber', 'blend shape', 'shape keys', 'morph', 'expression', 'lip sync'],
  guide: {
    does: 'Shows a 3D character and makes it move the way a person moves in front of a camera or in a video.',
    steps: [
      'Add this node: a grey mannequin appears straight away. Wire a Body Pose into "Body pose" and give that Body Pose your camera or a video, and the mannequin copies you. With "Mirror" on (like a selfie), raising your right hand raises the hand on the same side of the screen.',
      'Wire a Face Capture into "Face" to copy blinking, mouth, smile and head turn (best with avatar files that have face shapes, such as most .vrm avatars). Wire a Ragdoll into "Ragdoll" and from its start time the character goes limp and falls. Wire a Walker\'s Motion into "Motion" and the character stands where the Walker is, facing the way it walks.',
      'To use your own character, pick a rigged .glb or .vrm file in "Character".',
      '3D Model: the real posed body as one 3D Model wire. Press Put in a 3D Scene to draw it with other models. Solid: a rounded stand-in of the body that follows the pose, for 3D Boolean and other solid nodes.',
    ],
    seeAlso: ['object-3d', 'camera'],
  },
  inputs: {
    pose: { type: 'body', label: 'Body pose' },
    face: { type: 'face', label: 'Face' },
    ragdoll: { type: 'ragdoll', label: 'Ragdoll' },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
    motion: { type: 'motion', label: 'Motion', hint: 'Where the character stands and which way it faces, for example from a Walker. Its feet stand on that spot, and it replaces Move and Turn.' },
    parts: { type: 'model', label: 'Body parts', hint: 'Your own body out of 3D Models: name each part after a bone (hips, chest, head, upper arm left, hand right, lower leg left, foot right; "scarf@chest" rides the chest). Model it where it sits on a standing 1.75 m person, arms hanging, facing forward, in metres. It replaces the mannequin.' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, solid: { type: 'sdf', label: 'Solid' }, model: { type: 'model', label: '3D Model' }, bone: { type: 'motion', label: 'Bone motion', hint: 'Where one bone is (see Bone): wire it into a lamp, a model or a camera to stay with a hand or the head.' }, leftFoot: { type: 'motion', label: 'Left foot', hint: 'Where the left ankle is: wire both feet into Footprints.' }, rightFoot: { type: 'motion', label: 'Right foot', hint: 'Where the right ankle is.' } },
  optionalOutputs: ['solid', 'model', 'bone', 'leftFoot', 'rightFoot'],
  skippableOutputs: ['image'],
  defaultPins: [],
  params: {
    character: { type: 'assets', default: [], accept: 'model', label: 'Character', hint: 'A rigged .glb or .vrm file. Empty = the built-in mannequin.' },
    mirror: { type: 'bool', default: true, label: 'Mirror', hint: 'Like a selfie. On: raise your right hand (or wink your right eye) and the character does it on the same side of the screen. Off: the character copies you as someone looking at you would see you.' },
    person: { type: 'number', default: 1, min: 1, max: 4, step: 1, integer: true, label: 'Person', group: 'Body', hint: 'Which of the people found in the picture the character copies.' },
    faceNumber: { type: 'number', default: 1, min: 1, max: 4, step: 1, integer: true, label: 'Which face', group: 'Face', hint: 'Which of the faces found in the picture the character copies.' },
    playAnimation: { type: 'bool', default: true, label: 'Play animation', group: 'Animation', visibleIf: (p) => (p.character as string[]).length > 0, hint: 'When no Body Pose is wired and the file has animations, play one of them over and over. A wired Body Pose always wins.' },
    clip: { type: 'number', default: 1, min: 1, max: 64, step: 1, integer: true, label: 'Animation number', group: 'Animation', visibleIf: (p) => (p.character as string[]).length > 0 && p.playAnimation === true, hint: 'Which animation of the file to play (1 = the first).' },
    // absent = off: a saved character with a Motion keeps the half turn it had
    ahead: { type: 'bool', default: true, absent: false, label: 'Face the way ahead', group: 'Place', advanced: true, hint: 'With a Motion wired: the character faces where it is going. Off: turned the other way round.' },
    // absent = off: a saved character that was made bigger by hand keeps its size
    restFit: { type: 'bool', default: true, absent: false, label: 'Correct size', group: 'Place', advanced: true, visibleIf: (p) => (p.character as string[]).length > 0, hint: 'Some files keep the body in centimetres and the bones in metres, and came out about 100 times too small. On: such a character gets its real size. Other files are not changed.' },
    posX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move X', group: 'Place', hint: 'Scene units.' },
    posY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Y', group: 'Place', hint: 'Up is positive.' },
    posZ: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Z', group: 'Place', hint: 'Away from the camera is positive.' },
    objectScale: { type: 'number', default: 1, min: 0.01, max: 20, step: 0.01, scrubSpan: 4, label: 'Size', group: 'Place' },
    rotY: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn', group: 'Place', hint: 'Turn the character around. The body pose already turns it, this adds to that.' },
    shading: { advanced: true,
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
    colorMode: { advanced: true,
      type: 'enum',
      default: 'model',
      label: 'Color',
      group: 'Look',
      options: [
        { value: 'model', label: 'As in the file' },
        { value: 'tint', label: 'Tint the file’s colors' },
        { value: 'override', label: 'One flat color' },
      ],
    },
    baseColor: { type: 'color', default: [0.35, 0.6, 0.95, 1], label: 'Tint / color', group: 'Look', visibleIf: (p) => p.colorMode !== 'model' },
    bone: { type: 'enum', default: 'chest', label: 'Bone', advanced: true, group: 'Bone motion', hint: 'Which bone the Bone motion output follows.', options: [
      { value: 'hips', label: 'Hips' }, { value: 'spine', label: 'Belly' }, { value: 'chest', label: 'Chest' }, { value: 'head', label: 'Head' },
      { value: 'leftHand', label: 'Left hand' }, { value: 'rightHand', label: 'Right hand' },
      { value: 'leftFoot', label: 'Left foot' }, { value: 'rightFoot', label: 'Right foot' },
    ] },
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
    y: { type: 'number', default: 0.5, min: -0.5, max: 2, step: 0.005, unit: 'norm', label: 'Frame Y', advanced: true, group: 'Built-in camera', hint: 'Position in the frame (built-in camera only).' },
    scale: { type: 'number', default: 0.85, min: 0.02, max: 4, step: 0.005, unit: 'norm', label: 'Frame size', advanced: true, group: 'Built-in camera', hint: 'Fraction of the frame’s shorter side. Ignored when a Camera is wired in.' },
  },
  titleSuffix: (p, { assetName }) => modelNameSuffix(p.character, assetName),
  summary: (p, wired) => {
    const who = p.character.length ? 'Your character' : 'Mannequin';
    const body = wired?.has('pose'), face = wired?.has('face');
    if (wired?.has('motion') && !body && !face) return `${who} · placed by a Walker or other Motion`;
    if (body && face) return `${who} · copying the body and the face`;
    if (body) return `${who} · copying the body pose`;
    if (face) return `${who} · copying the face (the body stays still)`;
    return `${who} · wire a Body Pose or a Face Capture`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const size = ctx.in.size ?? ctx.canvas;
    const own = p.character.length > 0;
    // Body parts dress the mannequin's skeleton: with a file of its own the file is what is drawn
    const dress = ctx.in.parts && !own ? ctx.in.parts.parts : null;
    if (ctx.in.parts && own) ctx.note('Body parts are for the mannequin: empty "Character" to use them');
    const partLabel = (own && assetBaseName(ctx.host.assetInfo(p.character[ctx.item.index % p.character.length])?.name)) || (own ? 'Character' : 'Mannequin');
    const loaded = own ? await loadParsedModel(ctx.host, p.character[ctx.item.index % p.character.length]) : null;
    const fit = loaded ? fitToRestPose(loaded.model) : null;
    if (loaded && fit !== loaded.model && !p.restFit) ctx.note('This file is drawn far off its real size: turn on "Correct size" in Advanced settings');
    const model: ParsedModel = loaded ? (p.restFit ? fit! : loaded.model) : mannequin().model;
    const r = rigged(model, own ? undefined : { slots: mannequin().map, source: 'names' });
    const pose = ctx.in.pose ?? null;
    const sk = r.skeleton;
    const clips = model.clips ?? [];
    const faceIn = ctx.in.face ?? null;
    const playing = !pose && !faceIn && p.playAnimation && clips.length > 0 && sk !== null;
    if (pose && (!sk || !r.humanoid)) throw new Error(NO_BONES);

    // A wired Motion replaces Move and Turn (like a 3D Object's Motion): the feet stand on its position and the character faces its heading
    // (with "Face the way ahead": a posed character looks toward +z, which is heading 0, walking away from the scene's camera). The body pose's hips
    // lift and shift (a crouch, a roll, a fall) move the whole character; all of it is part of the placement, so the picture, the Solid,
    // the 3D Model and the Ragdoll agree on it.
    const mo = ctx.in.motion ?? null;
    const body = pose ? (pose.people[Math.min(4, Math.max(1, Math.round(p.person))) - 1] ?? null) : null;
    const place = figurePlace(model.bounds, p, mo, body);
    const moScale = place.scale;
    const base: ModelRenderParams = {
      model: p.character,
      autoFit: true,
      posX: place.x, posY: place.y, posZ: place.z,
      objectScale: moScale,
      rotX: 0,
      rotY: place.turn + (r.facesAway && !pose ? 180 : 0),
      rotZ: 0,
      spinX: 0, spinY: 0, spinZ: 0,
      shading: p.shading,
      colorMode: p.colorMode,
      baseColor: p.baseColor,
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
    // The ragdoll takes over from the pose the character had (the file's animation, or the Body Pose) at its start time.
    const ragdollNow = (rv: NonNullable<typeof ctx.in.ragdoll>) => {
      const sr = r.humanoid ? solidRigOf(model, r.humanoid.slots, own ? undefined : mannequinRadii()) : null;
      const at = (frame: number) => Math.max(0, frame) / ctx.time.fps;
      return ragdollPose({
        ragdoll: rv,
        time: ctx.time,
        model,
        rig: model.rig ?? null,
        map: r.humanoid?.slots ?? null,
        sr: sk ? sr : null,
        place: characterPlacement(base, moScale, model),
        poseSig: `${ctx.inputSignature('pose')}|${p.person}|${p.mirror}|${p.playAnimation}|${p.clip}|${playing}|${ctx.inputSignature('face')}`,
        ground: typeof ctx.in.camera?.ground === 'number' && Number.isFinite(ctx.in.camera.ground) ? ctx.in.camera.ground : null,
        async sample(frame) {
          const q = newPose(model.rig!, model.morph);
          if (pose && r.humanoid) {
            const bv = await ctx.pull('pose', { seconds: at(frame) });
            const who = bv?.people[Math.min(4, Math.max(1, Math.round(p.person))) - 1];
            if (who) retarget(model.rig!, r.humanoid.slots, who, { mirror: p.mirror }, q);
          } else if (playing) sampleClip(clips[Math.min(clips.length, Math.max(1, Math.round(p.clip))) - 1], at(frame), true, q);
          return q;
        },
      });
    };
    if (!sk) {
      if (ctx.in.ragdoll) await ragdollNow(ctx.in.ragdoll); // says what is missing once it would start
      // A file without bones is simply drawn where it stands (and has no Solid: there are no bones to build it on).
      return {
        bone: null,
        leftFoot: null,
        rightFoot: null,
        image: ctx.wants('image') ? await renderModel(ctx, base, size, ctx.in.camera, null) : null,
        solid: ctx.wants('solid') ? sdfValue(null) : null,
        model: ctx.wants('model') ? modelValue([namedPart(modelPart(model, base, ctx.time), partLabel)]) : null,
      };
    }

    const seconds = playing ? ctx.time.seconds : 0; // the clock is read only when something animates, so a still character stays cached
    const person = pose ? (pose.people[Math.min(4, Math.max(1, Math.round(p.person))) - 1] ?? null) : null;
    const face = faceIn ? (faceIn.faces[Math.min(4, Math.max(1, Math.round(p.faceNumber))) - 1] ?? null) : null;
    // A wired Ragdoll has no influence before its start time (rd stays null): everything below is then exactly as without it.
    const ragdollIn = ctx.in.ragdoll ?? null;
    const rd: RagdollFrame | null = ragdollIn ? await ragdollNow(ragdollIn) : null;
    const settle = () => {
      resetPose(model.rig!, sk.pose, model.morph);
        if (person && r.humanoid) retarget(model.rig!, r.humanoid.slots, person, { mirror: p.mirror }, sk.pose);
        else if (playing) sampleClip(clips[Math.min(clips.length, Math.max(1, Math.round(p.clip))) - 1], seconds, true, sk.pose);
        // a face nobody can see goes back to rest, like a body part nobody can see
        if (face) driveFace(model.rig!, r.humanoid?.slots ?? null, model.morph, face, { mirror: p.mirror, hasBodyPose: !!pose, facesAway: r.facesAway }, sk.pose);
        if (rd && r.humanoid) rd.apply(sk.pose);
    };
    const live: LiveModel = {
      key: r.key,
      model: sk.posed,
      prepare() {
        settle();
        applyPose(sk);
      },
    };
    // Body parts and the Bone motion are worked out from the posed bones
    let dressed: ModelPart[] | null = null;
    let bone: MotionValue | null = null;
    const feet: Record<'leftFoot' | 'rightFoot', MotionValue | null> = { leftFoot: null, rightFoot: null };
    const wantsFeet = ctx.wants('leftFoot') || ctx.wants('rightFoot');
    if (dress || ctx.wants('bone') || wantsFeet) {
      settle();
      worldMatrices(model.rig!, sk.pose, sk.world);
      const place = modelPlacement(model.bounds, base, ctx.time);
      if (dress) {
        const got = dressBody(dress, sk.world, place.modelM);
        dressed = got.parts;
        if (got.lost.length) ctx.note(`No bone in the name of ${got.lost.slice(0, 3).join(', ')}${got.lost.length > 3 ? ' …' : ''}: riding the chest (try "name@head")`);
      }
      const slot = r.humanoid?.slots[p.bone as HumanoidSlot];
      if (ctx.wants('bone') && slot !== undefined) bone = boneMotion(sk.world, slot, place.modelM, restRotation(model.rig!, slot));
      if (wantsFeet)
        for (const side of ['leftFoot', 'rightFoot'] as const) {
          const node = r.humanoid?.slots[side];
          if (node !== undefined) feet[side] = boneMotion(sk.world, node, place.modelM, restRotation(model.rig!, node));
        }
    }
    const image = !ctx.wants('image')
      ? null
      : dressed
        ? await renderModelParts(ctx, { ...base, viewAzimuth: 0, viewElevation: 0 }, size, ctx.in.camera, dressed)
        : await renderModel(ctx, base, size, ctx.in.camera, null, null, null, false, live);
    let solid = null;
    if (ctx.wants('solid')) {
      // the same placement as the picture: world = pos + R * scale * (p - centre of the file's box)
      const sr = r.humanoid ? solidRigOf(model, r.humanoid.slots, own ? undefined : mannequinRadii()) : null;
      let root = null;
      if (sr && r.humanoid) {
        settle();
        worldMatrices(model.rig!, sk.pose, sk.world);
        const R = spunRotation(base, 0);
        const { min, max } = model.bounds;
        const radius = 0.5 * Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
        const c = rgba(p.baseColor);
        const mat = model.materials[0]?.baseColor ?? [0.7, 0.7, 0.7, 1];
        const col = p.colorMode === 'model' ? mat : c;
        root = characterSolid(`${ctx.path}/solid`, r.humanoid.slots, sk.world, sr, {
          pos: pivotedPos(base, R) as [number, number, number],
          R: [...R],
          scale: Math.max(0.001, (0.95 / radius) * moScale),
          centre: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
        }, [col[0], col[1], col[2]]);
      }
      solid = sdfValue(root);
    }
    let modelOut = null;
    if (ctx.wants('model') && dressed) modelOut = modelValue(dressed);
    else if (ctx.wants('model')) {
      // The posed body of THIS frame, copied into new arrays (a model value never changes after it is output). Everything that does not
      // move with the pose (triangles, uvs, colours, materials) is shared. `liveKey` lets a renderer reuse one GPU buffer for it.
      settle();
      applyPose(sk);
      const { rig: _r, skin: _s, clips: _c, morph: _m, restPositions: _p, ...rest } = sk.posed;
      const mesh: ParsedModel = { ...rest, positions: sk.posed.positions.slice(), normals: sk.posed.normals.slice(), liveKey: ctx.path };
      rememberPose(mesh, model, sk.pose);
      const part = namedPart(modelPart(mesh, base, ctx.time), partLabel);
      // the body of this pose for nodes that dress or drape it (Cape, Cloth): the same pieces as the Solid, placed with the part's own matrix
      const sr = r.humanoid ? solidRigOf(model, r.humanoid.slots, own ? undefined : mannequinRadii()) : null;
      const body = sr && r.humanoid ? characterBody(r.humanoid.slots, sk.world, sr, part.matrix) : null;
      modelOut = modelValue([body ? { ...part, body } : part]);
    }
    return { image, solid, model: modelOut, bone, ...feet };
  },
});
