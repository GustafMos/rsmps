/**
 * WGSL to GLSL ES 3.00 through rust/shaders (naga built to WebAssembly). Used only while exporting a live page: the caller
 * hands in the bytes of public/live/rsmps-shaders.wasm, loaded on demand.
 */
export interface Slot {
  group: number;
  binding: number;
}

export interface TranslateRequest {
  wgsl: string;
  entry: string;
  stage: 'vertex' | 'fragment' | 'compute';
  constants?: Record<string, number>;
}

export interface Translation {
  glsl: string;
  /** Uniform block name in the GLSL -> where the WGSL declares it. */
  uniforms: ({ name: string } & Slot)[];
  /** Combined texture+sampler uniform name -> the WGSL texture and sampler (null: only read with textureLoad). */
  textures: { name: string; texture: Slot; sampler: Slot | null }[];
}

export type Translator = (req: TranslateRequest) => Translation;

interface Exports {
  memory: WebAssembly.Memory;
  rs_alloc(len: number): number;
  rs_free(ptr: number, len: number): void;
  rs_translate(ptr: number, len: number): number;
}

export async function loadTranslator(wasm: BufferSource): Promise<Translator> {
  const { instance } = await WebAssembly.instantiate(wasm, {});
  const x = instance.exports as unknown as Exports;
  return (req) => {
    const bytes = new TextEncoder().encode(JSON.stringify(req));
    const at = x.rs_alloc(bytes.length);
    new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes);
    const out = x.rs_translate(at, bytes.length);
    x.rs_free(at, bytes.length);
    const length = new DataView(x.memory.buffer).getUint32(out, true);
    const json = new TextDecoder().decode(new Uint8Array(x.memory.buffer, out + 4, length));
    x.rs_free(out, 4 + length);
    const res = JSON.parse(json) as Partial<Translation> & { error?: string };
    if (res.error) throw new Error(res.error);
    if (res.glsl!.includes('gl_SampleMask')) throw new Error('uses a sample mask, which WebGL2 does not have');
    return { glsl: res.glsl!, uniforms: res.uniforms ?? [], textures: res.textures ?? [] };
  };
}
