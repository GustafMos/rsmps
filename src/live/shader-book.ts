/** The translated shaders a live page carries (shaders.json). */
import type { Translation } from './translate';

export interface LiveProgram {
  vs: Translation;
  /** null: a depth-only pipeline. */
  fs: Translation | null;
}

export type ShaderBook = Record<string, LiveProgram>;

type Packed = Omit<Translation, 'glsl'> & { glsl: number[] };

/** shaders.json: the programs share most of their functions, so each distinct one is written once (`parts`). */
export interface PackedBook {
  parts: string[];
  programs: Record<string, { vs: Packed; fs: Packed | null }>;
}

/** Shorter names for what naga writes (uniform blocks, textures, values handed from vertex to fragment). */
const short = (name: string): string =>
  name
    .replace(/U_block_(\d+)Fragment/g, 'UF$1')
    .replace(/U_block_(\d+)Vertex/g, 'UV$1')
    .replace(/_group_(\d+)_binding_(\d+)_([fv])s\b/g, '_g$1$3$2')
    .replace(/_vs2fs_location(\d+)/g, '_v$1')
    .replace(/_fs2p_location(\d+)/g, '_o$1');

/** One top-level block of GLSL without the spaces that mean nothing. Preprocessor lines keep their own line. */
function tight(lines: string[]): string {
  let out = '';
  for (const line of lines) {
    if (line.startsWith('#')) out += `${out && !out.endsWith('\n') ? '\n' : ''}${line}\n`;
    else out += (out && !out.endsWith('\n') ? ' ' : '') + line.replace(/ *([=?:,;(){}[\]<>&|!*]) */g, '$1').replace(/ ([+\-/]) (?![+\-/*])/g, '$1');
  }
  return `${out.replace(/([;{}]) (?=\S)/g, '$1')}\n`;
}

export function packBook(book: ShaderBook): PackedBook {
  const parts: string[] = [];
  const at = new Map<string, number>();
  const split = (glsl: string): number[] => {
    const made: number[] = [];
    let block: string[] = [];
    let depth = 0;
    const end = () => {
      if (!block.length) return;
      const text = tight(block);
      let i = at.get(text);
      if (i === undefined) at.set(text, (i = parts.push(text) - 1));
      made.push(i);
      block = [];
    };
    for (const raw of short(glsl).split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      block.push(line);
      for (const c of line) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
      if (depth === 0 && (line.endsWith('}') || line.endsWith(';'))) end();
    }
    end();
    return made;
  };
  const pack = (s: Translation): Packed => ({
    glsl: split(s.glsl),
    uniforms: s.uniforms.map((u) => ({ ...u, name: short(u.name) })),
    textures: s.textures.map((t) => ({ ...t, name: short(t.name) })),
  });
  return { parts, programs: Object.fromEntries(Object.entries(book).map(([k, p]) => [k, { vs: pack(p.vs), fs: p.fs && pack(p.fs) }])) };
}

export function unpackBook({ parts, programs }: PackedBook): ShaderBook {
  const whole = (s: Packed): Translation => ({ ...s, glsl: s.glsl.map((i) => parts[i]).join('') });
  return Object.fromEntries(Object.entries(programs).map(([k, p]) => [k, { vs: whole(p.vs), fs: p.fs && whole(p.fs) }]));
}
