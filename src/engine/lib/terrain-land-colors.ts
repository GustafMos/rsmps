/**
 * Terrain Colors: the looks (colours plus the rules that decide where each layer goes) and the shader that paints a top-down colour picture
 * of a terrain. Layers are painted in this order: Grass everywhere, then Sand on the low ground, Forest floor in the middle heights,
 * Rock on steep slopes, Snow above the snow line on not-too-steep ground, and last Water where the River mask is white.
 *
 * Heights are the terrain's 0..1. Slopes are in degrees as Slope Mask measures them (a rise of 1 over the whole tile is 0.25 slope).
 */
export type Rgb = readonly [number, number, number];

export const LAND_LAYERS = ['sand', 'grass', 'forest', 'rock', 'snow', 'water'] as const;
export type LandLayer = (typeof LAND_LAYERS)[number];

export interface LandLook {
  label: string;
  colors: Record<LandLayer, Rgb>;
  /** Highest ground that is sand (terrain height 0..1). */
  sandTop: number;
  /** The forest floor band (terrain height 0..1) and how much of it is forest (0 = none). */
  forestLo: number;
  forestHi: number;
  forest: number;
  /** Slope (degrees) where rock starts. */
  rockFrom: number;
  /** Height where snow starts, and how much snow there is (0 = none). */
  snowLine: number;
  snowAmt: number;
}

export const LAND_LOOKS: Record<string, LandLook> = {
  alpine: { label: 'Alpine', colors: { sand: [0.76, 0.69, 0.5], grass: [0.33, 0.5, 0.2], forest: [0.14, 0.3, 0.13], rock: [0.45, 0.41, 0.38], snow: [0.95, 0.97, 1], water: [0.2, 0.42, 0.6] }, sandTop: 0.22, forestLo: 0.32, forestHi: 0.6, forest: 1, rockFrom: 52, snowLine: 0.66, snowAmt: 1 },
  hills: { label: 'Green hills', colors: { sand: [0.8, 0.74, 0.52], grass: [0.42, 0.62, 0.22], forest: [0.2, 0.42, 0.16], rock: [0.5, 0.46, 0.4], snow: [0.96, 0.97, 1], water: [0.22, 0.48, 0.65] }, sandTop: 0.2, forestLo: 0.3, forestHi: 0.7, forest: 0.8, rockFrom: 60, snowLine: 2, snowAmt: 0 },
  desert: { label: 'Desert', colors: { sand: [0.86, 0.7, 0.44], grass: [0.84, 0.66, 0.38], forest: [0.7, 0.5, 0.3], rock: [0.66, 0.42, 0.26], snow: [0.95, 0.9, 0.8], water: [0.25, 0.55, 0.55] }, sandTop: 0.3, forestLo: 0.5, forestHi: 0.8, forest: 0.5, rockFrom: 50, snowLine: 2, snowAmt: 0 },
  autumn: { label: 'Autumn', colors: { sand: [0.74, 0.66, 0.46], grass: [0.6, 0.5, 0.2], forest: [0.72, 0.32, 0.1], rock: [0.46, 0.4, 0.36], snow: [0.96, 0.96, 0.98], water: [0.22, 0.4, 0.5] }, sandTop: 0.2, forestLo: 0.3, forestHi: 0.65, forest: 1, rockFrom: 54, snowLine: 0.85, snowAmt: 0.6 },
  snowy: { label: 'Snowy winter', colors: { sand: [0.78, 0.82, 0.88], grass: [0.86, 0.9, 0.95], forest: [0.18, 0.3, 0.26], rock: [0.35, 0.35, 0.4], snow: [1, 1, 1], water: [0.3, 0.45, 0.6] }, sandTop: 0.16, forestLo: 0.25, forestHi: 0.55, forest: 0.9, rockFrom: 54, snowLine: 0.3, snowAmt: 1 },
  volcanic: { label: 'Volcanic', colors: { sand: [0.16, 0.14, 0.13], grass: [0.22, 0.17, 0.15], forest: [0.14, 0.11, 0.1], rock: [0.08, 0.08, 0.08], snow: [0.5, 0.45, 0.42], water: [0.95, 0.35, 0.08] }, sandTop: 0.26, forestLo: 0.4, forestHi: 0.7, forest: 0.5, rockFrom: 48, snowLine: 0.8, snowAmt: 0.7 },
};

