import { defineNode } from '../../define';
import { TEX_SEED_PARAM, TEX_SIZE_PARAM, TEX_WGSL, texSize } from '../../lib/gen-texture';

export default defineNode({
  id: 'texture-scratches',
  title: 'Texture Scratches',
  category: 'generate',
  description: 'Scratches that repeat without a seam: thin white strokes on black, for wear on metal, plastic, paint and glass.',
  guide: {
    does: 'Seamless scratches, white on black, for wear.',
    steps: [
      'It already works on its own. Set Count, Length and Direction; Spread 360 scatters them every way.',
      'Wire the Image into a Material Roughness map or Height map, or into Picture Math to add it to other wear.',
    ],
    seeAlso: ['texture-noise', 'picture-math'],
  },
  keywords: ['seamless', 'tileable', 'tiling', 'scratch', 'wear', 'scuffs', 'damage', 'brushed', 'metal', 'material', 'pbr', 'texture'],
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    count: { type: 'number', default: 160, min: 1, max: 2000, softMax: 600, step: 1, integer: true, label: 'Count' },
    length: { type: 'number', default: 0.22, min: 0.01, max: 0.75, step: 0.01, label: 'Length', hint: '1 would be as long as the picture is wide.' },
    width: { type: 'number', default: 2.5, min: 0.5, max: 16, softMax: 8, step: 0.1, label: 'Width', hint: 'In pixels of a 1024 picture.' },
    direction: { type: 'number', default: 20, min: 0, max: 360, step: 1, unit: 'deg', label: 'Direction' },
    spread: { type: 'number', default: 360, min: 0, max: 360, step: 1, unit: 'deg', label: 'Spread', hint: '0 = all the same way, 360 = every way.' },
    curve: { type: 'number', default: 0.25, min: 0, max: 1, step: 0.01, label: 'Curve' },
    seed: TEX_SEED_PARAM,
    size: TEX_SIZE_PARAM,
  },
  summary: (p) => `${p.count} · ${p.size} px`,
  render(ctx) {
    const p = ctx.params;
    const size = texSize(p.size);
    // strokes are dealt to a lattice of cells no narrower than a stroke, so a pixel only looks at its own cell and the eight around it
    const cells = Math.max(1, Math.min(32, Math.floor(1 / (p.length * 1.3))));
    const per = Math.min(200, Math.max(1, Math.round(p.count / (cells * cells))));
    const image = ctx.gpu.pass({
      label: 'texture-scratches',
      size,
      uniforms: { cells, per, len: p.length, width: (p.width * 0.5) / 1024, dir: (p.direction * Math.PI) / 180, spread: (p.spread * Math.PI) / 180, curve: p.curve, seed: p.seed },
      wgsl: TEX_WGSL + /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = i32(u.seed) * 7919 + 53;
  let cells = i32(u.cells + 0.5);
  let per = i32(u.per + 0.5);
  let g = uv * f32(cells);
  let c = vec2i(floor(g));
  let aa = 0.75 / u.size.x;
  var v = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let cell = c + vec2i(x, y);
      let w = vec2i(tw(cell.x, cells), tw(cell.y, cells));
      for (var k = 0; k < per; k++) {
        let q = s + k * 97;
        let mid = (vec2f(cell) + vec2f(th(w.x, w.y, q), th(w.x, w.y, q + 1))) / f32(cells);
        let half = u.len * 0.5 * (0.35 + 0.65 * th(w.x, w.y, q + 2));
        let a = u.dir + (th(w.x, w.y, q + 3) - 0.5) * u.spread;
        let t = vec2f(cos(a), -sin(a));
        let r = uv - mid;
        let along = dot(r, t);
        let e = clamp(along / half, -1.0, 1.0);
        let bend = (th(w.x, w.y, q + 4) - 0.5) * u.curve * half * 0.7;
        let side = dot(r, vec2f(-t.y, t.x)) - bend * (1.0 - e * e);
        let past = max(abs(along) - half, 0.0);
        // thinner and fainter toward the ends
        let taper = 1.0 - e * e * 0.85;
        let wd = u.width * taper * (0.5 + 0.8 * th(w.x, w.y, q + 5));
        let d = length(vec2f(side, past));
        let a1 = (1.0 - smoothstep(max(wd - aa, 0.0), wd + aa, d)) * min(wd / aa + 0.2, 1.0);
        v = max(v, a1 * (0.55 + 0.45 * th(w.x, w.y, q + 6)) * (0.55 + 0.45 * taper));
      }
    }
  }
  return vec4f(vec3f(v), 1.0);
}`,
    });
    return { image };
  },
});
