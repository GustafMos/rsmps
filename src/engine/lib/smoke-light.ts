/**
 * How smoke passes on the light of a lamp or the sun, one rule for every smoke (Smoke & Fire 3D in both renderers, Depth Smoke).
 * No imports: the renderers read this while they are being loaded.
 */

/** Share of the light that goes on evenly in all directions; the rest goes mostly straight on. */
export const SMOKE_EVEN = 0.35;
/** How strongly the rest keeps its direction (Henyey-Greenstein g). */
export const SMOKE_FORWARD = 0.6;

/** The same rule as `smokePhase` in SMOKE_LIGHT_WGSL, for tests and code on the CPU. */
export function smokePhase(c: number): number {
  const g = SMOKE_FORWARD;
  const hg = (1 - g * g) / Math.pow(Math.max(1 + g * g - 2 * g * c, 1e-4), 1.5);
  return Math.max(1, SMOKE_EVEN + (1 - SMOKE_EVEN) * hg);
}

/** Lamp light on smoke (smoke colour times the light of all lamps): as is up to here, then a soft shoulder over SMOKE_SHOULDER more. */
export const SMOKE_KNEE = 0.6;
export const SMOKE_SHOULDER = 0.9;

/** The same rule as `keepHue` in SMOKE_LIGHT_WGSL. */
export function keepHue(c: readonly [number, number, number]): [number, number, number] {
  const m = Math.max(...c);
  const k = m <= SMOKE_KNEE ? 1 : (SMOKE_KNEE + SMOKE_SHOULDER * (1 - Math.exp(-(m - SMOKE_KNEE) / SMOKE_SHOULDER))) / m;
  return [c[0] * k, c[1] * k, c[2] * k];
}

export const SMOKE_LIGHT_WGSL = /* wgsl */ `
/** How much of a light's strength smoke sends to the eye, 1 = as much as evenly lit smoke. \`c\` = dot(view ray, direction toward the light): 1 = the light is behind the smoke.
 * Never under 1: smoke lit from the front or the side keeps its brightness, light from behind makes thin smoke glow. */
fn smokePhase(c: f32) -> f32 {
  let g = ${SMOKE_FORWARD};
  let hg = (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * c, 1e-4), 1.5);
  return max(1.0, ${SMOKE_EVEN} + ${1 - SMOKE_EVEN} * hg);
}
/** Strong lamps: smoke gets bright in the lamps' own colour, it does not go white. Goes by the strongest channel. */
fn keepHue(c: vec3f) -> vec3f {
  let m = max(c.r, max(c.g, c.b));
  if (m <= ${SMOKE_KNEE}) { return c; }
  return c * ((${SMOKE_KNEE} + ${SMOKE_SHOULDER} * (1.0 - exp(-(m - ${SMOKE_KNEE}) / ${SMOKE_SHOULDER}))) / m);
}
`;
