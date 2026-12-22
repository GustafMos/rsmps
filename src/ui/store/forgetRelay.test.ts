import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, createGraph } = await import('../../engine/graph');
const { forgetRelay } = await import('./forgetRelay');
const { installCrowdRooms } = await import('./crowdRooms');
const { installWallRooms } = await import('./wallRooms');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

const MINE = 'https://mine.me.workers.dev';
const OTHER = 'https://other.you.workers.dev';

function setup(nodes: { type: string; params: Record<string, unknown> }[], opts: { remembered?: string; hint?: 'setup' | 'making' } = {}) {
  let remembered = opts.remembered ?? MINE;
  let rooms = 0;
  const made: string[] = [];
  const closed: string[] = [];
  const service = (kind: string) => ({
    create: vi.fn(async () => {
      const r = `${kind}-new${++rooms}`;
      made.push(r);
      return r;
    }),
    open: () => true,
    close: (r: string) => void closed.push(r),
    room: () => null,
    subscribe: () => () => undefined,
  });
  const crowd = {
    ...service('crowd'),
    remembered: () => remembered,
    forgetRelay: () => {
      remembered = '';
    },
    // like the real one: a node's own or remembered address is fine; with neither it is `opts.hint`
    hint: (relay: string) => (relay || remembered ? 'making' : (opts.hint ?? 'setup')),
    builtInAvailable: () => opts.hint === 'making',
    pickRelay: async () => null,
    setPolicy: () => undefined,
  };
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }), setNodeFeed: () => undefined }, crowd, wall: service('wall') } as unknown as Io;
  const ed = new Editor(io);
  let doc = createGraph('t');
  const ids: string[] = [];
  nodes.forEach((n, i) => {
    const d = addNode(doc, registry, n.type, { x: i * 400, y: 0 });
    doc = { ...d.graph, nodes: d.graph.nodes.map((x) => (x.id === d.node.id ? { ...x, params: { ...x.params, ...n.params } } : x)) };
    ids.push(d.node.id);
  });
  ed.loadGraph(doc);
  const params = (i: number) => ed.state.graph.nodes.find((n) => n.id === ids[i])!.params;
  return { ed, io, app: { ed, io }, ids, params, made, closed, remembered: () => remembered };
}

const three = () => [
  { type: 'crowd-cameras', params: { relay: MINE, session: 'c1', pick: 'p' } },
  { type: 'screen-wall', params: { relay: 'mine.me.workers.dev/', session: 'w1' } },
  { type: 'crowd-cameras', params: { relay: OTHER, session: 'c2' } },
];

describe('forgetRelay', () => {
  it('forgets the remembered relay on every node that uses it, in one undo step', async () => {
    const t = setup(three());
    await forgetRelay(t.app, t.ids[0]);
    expect(t.remembered()).toBe('');
    expect(t.params(0)).toMatchObject({ relay: '', session: '', pick: '' });
    expect(t.params(1)).toMatchObject({ relay: '', session: '' });
    expect(t.params(2)).toMatchObject({ relay: OTHER, session: 'c2' });
    expect(t.closed.sort()).toEqual(['c1', 'w1']);
    expect(t.made).toEqual([]); // 'setup': no room
    t.ed.undo();
    expect(t.params(0)).toMatchObject({ relay: MINE, session: 'c1', pick: 'p' });
    expect(t.params(1)).toMatchObject({ session: 'w1' });
    expect(t.ed.state.canUndo).toBe(false);
  });

  it('a second Forget is its own undo step', async () => {
    const t = setup(three());
    await forgetRelay(t.app, t.ids[0]);
    await forgetRelay(t.app, t.ids[2]);
    t.ed.undo();
    expect(t.params(2)).toMatchObject({ relay: OTHER, session: 'c2' });
    expect(t.params(0)).toMatchObject({ relay: '', session: '' });
  });

  it('a foreign address leaves the remembered relay alone', async () => {
    const t = setup(three());
    await forgetRelay(t.app, t.ids[2]);
    expect(t.remembered()).toBe(MINE);
    expect(t.params(2)).toMatchObject({ relay: MINE, session: 'crowd-new1' }); // gets a room on the person's own relay instead
    expect(t.params(0)).toMatchObject({ relay: MINE, session: 'c1' });
    expect(t.closed).toEqual(['c2']);
  });

  it('makes exactly one room per node with the installers running', async () => {
    for (const sessions of [true, false]) {
      // with rooms from a saved project, and with nodes whose first room is still being made
      const t = setup(
        [
          { type: 'crowd-cameras', params: { relay: MINE, session: sessions ? 'c1' : '' } },
          { type: 'screen-wall', params: { relay: MINE, session: sessions ? 'w1' : '' } },
        ],
        { hint: 'making' },
      );
      const offCrowd = installCrowdRooms(t.app);
      const offWall = installWallRooms(t.app);
      await forgetRelay(t.app, t.ids[0]);
      await new Promise((r) => setTimeout(r, 0));
      const kept = [t.params(0).session, t.params(1).session];
      expect(t.made.filter((r) => !t.closed.includes(r)).sort()).toEqual([...kept].sort());
      expect(t.made).toHaveLength(sessions ? 2 : 4); // without sessions: the two already on their way are thrown away
      offCrowd();
      offWall();
    }
  });
});
