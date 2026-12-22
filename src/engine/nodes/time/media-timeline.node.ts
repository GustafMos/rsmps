import { defineNode } from '../../define';
import { defineAudio } from '../../audio/types';
import { colorSources, wiredColor } from '../../lib/color-source';
import { MEDIA_TIMELINE_ID, activeVideo, clipEnd, editEnd, formatTime, nearestTransition, normalizeEdit, soundClips, soundWeightAt, transitionAt, transitionWeight, type EditClip, type MediaEdit, type SoundClip } from '../../lib/media-edit';
import { fittedLength, validLoopLength } from '../../lib/clock';
import type { NodeGpu, ImageValue } from '../../types';

type Fit = 'contain' | 'cover' | 'stretch';
const EDGE = 1 / 60; // how far in from a clip's last frame the held edge frame is read when a pull past the end returns nothing

/**
 * Draw `fg` over `prev` (recycled) fitted to the project canvas with the node's Fit setting, at opacity `weight`. The one fit code of this
 * node: the main part layers clips with it, the early part fits Outgoing / Incoming with it.
 */
function layerOver(gpu: NodeGpu, prev: ImageValue, fg: ImageValue, weight: number, fit: Fit, size: { width: number; height: number; unit: number }): ImageValue {
  const { width, height, unit } = size;
  let sx = 1;
  let sy = 1;
  if (fit !== 'stretch') {
    const k = fit === 'contain' ? Math.min(width / fg.width, height / fg.height) : Math.max(width / fg.width, height / fg.height);
    sx = (fg.width * k) / width;
    sy = (fg.height * k) / height;
  }
  const same = fg.width === width && fg.height === height && sx === 1 && sy === 1;
  const acc = gpu.pass({
    label: 'edit-layer',
    size: { width, height, unit },
    textures: { bg: prev, fg },
    uniforms: { fsize: [sx, sy], weight },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let b = textureSampleLevel(bg, smpNearest, uv, 0.0);
  let fuv = (uv - 0.5) / u.fsize + 0.5;
  if (fuv.x < 0.0 || fuv.y < 0.0 || fuv.x > 1.0 || fuv.y > 1.0) { return b; }
  let f = ${same ? 'textureSampleLevel(fg, smpNearest, fuv, 0.0)' : 'sampleCrisp(fg, fuv, vec2f(textureDimensions(fg)) / (u.fsize * u.size))'} * u.weight;
  return f + b * (1.0 - f.a);
}`,
  });
  gpu.recycle(prev);
  return acc;
}

type EarlyCtx = Parameters<NonNullable<Parameters<typeof defineNode>[0]['render']>>[0];

/**
 * The early part (slot outputs): Outgoing, Incoming and Progress as a function of time and the edit only. The transition running now,
 * else the nearest one at progress 0.5 (so a frame being designed always shows something); an edit with none gives its first two clips.
 * The clips are pulled at their own source time, which may lie past the outgoing clip's end or before the incoming clip's start: a source
 * that has nothing there returns null, and then the edge frame is held (the outgoing clip's last frame, the incoming clip's first).
 * The pulls are the same cache entries the main part uses, so each source is drawn once per frame.
 */
async function earlyPart(ctx: EarlyCtx, edit: MediaEdit, t: number, fit: Fit, size: { width: number; height: number; unit: number }) {
  const pullFit = async (clip: EditClip, seconds: number, hold: number): Promise<ImageValue | null> => {
    let image = (await ctx.pull('clips', { seconds: Math.max(0, seconds), wire: clip.source })) as ImageValue | null;
    if (!image) image = (await ctx.pull('clips', { seconds: Math.max(0, hold), wire: clip.source })) as ImageValue | null;
    if (!image) return null;
    if (image.width === size.width && image.height === size.height) return image;
    const blank = ctx.gpu.pass({ label: 'edit-blank', size, textures: {}, uniforms: {}, wgsl: /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }` });
    return layerOver(ctx.gpu, blank, image, 1, fit, size);
  };
  const tr = transitionAt(edit, t) ?? nearestTransition(edit, t);
  if (tr) {
    return {
      outgoing: await pullFit(tr.outgoing, tr.aSeconds, tr.outgoing.in + Math.max(0, tr.outgoing.duration - EDGE)),
      incoming: await pullFit(tr.incoming, tr.bSeconds, tr.incoming.in),
      progress: tr.progress,
    };
  }
  const first = edit.clips.filter((c) => c.kind === 'video' && !c.mute).sort((a, b) => a.start - b.start || a.track - b.track);
  const at = (c: EditClip) => c.in + Math.min(c.duration, Math.max(0, t - c.start));
  return {
    outgoing: first[0] ? await pullFit(first[0], at(first[0]), first[0].in) : null,
    incoming: first[1] ? await pullFit(first[1], at(first[1]), first[1].in) : null,
    progress: 0.5,
  };
}

