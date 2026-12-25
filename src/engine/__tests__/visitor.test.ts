/**
 * The Visitor wire (`NodeDef.visitor`): one wire from Page Input fills settings and number inputs; a wire of their own wins.
 */
import { describe, expect, it } from 'vitest';
import { Registry, canConnect, defineNode, paramVisitor, validateDef } from '../define';
import { VISITOR_NUMBERS } from '../lib/visitor';
import { registerBuiltins } from '../nodes';
import { harness } from '../testing';
import type { AnyNodeDef, GraphDoc, VisitorValue } from '../types';

const source = defineNode({
  id: 'visitor-probe',
  title: 'Visitor probe',
  category: 'math',
  description: 'Test node: a visitor.',
  inputs: {},
  outputs: { visitor: { type: 'visitor' }, number: { type: 'number' } },
  params: {
    position: { type: 'number', default: 2 },
    speed: { type: 'number', default: 0 },
    pointerX: { type: 'number', default: 0.5 },
    unused: { type: 'number', default: 0 },
    moving: { type: 'bool', default: false },
    empty: { type: 'bool', default: false },
  },
  render: (ctx) => {
    const p = ctx.params;
    const x = p.moving ? ctx.time.seconds : p.pointerX;
    const visitor: VisitorValue | null = p.empty ? null : { kind: 'visitor', numbers: { position: p.position, speed: p.speed, pointerX: x, lane: p.unused } };
    return { visitor: visitor as VisitorValue, number: 9 };
  },
});

const world = defineNode({
  id: 'visitor-world',
  title: 'Visitor world',
  category: 'math',
  description: 'Test node: reads what it was given.',
  visitor: { at: 'position', speed: 'speed', drive: { is: false }, x: 'pointerX' },
  inputs: { visitor: { type: 'visitor' }, x: { type: 'number', lazy: true } },
  outputs: { text: { type: 'number' } },
  params: {
    at: { type: 'number', default: 0 },
    speed: { type: 'number', default: 0 },
    drive: { type: 'bool', default: true },
  },
  render: async (ctx) => {
    const x = Number((await ctx.pull('x')) ?? -1);
    const past = Number((await ctx.pull('x', { seconds: 0 })) ?? -1);
    seen.push({ at: ctx.params.at, speed: ctx.params.speed, drive: ctx.params.drive, x, past, varies: ctx.inputVaries('x'), sig: !!ctx.inputSignature('x') });
    return { text: ctx.params.at };
  },
});
const seen: Record<string, unknown>[] = [];

const T = { timeout: 180_000 };
type N = [id: string, type: string, params?: Record<string, unknown>];
type E = [from: string, fromPort: string, to: string, toPort: string];
const mk = (nodes: N[], edges: E[]): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 't',
  project: { width: 32, height: 32, fps: 10, loop: false, duration: 2 },
  nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params: params ?? {} })),
  edges: edges.map(([a, ap, b, bp], i) => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
}) as GraphDoc;
const WIRE: E = ['v', 'visitor', 'w', 'visitor'];

