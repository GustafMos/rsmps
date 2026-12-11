import { defineNode } from '../../define';

const FACING: Record<string, [number, number, number]> = {
  down: [0, -1, 0],
  up: [0, 1, 0],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  toward: [0, 0, 1],
};
const NAMES: Record<string, string> = { down: 'down', up: 'up', left: 'left', right: 'right', toward: 'toward you' };

/** The unit direction (x right, y up, z toward the viewer) a Facing Mask looks for. */
export function facingDirection(p: { facing: string; angle: number; tilt: number }): [number, number, number] {
  if (p.facing !== 'custom') return FACING[p.facing] ?? FACING.down;
  const a = (p.angle * Math.PI) / 180;
  const t = (p.tilt * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(t), Math.cos(a) * Math.cos(t), Math.sin(t)];
}

export default defineNode({
  id: 'facing-mask',
  title: 'Facing Mask',
  category: 'mask',
  description:
    'Picks the parts of a picture that face a direction, using a normal map: the undersides of things, their tops, or their left or right sides. Use the mask to put any effect only on those parts. Flat areas are left out unless you pick Toward you.',
  guide: {
    does: 'Picks the parts of a picture that face a direction (the undersides, the tops, one side), using a normal map.',
    steps: [
      'Wire a normal map into Normal map. Make one with a Normal Map node: for a photo, feed it a Depth from Picture result and set Height from to Depth map.',
      'Pick which way the parts should face: Down, Up, Left, Right or Toward you.',
      'Make Width bigger to take in more of the surface, and Softness bigger for a gentler edge.',
      'Wire the Mask output into the Mask socket of an effect to limit it to those parts.',
    ],
    needs: [{ input: 'normals', hint: 'Wire a normal map here (Normal Map node).' }],
    seeAlso: ['normal-map', 'depth-estimate', 'mask-feather'],
  },
  keywords: ['underside', 'bottom', 'top', 'side', 'facing', 'normals', 'direction', 'lit side', 'slope', 'normal map mask', 'facing ratio'],
  inputs: { normals: { type: 'image', required: true, label: 'Normal map' } },
  outputs: { mask: { type: 'mask', label: 'Mask' } },
  params: {
    facing: {
      type: 'enum',
      default: 'down',
      label: 'Facing',
      hint: 'Which way the picked parts point. Down = undersides, Up = tops.',
      options: [
        { value: 'down', label: 'Down' },
        { value: 'up', label: 'Up' },
        { value: 'left', label: 'Left' },
        { value: 'right', label: 'Right' },
        { value: 'toward', label: 'Toward you' },
        { value: 'custom', label: 'Custom' },
      ],
    },
    angle: { type: 'number', default: 180, min: 0, max: 360, step: 1, unit: 'deg', label: 'Direction', hint: 'Compass angle: 0 = up, 90 = right, 180 = down, 270 = left.', visibleIf: (p) => p.facing === 'custom' },
    tilt: { type: 'number', default: 0, min: 0, max: 90, step: 1, unit: 'deg', label: 'Toward you', hint: '0 = along the picture, 90 = straight at you.', visibleIf: (p) => p.facing === 'custom' },
    width: { type: 'number', default: 80, min: 1, max: 180, step: 1, unit: 'deg', label: 'Width', hint: 'How wide the range of directions is. Bigger takes in more of the surface.' },
    softness: { type: 'number', default: 25, min: 0, max: 90, step: 1, unit: 'deg', label: 'Softness', hint: 'How gently the edge of the range fades out.' },
    convention: {
      type: 'enum',
      default: 'opengl',
      label: 'Green channel',
      group: 'Format',
      hint: 'Use the same as the Normal Map node that made the picture. OpenGL: green points up. DirectX: green points down.',
      options: [
        { value: 'opengl', label: 'OpenGL, Y up' },
        { value: 'directx', label: 'DirectX, Y down' },
      ],
    },
  },
  summary: (p, wired) => (wired && !wired.has('normals') ? 'Wire a normal map here (Normal Map node)' : `Facing ${p.facing === 'custom' ? `${Math.round(p.angle)}°` : NAMES[p.facing] ?? p.facing} · ${Math.round(p.width)}° wide`),
  render(ctx) {
    const p = ctx.params;
    const d = facingDirection(p);
    const mask = ctx.gpu.passMask({
      label: 'facing-mask',
      size: ctx.in.normals,
      uniforms: {
        dir: d,
        halfW: (p.width / 2) * (Math.PI / 180),
        halfS: (p.softness / 2) * (Math.PI / 180),
        yFlip: p.convention === 'directx' ? -1 : 1,
      },
      textures: { src: ctx.in.normals },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = unpremul(textureSampleLevel(src, smp, uv, 0.0));
  var n = c.rgb * 2.0 - 1.0;
  n.y = n.y * u.yFlip;
  let len = length(n);
  if (c.a < 0.01 || len < 0.05) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let a = acos(clamp(dot(n / len, normalize(u.dir.xyz)), -1.0, 1.0));
  let lo = u.halfW - u.halfS;
  let hi = max(u.halfW + u.halfS, lo + 0.0001);
  return vec4f(vec3f(1.0 - smoothstep(lo, hi, a)), 1.0);
}`,
    });
    return { mask };
  },
});
