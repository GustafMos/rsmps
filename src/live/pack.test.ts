import { describe, expect, it } from 'vitest';
import { hashText, shaderKey } from './hash';
import { packMedia, unpackMedia, type MediaEntry } from './media';
import { packBook, unpackBook, type ShaderBook } from './shader-book';
// @ts-expect-error a build script without types
import { slimShaders } from '../../scripts/live-slim.mjs';

const glsl = (main: string) => `#version 300 es
precision highp float;
float twice(float a) {
    return (a * 2.0);
}
layout(std140) uniform U_block_0Fragment { U _group_0_binding_0_fs; };
void main() {
    float x = ${main};
    x = x - -1.0;
    return;
}
`;

describe('what a live page carries, packed', () => {
  it('writes a shared function once and gives it back', () => {
    const side = (main: string) => ({ glsl: glsl(main), uniforms: [{ name: 'U_block_0Fragment', group: 0, binding: 0 }], textures: [] });
    const book: ShaderBook = { a: { vs: side('1.0'), fs: side('2.0') }, b: { vs: side('1.0'), fs: null } };
    const packed = packBook(book);
    expect(packed.parts.filter((p) => p.includes('twice'))).toHaveLength(1);
    const back = unpackBook(JSON.parse(JSON.stringify(packed)));
    expect(back.a.fs!.glsl).toContain('#version 300 es\n');
    expect(back.a.fs!.glsl).toContain('x=x - -1.0;');
    expect(back.a.fs!.uniforms[0].name).toBe('UF0');
    expect(back.a.fs!.glsl).toContain('uniform UF0{U _g0f0;};');
    expect(back.b.fs).toBeNull();
  });

  it('keeps a shader key when indentation and comment lines are taken out of the program', () => {
    const written = '\n  // a note\n  @fragment fn f() -> vec4f {\n\n    return vec4f(1.0);\n  }\n';
    const carried = slimShaders(`const w = \`${written}\`;`).slice('const w = `'.length, -2);
    expect(carried.length).toBeLessThan(written.length);
    const key = (code: string) => shaderKey({ code, entry: 'f' }, null);
    expect(key(carried)).toBe(key(written));
    expect(hashText(carried)).not.toBe(hashText(written));
  });

  it('leaves the file names out of a media entry and gives them back', () => {
    const m: MediaEntry = { id: 'm3', name: 'm3.webp', kind: 'image', width: 9, height: 7, large: 'media/m3.webp', medium: 'media/m3-medium.webp', small: 'data:image/webp;base64,UklGRxx' };
    const packed = packMedia(m);
    expect(JSON.stringify(packed).length).toBeLessThan(70);
    expect(unpackMedia(packed)).toEqual(m);
    const font: MediaEntry = { id: 'm1', name: 'm1.woff2', kind: 'font', width: 0, height: 0, large: 'media/m1.woff2' };
    expect(unpackMedia(packMedia(font))).toEqual(font);
  });
});