/** The colours a node stores until the user sets one of their own (Alpine's). A colour still equal to its default takes the Look's colour. */
export const DEFAULT_LAND_COLORS: Record<LandLayer, [number, number, number, number]> = Object.fromEntries(
  LAND_LAYERS.map((k) => [k, [...LAND_LOOKS.alpine.colors[k], 1]]),
) as Record<LandLayer, [number, number, number, number]>;

export const sameColor = (a: readonly number[], b: readonly number[]): boolean => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-4;

export interface LandSettings {
  look: string;
  /** Snow line shift: + = higher (less snow). */
  snowShift: number;
  /** Rock amount: 0 none, 1 the Look's, 2 a lot. */
  rock: number;
  /** Sand amount: 0 none, 1 the Look's, 2 a lot. */
  sand: number;
  edge: number;
  forest: number;
  /** Extra rock on anything steep, judged over a wider distance (0 = none). */
  steep?: number;
  snowSlope: number;
  seed: number;
  tile: number;
  shade: boolean;
  bands: number;
  colors: Partial<Record<LandLayer, readonly number[]>>;
}

/** The colour of a layer: the user's own when set, else the Look's. */
export function layerColor(s: LandSettings, layer: LandLayer): Rgb {
  const look = LAND_LOOKS[s.look] ?? LAND_LOOKS.alpine;
  const own = s.colors[layer];
  return own && !sameColor(own, DEFAULT_LAND_COLORS[layer]) ? [own[0], own[1], own[2]] : look.colors[layer];
}

/** The numbers the shader reads (everything that is not a colour). */
export function landUniforms(s: LandSettings): Record<string, number> {
  const look = LAND_LOOKS[s.look] ?? LAND_LOOKS.alpine;
  return {
    sandTop: look.sandTop * Math.max(0, s.sand),
    forestLo: look.forestLo,
    forestHi: look.forestHi,
    forestAmt: look.forest * Math.max(0, s.forest),
    rockFrom: s.rock <= 0.001 ? 999 : look.rockFrom / s.rock,
    snowLine: look.snowLine + s.snowShift,
    snowAmt: look.snowAmt,
    snowSlope: s.snowSlope,
    steep: s.steep ?? 0,
    edge: Math.max(0, s.edge),
    seedOff: s.seed * 13.7,
    tiles: 1 / Math.max(0.02, s.tile),
    shadeOn: s.shade ? 1 : 0,
    bands: Math.round(s.bands),
  };
}

