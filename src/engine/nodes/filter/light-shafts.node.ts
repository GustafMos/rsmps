import { defineNode } from '../../define';
import { livePage } from '../../lib/device-class';
import { rateClock, rateTurns } from '../../lib/rate-clock';

export default defineNode({
  id: 'light-shafts',
  title: 'Light Shafts',
  category: 'filter',
  description:
    'Thin shafts of light falling from a sun or moon across the picture, gathered in a few places. Drifting smoke breaks them up and they pass more where the picture is bright towards the light.',
  keywords: ['god rays', 'rays', 'sun beams', 'moonlight', 'volumetric light', 'crepuscular', 'sunburst', 'glow', 'atmosphere'],
  guide: {
    does: 'Adds shafts of light from a chosen point across the picture.',
    steps: [
      'Wire a picture into Image. Shafts fall from the top right.',
      'Move Light position to your sun or moon.',
      'Drag Amount and Length until it feels right.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture the light falls on.' }],
    seeAlso: ['bloom', 'glow', 'cloud-tunnel'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['amount'],
  params: {
    at: { type: 'vec2', default: [0.74, 0.16], min: -0.5, max: 1.5, step: 0.01, label: 'Light position', hint: 'From the left, from the top. It may lie outside the picture.' },
    amount: { type: 'number', default: 0.34, min: 0, max: 1.5, step: 0.01, label: 'Amount' },
    length: { type: 'number', default: 1.7, min: 0.2, max: 3, step: 0.01, label: 'Length', hint: 'Part of the picture height.' },
    color: { type: 'color', default: [1, 0.95, 0.9, 1], label: 'Color' },
    fromPicture: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Picture color', hint: '0 = the set colour, 1 = the colour of the picture toward the light.' },
    smoke: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Smoke', hint: 'How much drifting smoke breaks the shafts. 0 = clean beams.' },
    shimmer: { type: 'number', default: 1, min: 0, max: 8, step: 1, integer: true, unit: 'cycles', label: 'Shimmer', hint: 'How often the shafts breathe in one loop. 0 = still.' },
    vignette: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Vignette', hint: 'Darker corners, in the same pass as the light: cheaper than a second node on a web page.' },
    grain: { advanced: true, type: 'number', default: 0, min: 0, max: 0.3, step: 0.005, label: 'Grain', hint: 'Fine film noise, in the same pass as the light.' },
    soft: { advanced: true, type: 'bool', default: false, label: 'Soft sheets', hint: 'Broad soft sheets of light instead of thin beams.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 999, step: 1, integer: true, label: 'Seed' },
  },
  summary: (p) => `${Math.round(p.amount * 100)}%`,
  render(ctx) {
    const p = ctx.params;
    const vig = p.vignette > 0 ? p.vignette : 0;
    const grain = p.grain > 0 ? p.grain : 0;
    if (p.amount <= 0 && !vig && !grain) return { image: ctx.in.image };
    const turn = p.shimmer > 0 ? rateTurns(rateClock(ctx.time, p, 'shimmer')) * Math.PI * 2 : 0;
    const uniforms = {
      at: p.at,
      amount: p.amount,
      len: p.length,
      color: [p.color[0], p.color[1], p.color[2]],
      fromPicture: p.fromPicture,
      smoke: p.smoke,
      circ: [Math.cos(turn), Math.sin(turn)],
      seed: p.seed,
    };
    // (a live page takes half as many steps toward the light: all soft, not seen)
    const steps = livePage(ctx.gpu.device) ? 6 : 12;
    const beams = p.soft
      ? `  // two soft sheets of noise round the light, where they cross a shaft shows
  let wide = vnoise3(vec3f(dir * 2.5 + s, u.circ.x * 0.35)) * 0.65 + vnoise3(vec3f(dir * 5.5 + s.yx, u.circ.y * 0.5)) * 0.35;
  let fine = vnoise3(vec3f(dir * 10.0 + s + 11.0, u.circ.y * 0.6)) * 0.65 + vnoise3(vec3f(dir * 21.0 + s + 23.0, u.circ.x * 0.7)) * 0.35;
  var sh = smoothstep(0.18, 0.55, wide * fine) * smoothstep(u.len, 0.1, r) * smoothstep(0.02, 0.2, r);`
      : `  // thin beams, gathered in a few places around the light
  let gather = smoothstep(0.42, 0.66, vnoise3(vec3f(dir * 2.3 + s, u.circ.x * 0.35)));
  let thin = vnoise3(vec3f(dir * 17.0 + s.yx + 11.0, u.circ.y * 0.45)) * 0.62 + vnoise3(vec3f(dir * 43.0 + s + 23.0, u.circ.x * 0.6)) * 0.38;
  var sh = smoothstep(0.5, 0.78, thin) * mix(0.12, 1.0, gather) * smoothstep(u.len, 0.1, r) * smoothstep(0.02, 0.2, r);`;
    const shafts = /* wgsl */ `
fn shafts(uv: vec2f) -> vec3f {
  let asp = vec2f(u.size.x / u.size.y, 1.0);
  let p = (uv - u.at) * asp;
  let r = length(p);
  let dir = p / max(r, 0.0001);
  let s = vec2f(u.seed * 7.31, u.seed * 3.17);
${beams}
  // smoke drifting through them: here a beam shows, there it is swallowed
  let at = uv * asp * 3.6 + s + u.circ * 0.3;
  let puffs = vnoise3(vec3f(at, 0.0)) * 0.65 + vnoise3(vec3f(at * 2.7 + 5.0, u.circ.y * 0.3)) * 0.35;
  sh *= 1.0 - u.smoke * smoothstep(0.36, 0.66, puffs);
  // the way toward the light: bright sky lets it through, dark shapes break it
  var through = 0.0;
  var glow = vec3f(0.0);
  for (var i = 0; i < ${steps}; i++) {
    let q = mix(uv, u.at, (f32(i) + 0.5) / ${steps + steps / 6}.0);
    let c = textureSampleLevel(src, smp, q, 0.0).rgb;
    through += dot(c, vec3f(0.3, 0.6, 0.1));
    glow += c;
  }
  through /= ${steps}.0;
  glow /= ${steps}.0;
  let tone = mix(u.color, min(glow + 0.35, vec3f(1.0)), u.fromPicture);
  let add = sh * u.amount * mix(0.45, 1.35, smoothstep(0.1, 0.8, through)) * tone;
  return add;
}`;
    // the finish shares the last pass; the grain takes a new place about seven times a second, whole times in a loop
    const finish = vig || grain ? { vig, grain, shake: grain ? (ctx.time.phase * Math.max(1, Math.round(7 * ctx.time.loopSeconds))) % 1 : 0 } : null;
    const last = finish ? { ...uniforms, ...finish } : uniforms;
    const finishing = finish
      ? /* wgsl */ `
  c *= 1.0 - smoothstep(0.45, 0.95, length((uv - 0.5) * vec2f(1.1, 1.0))) * u.vig;
  c += (fract(sin(dot(floor(px) + u.shake * 91.0, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5) * u.grain * base.a;`
      : '';
    /** The light laid over the picture: it fills what is not yet white. */
    const lay = (add: string) => /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let base = textureSampleLevel(src, smp, uv, 0.0);
  let add = ${add} * max(vec3f(0.0), vec3f(1.0) - base.rgb);
  var c = base.rgb + add * base.a;${finishing}
  return vec4f(c, base.a);
}`;
    let image;
    if (!livePage(ctx.gpu.device)) image = ctx.gpu.pass({ label: 'light-shafts', size: ctx.in.image, textures: { src: ctx.in.image }, uniforms: last, wgsl: shafts + lay('shafts(uv)') });
    else {
      // a live page works the beams (all soft) out at half size
      const low = ctx.gpu.pass({
        label: 'light-shafts-low',
        size: { width: Math.max(1, ctx.in.image.width >> 1), height: Math.max(1, ctx.in.image.height >> 1), unit: ctx.in.image.unit / 2 },
        textures: { src: ctx.in.image },
        uniforms,
        wgsl: shafts + `
fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(shafts(uv), 1.0); }`,
      });
      image = ctx.gpu.pass({ label: 'light-shafts-lay', size: ctx.in.image, textures: { src: ctx.in.image, low }, ...(finish ? { uniforms: last } : {}), wgsl: lay('textureSampleLevel(low, smp, uv, 0.0).rgb') });
    }
    return { image };
  },
});