/**
 * A small video editor in one node. Wire any number of picture sources into `Clips` (Media In, generators, whole effect chains) and
 * sound sources into `Sounds`; the `edit` param says which clip plays when. The edit is pure data (lib/media-edit.ts); the editor
 * (Open editor) edits it.
 *
 * Picture: for the current time only the clips that are on screen are pulled (the `clips` input is lazy), so a source that is not
 * showing is never evaluated. Visible clips are fitted onto the project canvas and composited bottom to top.
 * Sound: the same edit applied to sound. A clip made from a file with sound plays that file directly, at the right offset; a clip
 * for a wired `Sounds` source gates that wire (a live wire cannot be moved in time). A transition crossfades the two clips' own sounds.
 * Length: with `setsLength` the project is exactly as long as the last clip (`projectLength`); with `fitLoop` too, the nearest whole number
 * of master loops.
 */
export default defineNode({
  id: MEDIA_TIMELINE_ID,
  title: 'Media Timeline',
  category: 'time',
  description: 'A small video editor: arrange the clips wired into it on tracks (trim, move, fade, cross-dissolve) and get one picture and one sound out. Can set the length of the whole project.',
  keywords: ['edit', 'editor', 'sequence', 'cut', 'trim', 'clips', 'video editor', 'montage', 'concatenate', 'join', 'cross dissolve', 'timeline', 'nle', 'edit list', 'edl', 'xml', 'otio', 'conform'],
  guide: {
    does: 'A small video editor: arranges the clips you wire into it on tracks and gives you one picture and one sound.',
    steps: [
      'Wire your video clips into Clips and your sounds into Sounds. Each new wire goes on the end.',
      'Arrange, trim, fade and layer them in the editor (Open editor).',
      'For your own transition, build it from Outgoing, Incoming and Progress and wire the result into Transitions.',
      'Wire Image and Sound into your output.',
    ],
    needs: [
      { input: 'clips', hint: 'The video clips to arrange.' },
    ],
    seeAlso: ['media-in', 'image-out'],
  },
  inputs: {
    clips: { type: 'image', multi: true, lazy: true, label: 'Clips' },
    sounds: { type: 'audio', multi: true, label: 'Sounds' },
    transitions: { type: 'image', multi: true, lazy: true, afterSlot: true, label: 'Transitions' },
  },
  outputs: {
    image: { type: 'image', label: 'Image' },
    audio: { type: 'audio', label: 'Sound' },
    // The early part: what a custom transition is built from. Hidden until a wire leaves them, so the face of an old project is unchanged.
    outgoing: { type: 'image', slot: true, label: 'Outgoing', visibleIf: () => false },
    incoming: { type: 'image', slot: true, label: 'Incoming', visibleIf: () => false },
    progress: { type: 'number', slot: true, label: 'Progress', visibleIf: () => false },
  },
  params: {
    edit: { type: 'json', default: { clips: [] }, label: 'Edit', hint: 'The clips on the tracks. Edited in the editor (Open editor in the inspector).' },
    setsLength: { type: 'bool', default: false, label: 'Set project length', hint: 'The whole project (playback and export) becomes exactly as long as this edit.' },
    fitLoop: {
      type: 'bool',
      default: false,
      label: 'Fit to loop',
      aka: ['Whole loops', 'Round to the loop'],
      hint: 'Rounds the project length to the nearest whole number of loops, so repeating things end cleanly. Needs a Loop length that is different from the project length.',
      visibleIf: (p) => !!p.setsLength,
    },
    fit: {
      type: 'enum',
      default: 'contain',
      options: [
        { value: 'contain', label: 'Fit inside' },
        { value: 'cover', label: 'Fill' },
        { value: 'stretch', label: 'Stretch' },
      ],
      label: 'Clip fit',
    },
    background: { type: 'color', default: [0, 0, 0, 0], label: 'Background', perPixel: true, hint: 'Shown where no clip covers the frame. Transparent by default. Wire a picture to paint it pixel by pixel.' },
  },
  summary: (p) => {
    const e = normalizeEdit(p.edit);
    const n = e.clips.filter((c) => c.kind === 'video' || !c.link).length;
    const tn = e.transitions?.length ?? 0;
    return `${n} clip${n === 1 ? '' : 's'} · ${formatTime(editEnd(e))}${tn > 0 ? ` · ${tn} transition${tn === 1 ? '' : 's'}` : ''}`;
  },
  projectLength: (p, project) => {
    if (!p.setsLength) return null;
    const end = editEnd(normalizeEdit(p.edit));
    if (!(end > 0)) return null;
    // without its own loop length the loop IS the project length: fitting to it would chase its own tail
    const loop = p.fitLoop ? validLoopLength(project?.loopLength) : undefined;
    return loop === undefined ? end : fittedLength(end, loop);
  },
  async render(ctx) {
    const edit = normalizeEdit(ctx.params.edit);
    const { fit, background } = ctx.params;
    const { width, height, unit } = ctx.canvas;
    const t = ctx.time.seconds;
    const gpu = ctx.gpu;
    const size = { width, height, unit };

    if (ctx.part === 'slot') return earlyPart(ctx, edit, t, fit, size);

    // Only what is on screen now is evaluated (the input is lazy): off-screen sources cost nothing.
    // A custom transition running now whose frame is wired and has a picture: its picture stands in for the incoming clip's place in the
    // stack, and its two clips are not drawn. Otherwise (no transition, unwired, not finished) it is today's overlap behaviour exactly.
    const layers: { image: ImageValue; weight: number }[] = [];
    const tr = transitionAt(edit, t);
    const custom = tr ? await ctx.pull('transitions', { wire: tr.tr.source }) : null;
    if (tr && custom) {
      const entries: { clip: EditClip; local: number; weight: number; custom: boolean }[] = activeVideo(edit, t)
        .filter((a) => a.clip.id !== tr.outgoing.id && a.clip.id !== tr.incoming.id)
        .map((a) => ({ clip: a.clip, local: a.local, weight: a.weight, custom: false }));
      entries.push({ clip: tr.incoming, local: 0, weight: transitionWeight(tr, t), custom: true });
      entries.sort((a, b) => a.clip.track - b.clip.track || a.clip.start - b.clip.start);
      for (const e of entries) {
        if (e.custom) layers.push({ image: custom, weight: e.weight });
        else {
          const image = await ctx.pull('clips', { seconds: e.local, wire: e.clip.source });
          if (image) layers.push({ image, weight: e.weight });
        }
      }
    } else {
      for (const a of activeVideo(edit, t)) {
        const image = await ctx.pull('clips', { seconds: a.local, wire: a.clip.source });
        if (image) layers.push({ image, weight: a.weight });
      }
    }

    // One clip, fully opaque, already the frame size, nothing behind it: hand it on untouched.
    if (layers.length === 1 && layers[0].weight >= 0.999 && layers[0].image.width === width && layers[0].image.height === height && !wiredColor(ctx, 'background') && background[3] <= 0) {
      return { image: layers[0].image };
    }

    const cs = colorSources(ctx, ['background']);
    let acc = gpu.pass({
      label: 'edit-background',
      size,
      textures: { ...cs.textures },
      uniforms: { ...cs.uniforms },
      wgsl: cs.wgsl + /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f { let bg = background_at(uv); return vec4f(bg.rgb * bg.a, bg.a); }`,
    });
    for (const { image: fg, weight } of layers) acc = layerOver(gpu, acc, fg, weight, fit, size);
    return { image: acc };
  },

  audio: defineAudio({
    perWire: true,
    loadAssetsOnlyWhenWired: true,
    assets: (p) => [...new Set(normalizeEdit(p.edit).clips.filter((c) => c.kind === 'audio' && c.asset && !c.mute).map((c) => c.asset as string))],
    create: () => ({ src: null as unknown, clips: [] as SoundClip[] }),
    process(st, io) {
      if (st.src !== io.params.edit) {
        st.src = io.params.edit;
        st.clips = soundClips(normalizeEdit(io.params.edit));
      }
      const n = io.frames;
      const sr = io.sampleRate;
      const t0 = io.time.seconds;
      const t1 = t0 + n / sr;
      const [ol, or] = io.out.audio;
      const wires = io.inWires?.sounds;
      for (const s of st.clips) {
        const c = s.clip;
        if (t1 <= c.start || t0 >= clipEnd(c)) continue;
        if (c.asset) {
          // A file's own sound, read at the clip's offset (linear interpolation).
          if (!io.time.playing) continue;
          const a = io.assets.get(c.asset);
          if (!a || a.frames < 2) continue;
          const last = a.frames - 1;
          for (let i = 0; i < n; i++) {
            const t = t0 + i / sr;
            const g = soundWeightAt(s, t);
            if (g <= 0) continue;
            const pos = (c.in + (t - c.start)) * a.sampleRate;
            const i0 = Math.floor(pos);
            if (i0 < 0 || i0 >= last) continue;
            const f = pos - i0;
            ol[i] += (a.left[i0] * (1 - f) + a.left[i0 + 1] * f) * g;
            or[i] += (a.right[i0] * (1 - f) + a.right[i0 + 1] * f) * g;
          }
        } else {
          // A wired live source: gated and faded in place.
          const w = wires?.[c.source];
          if (!w) continue;
          for (let i = 0; i < n; i++) {
            const g = soundWeightAt(s, t0 + i / sr);
            if (g <= 0) continue;
            ol[i] += w[0][i] * g;
            or[i] += w[1][i] * g;
          }
        }
      }
    },
  }),
});
