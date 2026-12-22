import { describe, expect, it } from 'vitest';
import { parseXml, textOf } from './xml';

describe('xml reader', () => {
  it('reads attributes, text, CDATA, comments and entities', () => {
    const r = parseXml(`<?xml version="1.0"?><!-- <no> --><a x="1 &amp; 2" y='>'><b>t &#65;<![CDATA[<c>]]></b><d/></a>`);
    expect([r.name, r.attrs.x, r.attrs.y, textOf(r, 'b'), r.children.length]).toEqual(['a', '1 & 2', '>', 't A<c>', 2]);
  });
  it('never expands entities a file declares', () => {
    const r = parseXml('<!DOCTYPE a [ <!ENTITY l0 "haha"> <!ENTITY l1 "&l0;&l0;&l0;"> ]><a><b>&l1;</b></a>');
    expect(textOf(r, 'b')).toBe('&l1;');
  });
  it('gives a plain error for broken, deep or cut off files', () => {
    for (const bad of ['<a><b></a>', '<a><b>', '<a x="1', '<!-- ', '<!DOCTYPE a [', '', '</>']) expect(() => parseXml(bad)).toThrow(/damaged|cut off/);
    expect(() => parseXml('<a>'.repeat(100000))).toThrow(/too big/);
  });
});
