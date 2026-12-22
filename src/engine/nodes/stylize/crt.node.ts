import { defineNode } from '../../define';
import { gaussianBlur } from '../filter/blur.node';
import { NO_GLITCH, TUBE_GLITCH_WGSL, TUBE_MOTION_WGSL, tubeMotion } from '../../lib/tube-motion';

export default defineNode({
  id: 'crt',
  title: 'CRT Basic',
  category: 'stylize',
  description: 'Old tube-television look in one node: curved screen, scanlines, RGB phosphor mask, glow and edge falloff.',
  guide: {
    does: 'Old tube-television look in one node: curved screen, scanlines, RGB phosphor mask, glow and edge falloff.',
    steps: [
      'Wire a picture into Image.',
      'You can also wire a mask into Mask (optional).',
      'Change Screen curvature, Scanlines and RGB phosphor mask in the panel until it looks right.',
      'Press play to see the tube move (Movement), and wire Image into Output to keep the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['crt-display', 'scanlines', 'analog-video'],
  },
  keywords: ['retro', 'television', 'monitor', 'tube', 'scanlines', 'curvature', 'phosphor', 'arcade', 'CRT (simple)', 'movement', 'flicker', 'refresh', 'alive'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    curvature: { type: 'number', default: 0.25, min: 0, max: 1, step: 0.01, label: 'Screen curvature' },
    scanlines: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Scanlines' },
    mask: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'RGB phosphor mask' },
    glow: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Glow' },
    lineSize: { type: 'number', default: 3, min: 1.5, max: 24, step: 0.5, unit: 'px', label: 'Line size', hint: 'Height of one scanline; the phosphor stripes use the same size.' },
    motion: { type: 'number', default: 0.5, absent: 0, min: 0, max: 1, step: 0.01, label: 'Movement', hint: 'Life in the tube: a rolling refresh, flicker and unsteady lines. 0 = a still screen.' },
    roll: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Refresh roll', aka: ['Rolling band'], hint: 'A soft bright band running down the screen. 0 = off; the shake and flicker stay.', visibleIf: (p) => (p.motion as number) > 0 },
    jitter: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Line jitter', aka: ['Shake'], hint: 'How much the lines shake. Above about 0.6 the set starts to misbehave: glitches come and go.', visibleIf: (p) => (p.motion as number) > 0 },
    blackCorners: { type: 'bool', default: true, label: 'Black outside' },
  },
  summary: (p) => `curve ${Math.round(p.curvature * 100)}% · lines ${Math.round(p.scanlines * 100)}%`,
  render(ctx) {
    const p = ctx.params;
    if (p.curvature <= 0 && p.scanlines <= 0 && p.mask <= 0 && p.glow <= 0 && p.motion <= 0) return { image: ctx.in.image };
    const glow = p.glow > 0 ? gaussianBlur(ctx.gpu, ctx.in.image, p.lineSize * 2.5) : ctx.in.image;
    const move = tubeMotion(ctx.time, { motion: p.motion, roll: p.roll, flicker: 0.5, jitter: p.jitter, grain: 0, rollCycles: 3 });
    const glitch = move && (move.glitch ?? NO_GLITCH);
    const image = ctx.gpu.pass({
      label: 'crt',
      size: ctx.in.image,
      textures: { src: ctx.in.image, glow },
      uniforms: {
        curve: p.curvature, scan: p.scanlines, mask: p.mask, glowAmt: p.glow, line: p.lineSize, black: p.blackCorners,
        ...(move && { frame: move.frame, turns: move.turns, head: move.head, roll: move.roll, jitter: move.jitter, flicker: move.flicker, flick: move.gain }),
        ...(glitch && { gTear: glitch.tear, gTearSeed: glitch.tearSeed, gFlag: glitch.flagging, gHold: glitch.holdShift, gLoose: glitch.holdLoose }),
      },
      wgsl: /* wgsl */ `${move ? TUBE_MOTION_WGSL : ''}${glitch ? TUBE_GLITCH_WGSL : ''}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let cc = uv * 2.0 - 1.0;
  let k = u.curve * 0.3;
  let w = cc * (1.0 + vec2f(cc.y * cc.y, cc.x * cc.x) * k);
  let wuv = w * 0.5 + 0.5;
  let edge = vec2f(0.01);
  let inside = smoothstep(vec2f(0.0), edge, wuv) * (1.0 - smoothstep(vec2f(1.0) - edge, vec2f(1.0), wuv));
  let cover = inside.x * inside.y;
  ${move ? 'let row0 = floor(px.y / u.line);\n  let at = wuv + vec2f(tubeJitter(row0, u.size.y / u.line, u.line / u.size.x, u.frame, u.turns, u.jitter), 0.0);' : 'let at = wuv;'}
  ${glitch ? 'let lh = u.line / u.size.x;\n  let held = tubeHold(wuv.y, u.gHold);\n  let hit = vec2f(at.x + tubeTear(wuv.y, lh, u.gTear, u.gTearSeed) + tubeFlag(held, lh, u.gFlag + 0.35 * u.gLoose, u.turns), held);' : 'let hit = at;'}
  let s = unpremul(textureSampleLevel(src, smp, clamp(hit, vec2f(0.0), vec2f(1.0)), 0.0));
  let g = unpremul(textureSampleLevel(glow, smp, clamp(hit, vec2f(0.0), vec2f(1.0)), 0.0));
  // scanlines: bright at the row centre, dark between rows (screen space)
  let row = 0.5 + 0.5 * cos(TAU * px.y / u.line);
  let scanMul = 1.0 - u.scan * (1.0 - row) * 0.9;
  // phosphor triads
  let idx = i32(floor(fract(px.x / (u.line * 1.5)) * 3.0));
  let tri = mix(vec3f(0.35), vec3f(1.0), vec3f(f32(idx == 0), f32(idx == 1), f32(idx == 2)));
  let maskMul = mix(vec3f(1.0), tri * (3.0 / (1.0 + 2.0 * 0.35)), u.mask);
  var col = s.rgb * scanMul * maskMul;
  col += g.rgb * g.a * u.glowAmt * 0.6;
  col *= 1.0 + 0.25 * (u.scan * 0.6 + u.mask * 0.6);
  col *= 1.0 - u.curve * 0.55 * smoothstep(0.55, 1.5, length(cc));
  ${move ? '// the gains are for linear light, col is display encoded\n  col *= pow(tubeRoll(wuv.y, u.head, u.roll) * u.flick * tubeShimmer(row0, u.frame, u.flicker), 1.0 / 2.2);' : ''}
  ${glitch ? 'col *= tubeBlank(held);' : ''}
  col = clamp(col, vec3f(0.0), vec3f(1.0));
  let lit = premul(vec4f(col, s.a));
  if (u.black > 0.5) { return mix(vec4f(0.0, 0.0, 0.0, 1.0), lit, cover); }
  return lit * cover;
}`,
    });
    return { image };
  },
});
