/** Particles skips cells that are too far from the pixel before hashing them. The picture must stay byte for byte the same as the shader that looked at all 27 (kept here). */
import { describe, expect, it } from 'vitest';
import { GEN_HASH_WGSL } from '../../lib/gen-common';
import { harness } from '../../testing';
import type { ImageValue, PassOptions } from '../../types';

const SPRITE = /* wgsl */ `if (u.useSprite > 0.5) {
        // The particle is a picture: same place, size, life and colors as the type; only what is drawn changes.
        var sa = 0.0;
        if (u.sprTurn > 1.5) { sa = h0.z * TAU + TAU * (u.phase * u.cycles * (1.0 + floor(h0.y * 2.0)) + h0.x); }
        else if (u.sprTurn > 0.5) { sa = ang + 0.25 * TAU; }
        let sc = cos(sa); let ss = sin(sa);
        let ls = vec2f(sc * l0.x + ss * l0.y, -ss * l0.x + sc * l0.y);
        var hb = u.sprHalf * rad;
        if (u.sprFlip > 0.5) { hb.y *= max(0.08, abs(cos(TAU * (u.phase * u.cycles * (1.0 + floor(h0.z * 3.0)) + h0.w)))); }
        let suv = ls / (2.0 * hb) + 0.5;
        if (suv.x >= 0.0 && suv.x <= 1.0 && suv.y >= 0.0 && suv.y <= 1.0) {
          if (u.soft > 0.5) { tex = textureSampleLevel(spr, smp, suv, 0.0); } else { tex = textureSampleLevel(spr, smpNearest, suv, 0.0); }
        }
        cov = tex.a;
      }`;

const REFERENCE = /* wgsl */ `

fn cvr(d: f32, w: f32) -> f32 { return clamp(0.5 - d / w, 0.0, 1.0); }

fn layer(uv: vec2f, px: vec2f, L: vec4f, K: vec4f, gk: f32, li: i32, acc: vec4f) -> vec4f {
  let C = L.x;
  let q = px - L.yz * u.phase;          // the layer's grid drifts by whole cells per loop
  let ci = vec2i(floor(q / C));
  var out = acc;
  let shape = i32(u.shape);
  let salt = li * 131 + i32(u.seed);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cc = ci + vec2i(i, j);
      var kx = cc.x;
      var ky = cc.y;
      if (gk > 0.5) {
        let gi = i32(gk + 0.5);
        kx = i32(K.x) * cc.y - i32(K.y) * cc.x;
        ky = ((cc.x * i32(K.w) - cc.y * i32(K.z)) % gi + gi) % gi;
      }
      let h0 = rnd4(kx, ky, salt);
      let tt = u.phase * u.cycles + h0.x;
      let life = fract(tt);
      var lifeId = 0;
      if (u.respawn > 0.5) { lifeId = i32(floor(tt) % u.cycles); }
      let h1 = rnd4(kx + lifeId * 7919, ky - lifeId * 104729, salt + 5000);

      let ang = u.ang + (h1.z - 0.5) * u.spread;
      let dv = vec2f(cos(ang), sin(ang));
      let wf1 = u.cycles * (1.0 + floor(h0.y * 3.0));
      let wf2 = u.cycles * (1.0 + floor(h0.w * 3.0));
      let wob = vec2f(sin(TAU * (u.phase * wf1 + h0.z)), cos(TAU * (u.phase * wf2 + h0.y)));
      var pos = (vec2f(cc) + 0.25 + 0.5 * h1.xy) * C;
      pos += dv * (life - 0.5) * u.trav * C * 0.4;
      pos += wob * u.wander * C * 0.2;

      var rad = u.base * 0.5 * u.sizeMul * L.w * (1.0 + (h1.w - 0.5) * 2.0 * u.sizeVar);
      if (i32(u.colorMode) == 2) { rad *= 1.0 - 0.7 * life; }
      if (shape == 3) { rad *= 0.85 + 0.15 * life; }
      rad = max(rad, 0.5);

      let l0 = q - pos;
      let reach = rad * u.reachMul + 2.0;
      if (dot(l0, l0) > reach * reach) { continue; }

      var oa = ang;
      if (shape == 4) { oa = h0.z * TAU + TAU * (u.phase * u.cycles * (1.0 + floor(h0.y * 2.0)) + h0.x); }
      let cs = cos(oa); let sn = sin(oa);
      let l = vec2f(cs * l0.x + sn * l0.y, -sn * l0.x + cs * l0.y);

      let w = select(1.0, max(1.0, rad * 0.9), u.soft > 0.5);
      var cov = 0.0;
      var tex = vec4f(0.0);
      __SPRITE__if (shape == 0) {
        cov = cvr(length(l) - rad, w);
      } else if (shape == 1) {
        let hl = rad * u.streak;
        let d = length(vec2f(l.x - clamp(l.x, -hl, hl), l.y)) - rad;
        let g = mix(0.12, 1.0, clamp(l.x / (2.0 * hl + 0.001) + 0.5, 0.0, 1.0));
        cov = cvr(d, w) * g;
      } else if (shape == 2) {
        let core = clamp(1.0 - length(l) / (rad * 0.55), 0.0, 1.0);
        let ra = clamp(1.0 - abs(l.y) / (0.1 * rad + 0.6), 0.0, 1.0) * clamp(1.0 - abs(l.x) / (rad * 2.0), 0.0, 1.0);
        let rb = clamp(1.0 - abs(l.x) / (0.1 * rad + 0.6), 0.0, 1.0) * clamp(1.0 - abs(l.y) / (rad * 2.0), 0.0, 1.0);
        cov = max(max(ra, rb), core * core);
      } else if (shape == 3) {
        let len = length(l);
        let ring = cvr(abs(len - rad * 0.92) - max(0.6, rad * 0.08), 1.0);
        let fill = cvr(len - rad, 1.0) * 0.14;
        let hi = cvr(length(l - vec2f(-0.35, -0.4) * rad) - rad * 0.16, 1.0) * 0.9;
        cov = max(max(ring, fill), hi);
      } else if (shape == 4) {
        let flip = abs(cos(TAU * (u.phase * u.cycles * (1.0 + floor(h0.z * 3.0)) + h0.w)));
        let hb = vec2f(rad, max(0.5, rad * 0.55 * flip));
        let qd = abs(l) - hb;
        cov = cvr(length(max(qd, vec2f(0.0))) + min(max(qd.x, qd.y), 0.0), 1.0);
      } else {
        let t = length(l) / rad;
        cov = exp(-t * t * 1.6);
      }

      var a = 1.0;
      if (u.respawn > 0.5) {
        a = smoothstep(0.0, max(u.fadeIn, 0.001), life) * (1.0 - smoothstep(1.0 - max(u.fadeOut, 0.001), 1.0, life));
      }
      if (u.twinkle > 0.5) {
        let k = u.cycles * (1.0 + floor(h0.w * 2.0));
        let bl = 0.5 + 0.5 * sin(TAU * (u.phase * k + h0.z));
        if (u.twinkle < 1.5) { a *= bl * bl; } else { a *= 0.12 + 0.88 * bl * bl; }
      }

      var col = mix(colorA_at(uv), colorB_at(uv), h0.w);
      if (i32(u.colorMode) == 1) { col = vec4f(hsvToRgb(vec3f(fract(h0.w * 7.31), 0.7, 1.0)), 1.0); }
      if (i32(u.colorMode) == 2) { col = mix(colorA_at(uv), colorB_at(uv), clamp(life * 1.25, 0.0, 1.0)); }

      let al = clamp(cov * a * u.opacity * col.a, 0.0, 1.0);
      var rgb = col.rgb * al;
      if (u.useSprite > 0.5) {
        // the picture is premultiplied: its own colors (optionally multiplied by the particle color), faded like the particle
        let k = a * u.opacity * col.a;
        if (u.sprTint > 0.5) { rgb = tex.rgb * col.rgb * k; } else { rgb = tex.rgb * k; }
      }
      out = vec4f(rgb, al) + out * (1.0 - al);
    }
  }
  return out;
}

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var c = vec4f(0.0);
  c = layer(uv, px, u.l0, u.k0, u.gs.x, 0, c);
  c = layer(uv, px, u.l1, u.k1, u.gs.y, 1, c);
  c = layer(uv, px, u.l2, u.k2, u.gs.z, 2, c);
  return c;
}`;

