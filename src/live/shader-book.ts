/** The translated shaders a live page carries (shaders.json). */
import type { Translation } from './translate';

export interface LiveProgram {
  vs: Translation;
  /** null: a depth-only pipeline. */
  fs: Translation | null;
}

export type ShaderBook = Record<string, LiveProgram>;
