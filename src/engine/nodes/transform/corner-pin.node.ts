import { defineNode } from '../../define';
import { homography, invert3, isConvexQuad, isIdentityCorners, quadWinding, UNIT_QUAD, validCorners, type M3, type Pt } from '../../lib/warp';

/** What the node does with its four corners; null corners = nothing to do (untouched, or not usable). */
export function pinPlan(raw: unknown): { state: 'identity' | 'ok' | 'crossed'; corners: Pt[] } {
  const c = validCorners(raw) ?? UNIT_QUAD;
  if (isIdentityCorners(c)) return { state: 'identity', corners: c };
  if (!isConvexQuad(c)) return { state: 'crossed', corners: c };
  return { state: 'ok', corners: c };
}

/** The 3x3 that sends a position of the OUTPUT frame to a position of the INPUT picture. Null when the corners cannot make one. */
export function pinMatrix(corners: Pt[], direction: 'pin' | 'unpin'): M3 | null {
  const h = homography(UNIT_QUAD, corners);
  if (!h) return null;
  return direction === 'pin' ? invert3(h) : h;
}

/** Pins a picture onto four corners you drag on the picture: keystone, screen replacement, projection mapping. */
export default defineNode({
  id: 'corner-pin',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Corner Pin',
  category: 'transform',
  description: 'Drag the four corners of the picture to fit it onto a skewed surface: a wall, a screen, a box side. Perspective is kept straight.',
  keywords: ['perspective', 'four corners', 'quad warp', 'keystone', 'projection mapping', 'projector', 'map', 'screen replacement', 'distort', 'skew'],
  guide: {
    does: 'Moves the four corners of a picture anywhere you like, with true perspective, so it lines up with a wall, a screen or a projector surface.',
    steps: [
      'Wire a picture into Image and select this node. Four numbered handles appear on the picture.',
      'Drag each handle onto the corner of the surface you want to cover. Arrow keys nudge the selected handle.',
      'Switch on Show Guides to draw a grid and corner marks into the picture, so you can line it up on the real wall.',
      'Choose Unpin to do the opposite: pull a skewed surface in a photo flat.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture to pin here.' }],
    seeAlso: ['mesh-warp', 'edge-blend', 'test-pattern'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    corners: {
      type: 'json',
      default: [[0, 0], [1, 0], [1, 1], [0, 1]],
      label: 'Corners',
      hint: 'Four [x, y] points from 0 to 1 of the frame: top-left, top-right, bottom-right, bottom-left. They may go outside the frame (-0.5 to 1.5). Drag the handles on the picture instead of typing.',
    },
    interp: {
      type: 'enum',
      default: 'perspective',
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'bilinear', label: 'Bilinear' },
      ],
      label: 'Interpolation',
      hint: 'Perspective keeps straight lines straight in depth (a wall seen at an angle). Bilinear keeps rows and columns evenly spaced.',
    },
    direction: {
      type: 'enum',
      default: 'pin',
      options: [
        { value: 'pin', label: 'Pin' },
        { value: 'unpin', label: 'Unpin' },
      ],
      label: 'Direction',
      advanced: true,
      hint: 'Pin puts the picture into the four corners. Unpin takes what is inside the four corners and stretches it to fill the frame (straightens a photographed screen).',
    },
    soften: { type: 'number', default: 1, min: 0, max: 200, softMax: 50, step: 0.5, unit: 'px', label: 'Soften', advanced: true, hint: 'Soft edge of the pinned picture. 1 is a clean, smooth edge; 0 is a hard stair-stepped edge.' },
    guides: { type: 'bool', default: false, label: 'Show Guides', hint: 'Draws a grid, the outline and numbered-looking corner marks into the picture, so you see them on the wall while lining up.' },
  },
  summary: (p) => {
    const plan = pinPlan(p.corners);
    if (plan.state === 'crossed') return 'Corners are crossed: drag them apart';
    if (plan.state === 'identity') return 'Drag the corners on the picture';
    return `${p.direction === 'unpin' ? 'Unpinned' : 'Pinned'} · ${p.interp === 'bilinear' ? 'bilinear' : 'perspective'}`;
  },
  render(ctx) {
    const src = ctx.in.image;
    const p = ctx.params;
    const plan = pinPlan(p.corners);
    if (plan.state === 'crossed') return { image: src };
    if (plan.state === 'identity' && !p.guides) return { image: src };
    const unpin = p.direction === 'unpin';
    const bilinear = p.interp === 'bilinear';
    const c = plan.corners;
    const m: M3 | null = bilinear ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : pinMatrix(c, unpin ? 'unpin' : 'pin');
    if (!m) return { image: src };
    const image = ctx.gpu.pass({
      label: 'corner-pin',
      size: { width: src.width, height: src.height, unit: src.unit },
      textures: { src },
      uniforms: {
        hA: [m[0], m[1], m[2]],
        hB: [m[3], m[4], m[5]],
        hC: [m[6], m[7], m[8]],
        q01: [c[0][0], c[0][1], c[1][0], c[1][1]],
        q23: [c[2][0], c[2][1], c[3][0], c[3][1]],
        mode: (bilinear ? 2 : 0) + (unpin ? 1 : 0),
        orient: quadWinding(c),
        soften: p.soften,
        guides: p.guides,
      },
      wgsl: /* wgsl */ `
fn cornerAt(i: i32) -> vec2f {
  if (i == 0) { return u.q01.xy; }
  if (i == 1) { return u.q01.zw; }
  if (i == 2) { return u.q23.xy; }
  return u.q23.zw;
}
fn cross2(a: vec2f, b: vec2f) -> f32 { return a.x * b.y - a.y * b.x; }
// output position (0..1 of the frame) -> input picture position; z = 1 when the map is defined there
fn mapUv(pn: vec2f) -> vec3f {
  let m = i32(u.mode);
  if (m == 0 || m == 1) {
    let v = vec3f(pn, 1.0);
    let w = dot(u.hC, v);
    if (abs(w) < 1e-6) { return vec3f(0.0); }
    return vec3f(vec2f(dot(u.hA, v), dot(u.hB, v)) / w, 1.0);
  }
  let a = u.q01.xy; let b = u.q01.zw; let c = u.q23.xy; let d = u.q23.zw;
  if (m == 3) { return vec3f(mix(mix(a, b, pn.x), mix(d, c, pn.x), pn.y), 1.0); }
  // inverse bilinear
  let e = b - a; let f = d - a; let g = a - b + c - d; let h = pn - a;
  let k2 = cross2(g, f); let k1 = cross2(e, f) + cross2(h, g); let k0 = cross2(h, e);
  var v: f32;
  if (abs(k2) < 1e-7) {
    if (abs(k1) < 1e-9) { return vec3f(0.0); }
    v = -k0 / k1;
  } else {
    let disc = k1 * k1 - 4.0 * k0 * k2;
    if (disc < 0.0) { return vec3f(0.0); }
    let s = sqrt(disc);
    let v1 = (-k1 - s) / (2.0 * k2);
    let v2 = (-k1 + s) / (2.0 * k2);
    v = select(v2, v1, v1 >= -0.001 && v1 <= 1.001);
  }
  let den = e + g * v;
  let uu = select((h.y - f.y * v) / den.y, (h.x - f.x * v) / den.x, abs(den.x) > abs(den.y));
  return vec3f(uu, v, 1.0);
}
fn segDot(p: vec2f, c: vec2f, r: f32) -> f32 { return clamp(r + 0.5 - length(p - c), 0.0, 1.0); }

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let sz = u.size;
  let pn = px / sz;
  let r0 = mapUv(pn);
  let rx = mapUv((px + vec2f(1.0, 0.0)) / sz);
  let ry = mapUv((px + vec2f(0.0, 1.0)) / sz);
  let unpin = u.mode > 0.5 && (u.mode < 1.5 || u.mode > 2.5);
  let soft = max(u.soften, 1.0);
  var cov = 0.0;
  // distance to the quad (positive inside), in picture pixels
  var dq = 1e9;
  for (var i = 0; i < 4; i++) {
    let a = cornerAt(i) * sz;
    let b = cornerAt((i + 1) % 4) * sz;
    let ed = b - a;
    let n = vec2f(-ed.y, ed.x) / max(length(ed), 1e-6) * u.orient;
    dq = min(dq, dot(n, px - a));
  }
  var colour = vec4f(0.0);
  if (r0.z > 0.5) {
    var inside: f32;
    if (unpin) {
      let dsrc = min(min(r0.x * sz.x, (1.0 - r0.x) * sz.x), min(r0.y * sz.y, (1.0 - r0.y) * sz.y));
      inside = dsrc;
    } else { inside = dq; }
    cov = select(clamp(inside / soft + 0.5, 0.0, 1.0), select(0.0, 1.0, inside >= 0.0), u.soften <= 0.0);
    if (cov > 0.0) {
      let tpp = max(abs(rx.xy - r0.xy), abs(ry.xy - r0.xy)) * vec2f(textureDimensions(src));
      let tpx = vec2f(max(tpp.x, 0.0001), max(tpp.y, 0.0001));
      let c = sampleCrisp(src, clamp(r0.xy, vec2f(0.0), vec2f(1.0)), vec2f(max(tpx.x, tpx.y)));
      colour = c * cov;
    }
  }
  if (u.guides > 0.5) {
    let gc = vec4f(1.0, 0.82, 0.29, 1.0);
    var ga = 0.0;
    let k = max(1.0, sz.y / 540.0); // marks grow with the picture so they stay readable on a 1080 or 4K wall
    if (!unpin) {
      // outline of the quad
      ga = max(ga, clamp(1.0 - (abs(dq) - 0.5 * k), 0.0, 1.0));
      // a grid in the picture's own space
      if (r0.z > 0.5 && dq > 0.0) {
        let gx = max(abs(rx.x - r0.x), abs(ry.x - r0.x));
        let gy = max(abs(rx.y - r0.y), abs(ry.y - r0.y));
        for (var q = 1; q < 4; q++) {
          let t = f32(q) * 0.25;
          ga = max(ga, 0.7 * clamp(1.5 * k - abs(r0.x - t) / max(gx, 1e-6), 0.0, 1.0));
          ga = max(ga, 0.7 * clamp(1.5 * k - abs(r0.y - t) / max(gy, 1e-6), 0.0, 1.0));
        }
      }
      // corner marks: corner 1 has one dot, corner 2 two dots, and so on
      let mid = (cornerAt(0) + cornerAt(1) + cornerAt(2) + cornerAt(3)) * 0.25 * sz;
      for (var i = 0; i < 4; i++) {
        let cp = cornerAt(i) * sz;
        let dir = normalize(mid - cp);
        for (var j = 0; j <= i; j++) { ga = max(ga, segDot(px, cp + dir * (12.0 + f32(j) * 10.0) * k, 3.0 * k)); }
        ga = max(ga, segDot(px, cp, 5.0 * k));
      }
    } else {
      // Unpin: the output IS the quad's content, so the guides are the frame's own grid
      let e = min(min(px.x, sz.x - px.x), min(px.y, sz.y - px.y));
      ga = max(ga, clamp(1.5 * k - e, 0.0, 1.0));
      for (var q = 1; q < 4; q++) {
        let t = f32(q) * 0.25;
        ga = max(ga, 0.7 * clamp(1.5 * k - abs(px.x - t * sz.x), 0.0, 1.0));
        ga = max(ga, 0.7 * clamp(1.5 * k - abs(px.y - t * sz.y), 0.0, 1.0));
      }
    }
    colour = gc * ga + colour * (1.0 - ga);
  }
  return colour;
}`,
    });
    return { image };
  },
});