describe('the Visitor wire', () => {
  it('is its own kind of wire', () => {
    expect(canConnect('visitor', 'visitor')).toBe(true);
    expect(canConnect('visitor', 'number')).toBe(false);
    expect(canConnect('number', 'visitor')).toBe(false);
  });

  it('fills settings and inputs; own wires win; the fixed value holds; an empty wire changes nothing', T, async () => {
    const t = await harness([source as AnyNodeDef, world as AnyNodeDef]);
    const run = async (g: GraphDoc, seconds = 0.5) => {
      seen.length = 0;
      await t.evalGraph(g, 'w', { seconds });
      return seen.at(-1)!;
    };
    expect(await run(mk([['w', 'visitor-world', { at: 7 }]], []))).toMatchObject({ at: 7, drive: true, x: -1, sig: false });
    expect(await run(mk([['v', 'visitor-probe'], ['w', 'visitor-world', { at: 7 }]], [WIRE]))).toMatchObject({ at: 2, speed: 0, drive: false, x: 0.5, past: 0.5, varies: false, sig: true });
    const own = mk([['v', 'visitor-probe'], ['n', 'value', { value: 5 }], ['w', 'visitor-world']], [WIRE, ['n', 'value', 'w', 'at'], ['n', 'value', 'w', 'x']]);
    expect(await run(own)).toMatchObject({ at: 5, x: 5, drive: false });
    expect(await run(mk([['v', 'visitor-probe', { empty: true }], ['w', 'visitor-world', { at: 8 }]], [WIRE]))).toMatchObject({ at: 8, drive: true, x: -1 });
    // a moving number: varies, and another moment is asked of the Visitor wire
    const moving = await run(mk([['v', 'visitor-probe', { moving: true }], ['w', 'visitor-world']], [WIRE]), 1);
    expect(moving).toMatchObject({ x: 1, past: 0, varies: true });
  });

  it('renders again only when a number it uses changes', T, async () => {
    const t = await harness([source as AnyNodeDef, world as AnyNodeDef]);
    const run = async (params: Record<string, unknown>) => (await t.engine.evaluate({ graph: mk([['v', 'visitor-probe', params], ['w', 'visitor-world']], [WIRE]), node: 'w', seconds: 0 })).timings.has('w');
    expect(await run({ unused: 1 })).toBe(true);
    expect(await run({ unused: 2 })).toBe(false);
    expect(await run({ position: 3 })).toBe(true);
  });
});

describe('Visitor maps of the built-in nodes', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const followers = registry.list().filter((d) => d.visitor);

  it('every key is a setting or number input, every name a number on the wire', () => {
    expect(followers.map((d) => d.id).sort()).toEqual(['chrome-text', 'depth-flight', 'disc-gallery', 'endless-road', 'flower-net', 'free-fall', 'look-slider', 'nested-rooms', 'picture-column', 'pointer-trail', 'popup-book', 'turning-discs', 'tv-wall']);
    for (const def of followers) {
      expect(validateDef(def), def.id).toEqual([]);
      expect(Object.keys(def.inputs)[0], def.id).toBe('visitor');
      expect(paramVisitor(def), def.id).not.toBeNull();
      for (const [key, from] of Object.entries(def.visitor!)) {
        expect(key in def.params || (def.inputs as Record<string, { type: string }>)[key]?.type === 'number', `${def.id}.${key}`).toBe(true);
        if (typeof from === 'string') expect(VISITOR_NUMBERS as readonly string[], `${def.id}.${key}`).toContain(from);
      }
    }
  });

  it('a wrong map is refused', () => {
    expect(validateDef({ ...world, visitor: { nope: 'position', at: 'nothing' } } as unknown as AnyNodeDef)).toHaveLength(2);
    expect(validateDef({ ...world, inputs: {} } as unknown as AnyNodeDef).join()).toContain('needs an input');
  });
});

describe('Page Input', () => {
  it('puts every number on the Visitor wire; aim and aimPress rest where Lane steers', T, async () => {
    const t = await harness();
    const read = async (moves: string) => {
      const graph = mk([['p', 'page-input', { moves }]], []);
      const numbers = ((await t.evalGraph(graph, 'p', { seconds: 0.7, port: 'visitor' })) as VisitorValue).numbers;
      expect(Object.keys(numbers).sort()).toEqual([...VISITOR_NUMBERS].sort());
      return numbers;
    };
    const outputs = Object.keys(t.registry.get('page-input')!.outputs);
    expect(outputs[0]).toBe('visitor');
    expect(outputs.slice(1).sort()).toEqual(VISITOR_NUMBERS.filter((n) => n !== 'aim' && n !== 'aimPress').sort());
    const fall = await read('fall');
    expect(fall.pointerX).not.toBe(0);
    expect(fall.aim).toBe(fall.pointerX);
    for (const moves of ['drive', 'steer']) expect((await read(moves)).aim).toBe(0);
  });
});
