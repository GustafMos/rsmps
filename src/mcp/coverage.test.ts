/**
 * Keeps the MCP server current by itself: every node of the app and every template is run through the tools, with no hand-made list.
 * A new node, template, wire type or media kind is picked up here automatically; if the server cannot handle it, this file fails.
 */
import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { defaultParams } from '../engine/engine';
import { GROUP_TYPE } from '../engine/group';
import type { InputDef, OutputDef, ParamDef } from '../engine/types';
import { decodeShareLink, readShareHash } from '../io/share';
import { TEMPLATES } from '../io/templates';
import { ACCEPT_WORDS, SOCKET_WORDS, buildGraph, compile, describeNode, findNodes, getLook, listLooks, type ToolCtx } from './tools';

const registry = createRegistry();
const ctx: ToolCtx = { registry, appUrl: 'https://example.test/app/' };
const defs = registry.list();

describe('every node can be described', () => {
  it('has nodes to test', () => {
    expect(defs.length).toBeGreaterThan(100);
  });
  it.each(defs.map((d) => [d.id]))('%s', (id) => {
    const d = describeNode(ctx, { type: id });
    expect(d).not.toHaveProperty('error');
    expect(() => JSON.stringify(d)).not.toThrow();
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
    const out = d as Record<string, Record<string, Record<string, unknown>>>;
    for (const group of ['inputs', 'outputs'] as const) {
      for (const [k, v] of Object.entries(out[group])) {
        expect(typeof v.means === 'string' && (v.means as string).length > 0, `${id}.${k} has no "means"`).toBe(true);
      }
    }
    for (const [k, p] of Object.entries(out.params)) expect(p.type, `${id}.${k}`).toBeTruthy();
  });
});

describe('plain words exist for every wire type and media kind in use', () => {
  it('socket types', () => {
    const used = new Set<string>();
    for (const d of defs) {
      for (const i of Object.values(d.inputs as Record<string, InputDef>)) used.add(i.type);
      for (const o of Object.values(d.outputs as Record<string, OutputDef>)) used.add(o.type);
    }
    for (const t of used) expect(Object.keys(SOCKET_WORDS), `wire type "${t}" needs words in SOCKET_WORDS`).toContain(t);
  });
  it('media kinds', () => {
    for (const d of defs) {
      for (const [k, p] of Object.entries(d.params as Record<string, ParamDef>)) {
        if (p.type === 'assets') expect(Object.keys(ACCEPT_WORDS), `${d.id}.${k} accepts "${p.accept}"`).toContain(p.accept);
      }
    }
  });
});

describe('every node can be found and built', () => {
  it('is found by its own title', () => {
    for (const d of defs.filter((x) => !x.hidden)) {
      const r = findNodes(ctx, { query: d.title });
      expect('results' in r && r.results.map((x) => x.type), `"${d.title}" (${d.id}) is not found by its title`).toContain(d.id);
    }
  });
  it('a node with its default settings passes every check except missing wires / Output', () => {
    const allowed = /needs something wired into|There is no Output node|has nothing wired into it/;
    for (const d of defs.filter((x) => x.id !== GROUP_TYPE)) {
      const params: Record<string, unknown> = {};
      for (const [k, p] of Object.entries(d.params as Record<string, ParamDef>)) {
        if (p.type === 'assets' || p.type === 'device') continue; // chosen by the person in the app
        params[k] = defaultParams(d)[k];
      }
      const r = compile(ctx, { nodes: [{ id: 'x', type: d.id, params }], wires: [] });
      if (r.ok) continue;
      const bad = r.errors.filter((e) => !allowed.test(e));
      expect(bad, `${d.id}: defaults rejected`).toEqual([]);
    }
  });
});

describe('every template', () => {
  const listed = listLooks(ctx);
  it('is either a look or listed as not available here', () => {
    const ids = new Set([...listed.looks.map((l) => l.id), ...listed.not_available_here.map((l) => l.id)]);
    for (const t of TEMPLATES) expect(ids.has(t.id), `${t.id} is neither in looks nor in not_available_here`).toBe(true);
    expect(listed.not_available_here.every((x) => x.why.length > 0)).toBe(true);
  });
  it('round trips: look -> build -> link -> same nodes; games stay games', () => {
    for (const l of listed.looks) {
      const t = TEMPLATES.find((x) => x.id === l.id)!;
      const look = getLook(ctx, { id: l.id });
      if ('error' in look) throw new Error(look.error);
      const r = buildGraph(ctx, look.spec);
      if (!r.ok) throw new Error(`${l.id}: ${r.errors.join(' | ')}`);
      const decoded = decodeShareLink(readShareHash(r.link.slice(r.link.indexOf('#')))!, registry);
      expect(decoded.graph.nodes.map((n) => n.type).sort(), l.id).toEqual(t.graph.nodes.map((n) => n.type).sort());
      if (t.kind === 'game') {
        expect(l.kind, l.id).toBe('game');
        expect(look.spec.kind, l.id).toBe('game');
        expect(decoded.kind, l.id).toBe('game');
        expect(r.spec.kind, l.id).toBe('game');
      } else expect(decoded.kind).toBeUndefined();
    }
  });
});
