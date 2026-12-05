import { defineNode } from '../../define';
import { drawRagdollPreview } from '../../lib/ragdoll/preview';
import { RAGDOLL_PARTS } from '../../lib/ragdoll/parts';
import type { RagdollPart, RagdollValue } from '../../types';

/**
 * Ragdoll: tells a 3D Character when to go limp and how it is knocked. It only describes; the character does the work (lib/ragdoll/).
 * Wire its Ragdoll output into the Ragdoll socket of a 3D Character. Before "Start at" it has no influence at all.
 *
 * Start now: the node can also start from a wire (a number going above 0, such as Hits of a Physics node). It looks for the first frame
 * at which the wire was above 0 by asking the wire for the earlier frames in order, so scrubbing and exporting give the same answer.
 */

const SCAN_LIMIT = 36000;
const scans = new Map<string, { upto: number; found: number | null }>();

const partLabel = (p: unknown): string => (RAGDOLL_PARTS.find((x) => x.value === p)?.label ?? 'body').toLowerCase();
const asDir = (v: unknown): [number, number, number] => {
  if (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((n) => typeof n === 'number' && Number.isFinite(n))) {
    const l = Math.hypot(v[0], v[1], v[2]);
    if (l > 1e-6) return [v[0] / l, v[1] / l, v[2] / l];
  }
  return [0, 0, -1];
};
const adv = (p: Record<string, unknown>) => p.advanced === true;

