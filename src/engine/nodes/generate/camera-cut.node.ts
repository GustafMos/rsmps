import { defineNode } from '../../define';
import { parseCuts, shotAt, type Cut } from '../../lib/shot-cuts';
import type { CameraValue } from '../../types';

/** `b` seen `t` of the way from `a` (a dissolve-like move between two cameras; the lens kind is `b`'s). */
function between(a: CameraValue, b: CameraValue, t: number): CameraValue {
  const num = (x: number, y: number) => x + (y - x) * t;
  const vec = <V extends readonly number[]>(x: V, y: V) => x.map((v, i) => num(v, y[i])) as unknown as V;
  return { ...b, fov: num(a.fov, b.fov), orthoSize: num(a.orthoSize, b.orthoSize), position: vec(a.position, b.position), target: vec(a.target, b.target), roll: num(a.roll, b.roll), shift: a.shift && b.shift ? vec(a.shift, b.shift) : b.shift };
}

/** The frames at which the camera jumps: every change of camera in the list, unless a blend softens them. */
function jumps(cuts: readonly Cut[]): number[] {
  return cuts.slice(1).filter((c, i) => c.camera !== cuts[i].camera).map((c) => c.frame);
}

export default defineNode({
  id: 'camera-cut',
  title: 'Camera Cut',
  category: 'generate',
  description:
    'Switches between several cameras over time, like cuts in a film: wire the cameras in, list when each one takes over, and wire the result into a 3D Scene. Motion blur, echoes and frame blending never mix two shots across a hard cut.',
  keywords: ['cut', 'cuts', 'switch camera', 'multi camera', 'shots', 'shot list', 'edit', 'angles', 'vision mixer'],
  guide: {
    does: 'Plays one camera after another, so one scene is seen from several shots.',
    steps: [
      'Wire two or more 3D Cameras (or Path Cameras) into Cameras, then wire the output into the Camera socket of a 3D Scene.',
      'Write the Shot list, one line each: seconds, then the camera, e.g. "0 1", "4 2", "7 1". Left empty, the time is split evenly.',
      'Raise Blend to glide from one camera to the next instead of cutting.',
    ],
    needs: [{ input: 'cameras', hint: 'Wire at least one camera (3D Camera or Path Camera) into Cameras.' }],
    seeAlso: ['camera', 'path-camera', 'scene-3d'],
  },
  inputs: { cameras: { type: 'camera', multi: true, label: 'Cameras', addLabel: '+ add camera' } },
  outputs: { camera: { type: 'camera', label: 'Camera' } },
  params: {
    cuts: {
      type: 'string',
      multiline: true,
      default: '',
      label: 'Shot list',
      hint: 'One shot per line: the second it starts, then the camera number (1 = first wired) or a name of your own, e.g. "0 wide", "7 feet". Names go to the cameras in the order they first appear. Empty = equal shots.',
    },
    blend: { type: 'number', default: 0, min: 0, max: 10, softMax: 2, step: 0.05, unit: 's', label: 'Blend', hint: '0 = hard cut. Longer glides from the old camera to the new one.' },
  },
  summary: (p) => {
    const n = p.cuts.split(/[\n,;]+/).filter((l) => /^\s*\.?\d/.test(l)).length;
    return `${n ? `${n} shot${n === 1 ? '' : 's'}` : 'equal shots'} · ${p.blend > 0 ? `${p.blend}s blend` : 'hard cuts'}`;
  },
  cutFrames: (p, info) => (p.blend > 0 ? [] : jumps(parseCuts(p.cuts, info.wires('cameras'), info.duration, info.fps))),
  render(ctx) {
    const p = ctx.params;
    const cameras = ((ctx.in.cameras ?? []) as (CameraValue | null)[]).filter((c): c is CameraValue => !!c);
    if (!cameras.length) return { camera: null };
    const { fps, duration } = ctx.time;
    // Motion blur asks for moments between frames: they belong to the shot of the frame they are closest to.
    const frame = Math.round(ctx.time.frame);
    const cuts = parseCuts(p.cuts, cameras.length, duration, fps);
    const at = shotAt(cuts, frame);
    let camera = cameras[cuts[at].camera] ?? cameras[0];
    const since = (ctx.time.frame - cuts[at].frame) / fps;
    if (at > 0 && p.blend > 0 && since < p.blend) {
      const u = Math.max(0, since / p.blend);
      camera = between(cameras[cuts[at - 1].camera] ?? cameras[0], camera, u * u * (3 - 2 * u));
    }
    return { camera };
  },
});
