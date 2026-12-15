import { describe, expect, it } from 'vitest';
import { FAMILY_KINDS, FAMILY_OF, KIND_INFO, MARKS, PROJECT_NODE_TYPES, menuSection, WIRE_FAMILIES, kindLabel, nodeFamily } from './families';
import { createRegistry } from '../cli/nodes';
import type { SocketType } from './types';

const defsAll = createRegistry().list();
const KINDS = Object.keys(FAMILY_OF) as SocketType[];

describe('wire families', () => {
  it('every kind has a family, a name and a mark', () => {
    for (const k of KINDS) {
      expect(WIRE_FAMILIES[FAMILY_OF[k]], k).toBeTruthy();
      expect(KIND_INFO[k].name.length, k).toBeGreaterThan(0);
      expect(MARKS).toContain(KIND_INFO[k].mark);
      expect(FAMILY_KINDS[FAMILY_OF[k]]).toContain(k);
    }
    expect(Object.keys(KIND_INFO).sort()).toEqual([...KINDS].sort());
  });
  it('marks are unique inside a family and follow the table order', () => {
    for (const [fam, kinds] of Object.entries(FAMILY_KINDS)) {
      const marks = kinds.map((k) => KIND_INFO[k].mark);
      expect(new Set(marks).size, fam).toBe(marks.length);
      expect(marks, fam).toEqual(MARKS.slice(0, kinds.length));
    }
    expect(KIND_INFO.mask.mark).toBe('ring');
  });
  it('the tooltip says kind and family', () => {
    expect(kindLabel('mask')).toBe('Mask (one channel) · Picture family');
  });
  it('project nodes exist, and nodeFamily follows the first output', () => {
    const defs = defsAll;
    for (const id of PROJECT_NODE_TYPES) expect(defs.find((d) => d.id === id), id).toBeTruthy();
    expect(nodeFamily(defs.find((d) => d.id === 'noise')!)).toBe('picture');
    expect(nodeFamily(defs.find((d) => d.id === 'oscillator')!)).toBe('sound');
    expect(nodeFamily(defs.find((d) => d.id === 'camera')!)).toBe('space');
    expect(nodeFamily(defs.find((d) => d.id === 'image-out')!)).toBe('project');
    expect(nodeFamily(defs.find((d) => d.id === 'recorder')!)).toBe('project');
  });
  it('the Add menu section: Project for project nodes (Clock, outputs, no-output nodes), the category for the rest; category is untouched', () => {
    const by = (id: string) => defsAll.find((d) => d.id === id)!;
    for (const id of ['time', 'recorder', 'cache', 'repeat', 'image-out']) expect(menuSection(by(id)).title, id).toBe('Project');
    expect(by('time').category).toBe('math');
    expect(by('image-out').category).toBe('output');
    expect(menuSection(by('noise'))).toEqual({ key: by('noise').category, title: 'Generate' });
    for (const d of defsAll) expect(menuSection(d).key === 'project', d.id).toBe(nodeFamily(d) === 'project');
  });
});