export default defineNode({
  id: 'ragdoll',
  title: 'Ragdoll',
  category: 'generate',
  description:
    'Makes a 3D Character go limp and fall like a ragdoll, with real physics, from the pose it was in. Before the start time it does nothing: the animation or body pose plays as normal. Turn on Hit to knock it at a body part: a shot in the shoulder, a shove in the back. Wire its Ragdoll output into the Ragdoll socket of a 3D Character.',
  keywords: ['ragdoll', 'limp', 'fall', 'knock', 'hit', 'impact', 'shot', 'physics', 'stunt', 'collapse', 'faint', 'knockout', 'die', 'death', 'tumble'],
  guide: {
    does: 'Makes a 3D Character go limp at a moment you choose and fall to the floor, optionally knocked by a hit.',
    steps: [
      'Select a 3D Character and press "Make it a ragdoll": this node is added and wired in for you. Or wire this node\'s Ragdoll output into the Ragdoll socket of a 3D Character.',
      'Set "Start at" to the second where the character should go limp. Before that moment nothing changes. You can animate it with a key.',
      'Turn on "Hit" to knock the character: pick the body part, the push direction and the strength. The picture on this node shows where and which way.',
      'Press play. The character keeps its animation or body pose, then collapses from the pose and speed it had at that moment.',
      'Floppiness: low keeps the joints stiff, high lets everything flop.',
    ],
    seeAlso: ['character-3d', 'physics'],
  },
  inputs: { startNow: { type: 'number', label: 'Start now', visibleIf: adv } },
  outputs: { ragdoll: { type: 'ragdoll', label: 'Ragdoll' }, image: { type: 'image', label: 'Preview' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['startAt', 'hitOn', 'floppy'],
  cpu: true,
  params: {
    startAt: { type: 'number', default: 1, min: 0, max: 600, softMax: 20, step: 0.01, unit: 's', label: 'Start at', hint: 'Before this moment the ragdoll does nothing: the animation or body pose plays as normal. Then the character goes limp. You can keyframe it.' },
    hitOn: { type: 'bool', default: false, label: 'Hit', hint: 'Knock the character at the start, like a shot or a shove. Off: it just goes limp and falls.' },
    hitPart: { type: 'enum', default: 'chest', label: 'Hit where', options: RAGDOLL_PARTS.map((o) => ({ value: o.value, label: o.label })), visibleIf: (p) => p.hitOn === true, hint: 'The body part that gets hit. Left and right are the character\'s own sides.' },
    hitDir: { type: 'json', default: [0, 0, -1], label: 'Hit direction', visibleIf: (p) => p.hitOn === true, hint: 'Which way the hit pushes, as x, y, z in the character\'s own directions: x toward its left, y up, z the way it faces. 0, 0, -1 pushes it over backward.' },
    hitStrength: { type: 'number', default: 6, min: 0, max: 100, softMax: 40, step: 0.1, label: 'Strength', visibleIf: (p) => p.hitOn === true, hint: 'How hard: the speed the hit gives, in units per second. 6 is a hard shove, 20 a bullet.' },
    floppy: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Floppiness', hint: '0 keeps the joints stiff and springing back to the pose, 1 lets the whole body flop.' },
    advanced: { type: 'bool', default: false, label: 'Advanced settings', hint: 'Shows the floor, gravity, bounce, friction and the Start now socket.' },
    floor: {
      type: 'enum',
      default: 'feet',
      label: 'Floor',
      group: 'Advanced settings',
      visibleIf: adv,
      hint: 'Under the feet: the floor is where the standing character\'s feet are (or the ground of a wired camera). Custom height: use the number below. Off: it falls for ever.',
      options: [
        { value: 'feet', label: 'Under the feet' },
        { value: 'custom', label: 'Custom height' },
        { value: 'off', label: 'Off' },
      ],
    },
    floorHeight: { type: 'number', default: -1, min: -50, max: 50, step: 0.01, scrubSpan: 8, label: 'Floor height', group: 'Advanced settings', visibleIf: (p) => adv(p) && p.floor === 'custom', hint: 'Up is positive.' },
    gravity: { type: 'number', default: 9.81, min: 0, max: 100, softMax: 30, step: 0.01, label: 'Gravity', group: 'Advanced settings', visibleIf: adv, hint: 'In scene units per second squared.' },
    bounce: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Bounce', group: 'Advanced settings', visibleIf: adv },
    friction: { type: 'number', default: 0.8, min: 0, max: 3, step: 0.01, label: 'Friction', group: 'Advanced settings', visibleIf: adv, hint: 'How much the body grips the floor. 0 is ice.' },
  },
  summary: (p, wired) => {
    const hit = p.hitOn ? `hit in the ${partLabel(p.hitPart)}` : 'no hit';
    const when = wired?.has('startNow') ? 'Goes limp when Start now turns on' : `Goes limp at ${Number(p.startAt).toFixed(1)} s`;
    return `${when} · ${hit}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const fps = ctx.time.fps;
    let startAt = p.startAt;
    let startNow = false;
    // "Start at" keyed or wired changes every frame, which would rebuild the physics every frame: find the first frame it was reached instead
    const startSig = (ctx.inputSignature as (n: string) => string)('startAt');
    if (startSig !== '') {
      const frame = Math.max(0, ctx.time.frame);
      const key = `${ctx.path}|at|${startSig}|${fps}`;
      let s = scans.get(key);
      if (!s) {
        s = { upto: -1, found: null };
        scans.set(key, s);
        if (scans.size > 40) scans.delete(scans.keys().next().value as string);
      }
      for (let f = s.upto + 1; s.found === null && f <= Math.min(frame, SCAN_LIMIT); f++) {
        const live = (ctx.in as Record<string, unknown>).startAt;
        const v = f === frame && typeof live === 'number' ? live : await (ctx.pull as (n: string, at: { seconds: number }) => Promise<unknown>)('startAt', { seconds: f / fps });
        s.upto = f;
        if (typeof v === 'number' && v <= f / fps) s.found = f;
      }
      startAt = s.found !== null && s.found <= frame ? s.found / fps : Infinity;
    }
    if (ctx.inputSignature('startNow') !== '') {
      startNow = true;
      const frame = Math.max(0, ctx.time.frame);
      const key = `${ctx.path}|${ctx.inputSignature('startNow')}|${fps}`;
      let s = scans.get(key);
      if (!s) {
        s = { upto: -1, found: null };
        scans.set(key, s);
        if (scans.size > 40) scans.delete(scans.keys().next().value as string);
      }
      // the earlier frames, in order, once; the frame being drawn comes in as the input
      for (let f = s.upto + 1; s.found === null && f < Math.min(frame, SCAN_LIMIT); f++) {
        const v = await ctx.pull('startNow', { seconds: f / fps });
        s.upto = f;
        if (typeof v === 'number' && v > 0) s.found = f;
      }
      if (s.found === null && typeof ctx.in.startNow === 'number' && ctx.in.startNow > 0 && frame >= s.upto + 1) s.found = frame;
      startAt = s.found !== null && s.found <= frame ? s.found / fps : Infinity;
    }
    const value: RagdollValue = {
      kind: 'ragdoll',
      startAt,
      startNow,
      hit: p.hitOn ? { part: p.hitPart as RagdollPart, dir: asDir(p.hitDir), strength: p.hitStrength } : null,
      floppy: p.floppy,
      floor: p.floor as RagdollValue['floor'],
      floorHeight: p.floorHeight,
      gravity: p.gravity,
      bounce: p.bounce,
      friction: p.friction,
    };
    const out: Record<string, unknown> = { ragdoll: value };
    if (ctx.wants('image')) {
      const scale = Math.min(1, 512 / Math.max(ctx.canvas.width, ctx.canvas.height));
      const w = Math.max(16, Math.round(ctx.canvas.width * scale));
      const h = Math.max(16, Math.round(ctx.canvas.height * scale));
      out.image = ctx.gpu.upload(drawRagdollPreview(w, h, value.hit), w, h, ctx.unitFor(w, h), false);
    }
    return out as never;
  },
});
