/**
 * How smoke scatters light, shared by the smoke nodes.
 *
 * The phase function is a mix of even (isotropic) scattering and a forward lobe (Henyey-Greenstein). `cosA` is the cosine between the way the
 * light travels (light -> smoke) and the way to the eye (smoke -> eye): 1 = looking into the light through the smoke (backlight, the glow),
 * 0 = side light, -1 = the light behind the eye.
 */
export const SMOKE_PHASE = {
  /** How strongly the forward lobe points forward. */
  g: 0.6,
  /** Share of the forward lobe at the default "Glow through". */
  forward: 0.65,
  /** The "Glow through" value that gives that share. */
  glow: 0.7,
} as const;

/** The forward share for a "Glow through" setting (0..1). */
export const forwardShare = (glow: number): number => Math.min(1, Math.max(0, (glow * SMOKE_PHASE.forward) / SMOKE_PHASE.glow));

/** The phase function, normalised: it integrates to 1 over all directions. */
export function smokePhase(cosA: number, forward: number = SMOKE_PHASE.forward): number {
  const g = SMOKE_PHASE.g;
  const hg = (1 - g * g) / Math.pow(1 + g * g - 2 * g * cosA, 1.5);
  return (1 - forward + forward * hg) / (4 * Math.PI);
}

/** The same, relative to side light (1 at `cosA` = 0), so side-lit smoke keeps its brightness whatever the glow. */
export const smokePhaseRel = (cosA: number, forward: number = SMOKE_PHASE.forward): number => smokePhase(cosA, forward) / smokePhase(0, forward);

/** WGSL: `smokePhaseRel(cosA, forward)`, the same as the function above. */
export const SMOKE_LIGHT_WGSL = /* wgsl */ `
fn smokeHg(cosA: f32) -> f32 {
  let g = ${SMOKE_PHASE.g.toFixed(4)};
  return (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * cosA, 1e-4), 1.5);
}
fn smokePhaseRel(cosA: f32, forward: f32) -> f32 {
  return mix(1.0, smokeHg(cosA), forward) / mix(1.0, smokeHg(0.0), forward);
}
`;