/** WGSL of the painting pass. `layerFns` defines sand_at, grass_at, forest_at, rock_at, snow_at, water_at (colorSources); `river` says a River mask is wired. */
export function landShader(layerFns: string, river: boolean): string {
  return /* wgsl */ `
${layerFns}
fn hgt(uv: vec2f) -> f32 { let s = textureSampleLevel(src, smp, uv, 0.0); return s.r + s.g; }
fn riverAt(uv: vec2f) -> f32 { ${river ? 'return textureSampleLevel(river, smp, uv, 0.0).r;' : 'return 0.0;'} }
fn layer(c: vec4f, a: f32, base: vec3f) -> vec3f { return mix(base, c.rgb, clamp(a, 0.0, 1.0)); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let e = u.texel;
  let h = hgt(uv);
  let gx = (hgt(uv + vec2f(e, 0.0)) - hgt(uv - vec2f(e, 0.0))) / (2.0 * e) * 0.25;
  let gy = (hgt(uv + vec2f(0.0, e)) - hgt(uv - vec2f(0.0, e))) / (2.0 * e) * 0.25;
  let deg = degrees(atan(length(vec2f(gx, gy))));
  // natural, ragged edges: a fine and a broad noise nudge the height and the slope before they are compared to the rules
  let sp = uv * 48.0 + vec2f(u.seedOff);
  let n1 = tnoise(sp);
  let n2 = tnoise(uv * 9.0 + vec2f(u.seedOff * 0.7, 3.1));
  let patchN = tnoise(uv * 6.0 + vec2f(7.7, u.seedOff * 0.3)) * 0.5 + 0.5;
  let hn = h + u.edge * (0.05 * n1 + 0.06 * n2);
  let dn = deg + u.edge * (7.0 * n1 + 5.0 * n2);
  let tuv = fract(uv * u.tiles);
  // painted in order: grass, sand, forest floor, rock, snow, water
  var col = grass_at(tuv).rgb;
  let sandA = 1.0 - smoothstep(u.sandTop - 0.04, u.sandTop + 0.04, hn);
  col = layer(sand_at(tuv), sandA * step(0.0005, u.sandTop), col);
  let band = smoothstep(u.forestLo - 0.06, u.forestLo + 0.06, hn) * (1.0 - smoothstep(u.forestHi - 0.08, u.forestHi + 0.08, hn));
  let patchy = mix(1.0, smoothstep(0.3, 0.6, patchN), min(1.0, u.edge * 1.5));
  let flatish = 1.0 - smoothstep(u.rockFrom * 0.6, u.rockFrom, dn);
  col = layer(forest_at(tuv), band * patchy * flatish * clamp(u.forestAmt, 0.0, 1.0), col);
  let rockA = smoothstep(u.rockFrom - 8.0, u.rockFrom + 8.0, dn);
  col = layer(rock_at(tuv), rockA, col);
  let snowA = smoothstep(u.snowLine - 0.04, u.snowLine + 0.04, hn) * (1.0 - smoothstep(u.snowSlope - 6.0, u.snowSlope + 6.0, dn)) * u.snowAmt;
  col = layer(snow_at(tuv), snowA, col);
  if (u.steep > 0.0) {
    // the slope over a 256th of the land, about what a mesh shows, so thin walls between ledges still count
    let w = max(u.texel, 1.0 / 200.0);
    var most = 0.0;
    for (var k = 0; k < 4; k++) {
      let o = vec2f(f32(k & 1) - 0.5, f32(k >> 1) - 0.5) * w;
      let sx = (hgt(uv + o + vec2f(w, 0.0)) - hgt(uv + o - vec2f(w, 0.0))) / (2.0 * w) * 0.25;
      let sy = (hgt(uv + o + vec2f(0.0, w)) - hgt(uv + o - vec2f(0.0, w))) / (2.0 * w) * 0.25;
      most = max(most, degrees(atan(length(vec2f(sx, sy)))));
    }
    // bedded rock: the colour changes a little from layer to layer
    let bed = 0.82 + 0.3 * fract(sin(floor(h * 60.0 + 0.6 * n1) * 12.9898) * 43758.55);
    col = layer(rock_at(tuv) * vec4f(bed, bed, bed, 1.0), smoothstep(26.0, 34.0, most + u.edge * 4.0 * n1) * u.steep, col);
  }
  let wet = riverAt(uv);
  col = layer(water_at(tuv), smoothstep(0.1, 0.9, wet), col);
  // a little speckle so flat colours do not look dead
  col = col * (1.0 + u.edge * 0.08 * tnoise(uv * 220.0 + vec2f(u.seedOff)));
  if (u.shadeOn > 0.5) {
    // a top-down map look: sun from the upper left, hill shading and cast shadows baked into the colours
    let nrm = normalize(vec3f(-gx, -gy, 1.0));
    let ld = normalize(vec3f(-0.6, -0.7, 0.8));
    var lit = clamp(dot(nrm, ld), 0.0, 1.0);
    let toSun = normalize(vec2f(-0.6, -0.7));
    let tanEl = ld.z / length(ld.xy);
    var sh = 1.0;
    for (var i = 1; i <= 24; i++) {
      let t = f32(i) / 24.0 * 0.22;
      let hp = hgt(clamp(uv + toSun * t, vec2f(0.0), vec2f(1.0)));
      if (hp > h + 4.0 * tanEl * t + 0.004) { sh = 0.0; break; }
    }
    let k = (0.45 + 0.75 * lit) * mix(0.62, 1.0, sh);
    col = col * k;
  }
  if (u.bands > 1) {
    let b = f32(u.bands - 1);
    col = floor(col * b + 0.5) / b;
  }
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}`;
}
