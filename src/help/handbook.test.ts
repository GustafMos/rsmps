import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { TEMPLATES } from '../io/templates';
import { buildHandbook, fileFor, linksOf, pageIdForNode, pageToHtml, pageToMarkdown, relLink, resolveTopic, searchHandbook } from './handbook';
import { NODE_LIMITS } from './limits';

const registry = createRegistry();
const hb = buildHandbook(registry, TEMPLATES);

describe('handbook', () => {
  it('has a page for every node, and every node page has a How to use guide', () => {
    const defs = registry.list();
    expect(defs.length).toBeGreaterThan(300);
    const noGuide: string[] = [];
    for (const d of defs) {
      const p = hb.get(pageIdForNode(d.id));
      expect(p, d.id).toBeTruthy();
      expect(p!.title).toBe(d.title);
      if (!p!.hasGuide) noGuide.push(d.id);
      expect(p!.sections.map((s) => s.heading)).toEqual(expect.arrayContaining(['Settings', 'Wires in', 'Wires out']));
    }
    expect(noGuide, `nodes without a guide: ${noGuide.join(', ')}`).toEqual([]);
  });

  it('every link on every page resolves, and file paths are unique', () => {
    const files = new Set<string>();
    for (const p of hb.pages.values()) {
      for (const id of linksOf(p)) expect(hb.get(id), `${p.id} links to ${id}`).toBeTruthy();
      const f = fileFor(p.id, 'md');
      expect(files.has(f), f).toBe(false);
      files.add(f);
    }
    expect(relLink('node/blur', 'wire/image', 'md')).toBe('../wires/image.md');
    expect(relLink('index', 'node/blur', 'md')).toBe('nodes/blur.md');
    expect(relLink('wires', 'index', 'md')).toBe('../index.md');
  });

  it('writes settings in plain words with default and range, and wires with their type pages', () => {
    const md = pageToMarkdown(hb, hb.get('node/pixelate')!);
    expect(md).toMatch(/## Settings/);
    expect(md).toMatch(/Starts at/);
    expect(md).toMatch(/\]\(\.\.\/wires\/image\.md\)/);
    expect(md).toMatch(/## Connect next|## How to use/);
    expect(pageToHtml(hb, hb.get('node/pixelate')!)).toContain('<h1>');
  });

  it('shows a template that uses the node', () => {
    const used = TEMPLATES.flatMap((t) => t.graph.nodes.map((n) => n.type)).find((t) => registry.get(t));
    expect(hb.get(pageIdForNode(used!))!.sections.some((s) => s.templates?.length)).toBe(true);
  });

  it('keeps known limitations on real nodes, and shows them before "Connect next"', () => {
    for (const [id, lines] of Object.entries(NODE_LIMITS)) {
      expect(registry.get(id), `limits.ts names an unknown node: ${id}`).toBeTruthy();
      expect(lines.length, id).toBeGreaterThan(0);
      for (const line of lines) expect(line.trim(), id).not.toBe('');
    }
    const p = hb.get('node/phone-link')!;
    const headings = p.sections.map((s) => s.heading);
    expect(p.sections.find((s) => s.heading === 'Known limitations')?.text?.[0]).toMatch(/hosted web version/);
    expect(headings.indexOf('Known limitations')).toBeGreaterThan(headings.indexOf('Wires out'));
    if (headings.includes('Connect next')) expect(headings.indexOf('Known limitations')).toBeLessThan(headings.indexOf('Connect next'));
  });

  it('searches by title and by words, and resolves help topics', () => {
    expect(searchHandbook(hb, 'bloom').map((p) => p.id)).toContain('node/bloom');
    expect(searchHandbook(hb, 'zzzznothing')).toEqual([]);
    expect(searchHandbook(hb, 'picture wire')[0]?.id).toBe('wire/image');
    expect(resolveTopic(hb, { kind: 'setting', type: 'pixelate', param: 'size' })).toEqual({ id: 'node/pixelate', anchor: 'setting-size' });
    expect(resolveTopic(hb, { kind: 'node', type: 'nope' }).id).toBe('index');
    expect(resolveTopic(hb, { kind: 'wire', wireType: 'audio' }).id).toBe('wire/audio');
  });
});