const PRESETS = ['dust', 'snow', 'rain', 'sparks', 'bubbles', 'fireflies', 'confetti', 'stars'];

describe('particles: same bytes as the shader that looks at every nearby cell', () => {
  it('every type; small, big and huge particles; few and many; a wired picture, own colours, loop off, turned', async () => {
    const t = await harness();
    const gpu = t.gpu;
    const pass = gpu.pass.bind(gpu);
    let want: ImageValue | null = null;
    gpu.pass = (o: PassOptions) => {
      if (o.label !== 'particles') return pass(o);
      const ref = o.wgsl.slice(0, o.wgsl.indexOf(GEN_HASH_WGSL)) + GEN_HASH_WGSL + REFERENCE.replace('__SPRITE__', o.textures?.spr ? `${SPRITE} else ` : '');
      want = pass({ ...o, wgsl: ref });
      gpu.retain(want.texture);
      return pass(o);
    };
    const sprite = t.fromFn(12, 6, (x, y) => [x * 20, y * 40, 200, x < 2 ? 60 : 255]);
    const problems: string[] = [];
    let painted = 0;
    const check = async (params: Record<string, unknown>, inputs: Record<string, ImageValue> = {}, seconds = 0, loop = true, width = 240, height = 135) => {
      want = null;
      const out = (await t.run('particles', params, inputs, { seconds, project: { width, height, loop, referenceSide: 1080 } })).image as ImageValue;
      const got = await t.pixels(out);
      const ref = await t.pixels(want!);
      gpu.release(want!.texture);
      let max = 0;
      for (let k = 0; k < ref.data.length; k++) {
        max = Math.max(max, Math.abs(got.data[k] - ref.data[k]));
        if (ref.data[k] > 0) painted++;
      }
      if (max > 0 || got.data.length !== ref.data.length) problems.push(`${JSON.stringify(params)} ${Object.keys(inputs)} ${seconds}s loop ${loop}: max diff ${max}`);
    };
    for (const preset of PRESETS) {
      await check({ preset, count: 150, particleSize: 18.9 }, {}, 1.3);
      await check({ preset, count: 2000, particleSize: 4, soft: false, seed: 7 }, {}, 2.9);
      await check({ preset, count: 3, particleSize: 120, spread: 360, direction: 143, cycles: 3 }, {}, 4.1);
      await check({ preset, count: 80, particleSize: 40 }, { sprite }, 0.7, false);
      await check({ preset, count: 300, particleSize: 25, presetColors: false, colorA: [1, 0, 0, 1], colorB: [0, 1, 0, 0.5], opacity: 0.6 }, {}, 3.3, false, 101, 200);
    }
    gpu.pass = pass;
    expect(painted).toBeGreaterThan(10000);
    expect(problems).toEqual([]);
  }, 600000);
});
