/**
 * Image Expression, step 3: compile the generated shader once and keep the answer. The text is written by our own code from the tree, so
 * a failure here is a bug in this app and should never happen; if it ever does the person sees a plain sentence and the picture goes
 * through unchanged. The outcome is remembered per shader text (a pure function of the text).
 */
import { PASS_PRELUDE, PRELUDE } from '../../gpu/prelude';

const outcomes = new Map<string, string | null>();
const MAX_OUTCOMES = 64;
const IMG_NAMES = ['img', 'imgB', 'imgC', 'imgD'];

/** The shader as the pass will see it (the kernel adds the same declarations), plus a test entry point. */
export function checkText(wgsl: string, textures: readonly string[]): string {
  let binding = 3;
  const decls = textures.map((t) => `@group(0) @binding(${binding++}) var ${t}: texture_2d<f32>;`);
  return [
    'struct U { size: vec2f, v1: f32, v2: f32, v3: f32, v4: f32, time: f32, phase: f32, frame: f32 };',
    '@group(0) @binding(0) var<uniform> u: U;',
    '@group(0) @binding(1) var smp: sampler;',
    '@group(0) @binding(2) var smpNearest: sampler;',
    ...decls,
    PRELUDE,
    PASS_PRELUDE,
    wgsl,
    '@fragment fn check_entry(@builtin(position) p: vec4f) -> @location(0) vec4f { return fx(p.xy / u.size, p.xy); }',
  ].join('\n');
}

export const knownShaderOutcome = (key: string): string | null | undefined => outcomes.get(key);

/** Null when the shader compiles, else a plain sentence. */
export async function validateShader(device: GPUDevice, wgsl: string, textures: readonly string[]): Promise<string | null> {
  const key = `${textures.join(',')}|${wgsl}`;
  const known = outcomes.get(key);
  if (known !== undefined) return known;
  const module = device.createShaderModule({ label: 'picture-formula check', code: checkText(wgsl, textures.filter((t) => IMG_NAMES.includes(t))) });
  const info = await module.getCompilationInfo();
  const err = info.messages.find((m) => m.type === 'error');
  const problem = err ? `I could not turn these lines into a picture effect (${err.message.replace(/\s+/g, ' ').trim()}). Please tell us: this should not happen.` : null;
  outcomes.set(key, problem);
  if (outcomes.size > MAX_OUTCOMES) outcomes.delete(outcomes.keys().next().value as string);
  return problem;
}
