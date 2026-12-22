import { defineNode } from '../../define';
import { rad } from '../../lib/copy-wgsl';
import { EDGE_WGSL } from '../../lib/util-wgsl';
import { rateClock, rateTurns } from '../../lib/rate-clock';

const EDGES = { square: 0, saw: 1, triangles: 2 } as const;
const OUTSIDE = { repeat: 2, mirror: 3, clear: 0 } as const;

/**
 * Fragment Grid: the picture is cut into a grid of tiles and every tile shows its own shifted / squeezed / rotated copy of the picture, so the
 * subject repeats in steps (fragmented typography posters). One fragment pass, an inverse map from the output pixel to a source position.
 * Animation: `speed` is whole wobbles per loop (sin / cos of 2 pi x speed x phase plus a per-tile phase), so it loops by construction.
 */
export default defineNode({
  id: 'fragment-grid',
  title: 'Fragment Grid',
  category: 'transform',
  description:
    'Cuts a picture (or lettering from a Text node) into a grid of tiles. Each tile shows a shifted, squeezed or rotated copy of the picture, so the subject repeats in steps across the tiles, with straight, sawtooth or triangle edges. Wobbles in a perfect loop. Tile material Glass turns every tile into a pane of beveled glass: the ground edges bend the picture sharply, catch the light at the top left and fall into shade at the bottom right.',
  guide: {
    does: 'Cuts a picture or a word into a grid of tiles. Each tile shows its own shifted, squeezed or rotated copy, so the subject repeats in steps, like fragmented lettering on a poster.',
    steps: [
      'Wire a picture, or a Text node for fragmented lettering, into Image.',
      'Change Tiles across, Squeeze and Grid shift until it looks right.',
      'Rotate tiles, Random motion and Speed make it move.',
      'Set Tile material to Glass for tiles that look like cut glass; Refraction and Bevel then appear.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture or a Text node here.' }],
    seeAlso: ['kaleidoscope', 'array'],
  },
  keywords: ['fragment', 'fragmented', 'tiles', 'grid', 'mosaic', 'shards', 'typography', 'glitch', 'repeat', 'stepped', 'sawtooth', 'slices', 'glass', 'glassy', 'fluted', 'reeded', 'bevel', 'refraction'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    tiles: { type: 'number', default: 10, min: 1, max: 80, softMax: 40, step: 1, integer: true, label: 'Tiles across', hint: 'How many tiles fit across the picture. Rows follow so the tiles stay square.' },
    squeeze: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Squeeze', hint: '0 = the picture looks normal. 1 = every tile shows the same piece. In between, the subject repeats and shrinks in steps.' },
    shiftX: { type: 'number', default: 0.15, min: -1, max: 1, step: 0.01, label: 'Grid shift X', hint: 'Each column further from the center slides its piece sideways by this much of a tile.' },
    shiftY: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Grid shift Y', hint: 'Each row further from the center slides its piece up or down by this much of a tile.' },
    stretchY: { type: 'number', default: 1, min: 0.1, max: 4, step: 0.01, label: 'Stretch Y', hint: 'Squashes (below 1) or stretches (above 1) what each tile shows, up and down.' },
    zoom: { type: 'number', default: 1, min: 0.1, max: 8, step: 0.01, label: 'Zoom in tiles', hint: 'Makes what each tile shows bigger or smaller.' },
    rotation: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Rotate tiles', hint: 'Turns what each tile shows around the middle of the tile.' },
    edges: {
      type: 'enum',
      default: 'saw',
      label: 'Edges',
      hint: 'Square: plain tiles. Sawtooth / Triangles: each tile is cut along a diagonal and its second half is shifted, giving jagged edges.',
      options: [
        { value: 'square', label: 'Square' },
        { value: 'saw', label: 'Sawtooth' },
        { value: 'triangles', label: 'Triangles' },
      ],
    },
    random: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Random motion', hint: 'How much every tile is nudged and turned on its own. 0 = none.' },
    speed: { type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Speed', hint: 'Wobbles per loop (whole) or per second; 0 = still.' },
    material: {
      type: 'enum',
      default: 'flat',
      label: 'Tile material',
      hint: 'Flat: plain tiles. Glass: every tile is a pane of beveled glass. Its ground edges bend the picture sharply, bright at the top left and dark at the bottom right, with a reflection across the middle. The glass also shows over see-through parts.',
      options: [
        { value: 'flat', label: 'Flat' },
        { value: 'glass', label: 'Glass' },
      ],
    },
    refraction: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Refraction', hint: 'How much the glass bends the picture behind it, most of all in the beveled edges. 0 = no bending.', visibleIf: (p) => p.material === 'glass' },
    bevel: { type: 'number', default: 0.12, min: 0.02, max: 0.5, step: 0.01, label: 'Bevel', hint: 'How wide the ground edge of each glass tile is, as a share of the tile.', visibleIf: (p) => p.material === 'glass' },
    centre: { advanced: true, type: 'vec2', default: [0.5, 0.5], unit: 'norm', min: -1, max: 2, step: 0.005, label: 'Center', hint: 'The tile grid and the Squeeze are centered here.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number gives another random pattern.' },
    outside: {
      advanced: true,
      type: 'enum',
      default: 'mirror',
      label: 'Past the edge',
      hint: 'What a tile shows when it looks past the edge of the picture.',
      options: [
        { value: 'repeat', label: 'Repeat' },
        { value: 'mirror', label: 'Mirror' },
        { value: 'clear', label: 'Clear' },
      ],
    },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a picture or text into Image';
    const e = p.edges === 'saw' ? 'sawtooth' : p.edges === 'triangles' ? 'triangles' : 'square';
    return `${p.tiles} tiles · ${e} · squeeze ${Math.round((p.squeeze as number) * 100) / 100}`;
  },
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const animated = p.speed !== 0;
    const turns = animated ? rateTurns(rateClock(ctx.time, p, 'speed')) : 0;
    const image = ctx.gpu.pass({
      label: 'fragment-grid',
      size: src,
      textures: { src },
      uniforms: {
        tiles: Math.max(1, Math.round(p.tiles)),
        squeeze: p.squeeze,
        shift: [p.shiftX, p.shiftY],
        stretchY: Math.max(0.01, p.stretchY),
        zoom: Math.max(0.01, p.zoom),
        ang: rad(p.rotation),
        edges: EDGES[p.edges as keyof typeof EDGES] ?? 1,
        // Speed alone sways the tiles gently, so it does something even with Random motion at 0
        amount: p.random > 0 ? p.random : animated ? 0.12 : 0,
        theta: Math.PI * 2 * turns,
        seed: Math.round(p.seed),
        ctr: [p.centre[0] * src.width, p.centre[1] * src.height],
        glass: p.material === 'glass' ? 1 : 0,
        refr: p.refraction,
        bevelW: Math.max(0.005, p.bevel),
        outside: OUTSIDE[p.outside as keyof typeof OUTSIDE] ?? 3,
      },
      wgsl: /* wgsl */ `
${EDGE_WGSL}
fn hsh(i: vec2i, k: u32) -> f32 {
  var h = u32(i.x) * 374761393u + u32(i.y) * 668265263u + k * 2246822519u + u32(u.seed) * 3266489917u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = h ^ (h >> 16u);
  h = (h ^ (h >> 15u)) * 2246822519u;
  h = h ^ (h >> 13u);
  return f32(h & 65535u) / 65535.0;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let tw = u.size.x / u.tiles;
  let rel = (px - u.ctr) / tw;
  let cell = floor(rel);
  let ij = vec2i(cell);
  let off = cell + vec2f(0.5);              // tile centre, in tiles from the center
  let tc = u.ctr + off * tw;
  var l = px - tc;
  // jagged edges: split the tile along a diagonal, the second half reads from half a tile further on
  var hs = vec2f(0.0);
  if (u.edges > 0.5) {
    let dir = select(1.0, select(-1.0, 1.0, ((ij.x + ij.y) & 1) == 0), u.edges > 1.5);
    if (dir * l.x + l.y > 0.0) { hs = vec2f(0.5 * tw * dir, 0.0); }
  }
  // per-tile wobble and turn
  let r1 = hsh(ij, 1u); let r2 = hsh(ij, 2u); let r3 = hsh(ij, 3u);
  let a = u.amount;
  let wob = a * tw * vec2f(sin(u.theta + TAU * r1), sin(u.theta + TAU * r2 + 1.3));
  let turn = u.ang + a * 0.8 * sin(u.theta + TAU * r3);
  let c = cos(turn); let s = sin(turn);
  var q = vec2f(l.x * c + l.y * s, -l.x * s + l.y * c);
  q = vec2f(q.x / u.zoom, q.y / (u.zoom * u.stretchY));
  let base = u.ctr + (tc - u.ctr) * (1.0 - u.squeeze) + off * u.shift * tw;
  var rd = base + q + wob + hs;
  let om = i32(u.outside + 0.5);
  if (u.glass < 0.5) { return edgeSample(src, rd, om, true); }
  // Glass: every piece (a tile, or each half of a cut tile) is a pane with a flat middle and a ground bevel round it. A bevel is a flat
  // facet: it bends the picture by one steady amount, so the picture jumps at the ridge. That jump is what reads as glass.
  let hw = 0.5 * tw;
  var de = hw + l.x; var nrm = vec2f(-1.0, 0.0);                  // the nearest edge of the piece: distance and direction outward
  if (hw - l.x < de) { de = hw - l.x; nrm = vec2f(1.0, 0.0); }
  if (hw + l.y < de) { de = hw + l.y; nrm = vec2f(0.0, -1.0); }
  if (hw - l.y < de) { de = hw - l.y; nrm = vec2f(0.0, 1.0); }
  if (u.edges > 0.5) {
    let dir = select(1.0, select(-1.0, 1.0, ((ij.x + ij.y) & 1) == 0), u.edges > 1.5);
    let k = (dir * l.x + l.y) * 0.70710678;                      // signed distance to the cut
    if (abs(k) < de) { de = abs(k); nrm = vec2f(dir, 1.0) * 0.70710678 * select(1.0, -1.0, k > 0.0); }
  }
  let bw = max(u.bevelW * tw, 2.0);
  let facet = 1.0 - smoothstep(bw - 0.6, bw + 0.6, de);
  // the pane itself is never perfectly level: each one shifts what is behind it a little its own way
  let tilt = (vec2f(hsh(ij, 5u), hsh(ij, 6u)) - 0.5) * u.refr * 0.16 * tw;
  let bend = -nrm * u.refr * 0.55 * tw;
  let flatc = edgeSample(src, rd + tilt, om, true);
  let fg = edgeSample(src, rd + tilt + bend, om, true);
  let fr = edgeSample(src, rd + tilt + bend * 0.93, om, true);   // glass splits colors where it bends most
  let fb = edgeSample(src, rd + tilt + bend * 1.07, om, true);
  var col = mix(flatc, vec4f(fr.r, fg.g, fb.b, max(fg.a, max(fr.a, fb.a))), facet);
  // light from the top left: each facet is evenly lit or shaded by the way it faces
  let face = dot(nrm, vec2f(-0.6, -0.8));
  var lit = facet * max(face, 0.0) * 0.30;
  var dark = facet * max(-face, 0.0) * 0.42;
  // the ridge catches a thin line of light, the joint between panes is a thin dark line
  let lw = max(tw * 0.008, 0.75);
  lit += (1.0 - smoothstep(lw * 0.5, lw * 0.5 + 1.0, abs(de - bw))) * (0.22 + 0.45 * max(face, 0.0));
  dark = max(dark, (1.0 - smoothstep(lw * 0.5, lw * 0.5 + 1.0, de)) * 0.6);
  // a window's reflection: a wide and a narrow slanted band with clear edges, on the flat middle only, a little different on each pane
  let sx = (l.x + l.y * 0.55) / tw + (hsh(ij, 7u) - 0.5) * 0.5;
  let aa = 1.5 / tw;
  let band = smoothstep(-0.20 - aa, -0.20 + aa, sx) * (1.0 - smoothstep(0.04 - aa, 0.04 + aa, sx)) + smoothstep(0.10 - aa, 0.10 + aa, sx) * (1.0 - smoothstep(0.15 - aa, 0.15 + aa, sx));
  lit += (1.0 - facet) * (0.03 + band * mix(0.13, 0.03, clamp(l.y / tw + 0.5, 0.0, 1.0)));
  // the light and the shade belong to the glass, so they show over see-through parts of the picture too
  lit = min(lit, 1.0);
  let shaded = vec4f(col.rgb * (1.0 - dark), dark + col.a * (1.0 - dark));
  return vec4f(vec3f(lit) + shaded.rgb * (1.0 - lit), lit + shaded.a * (1.0 - lit));
}`,
    });
    return { image };
  },
});
