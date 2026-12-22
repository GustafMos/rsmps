import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { illegalCycleNodes } from '../cycles';
import { setBlastObject } from './blast-setup';
import { fireSceneOf, fireThingRows, setFireThing } from './fire-things-setup';
import { putInScene } from './scene-setup';

const registry = new Registry();
registerBuiltins(registry);

function level(inScene = true) {
  let g = createGraph('t');
  const fire = addNode(g, registry, 'smoke-fire-3d', { x: 0, y: 0 });
  const ball = addNode(fire.graph, registry, 'object-3d', { x: 0, y: 200 });
  const box = addNode(ball.graph, registry, 'object-3d', { x: 0, y: 400 });
  g = box.graph;
  if (inScene) {
    g = putInScene(g, registry, fire.node.id).graph;
    g = putInScene(g, registry, ball.node.id).graph;
    g = putInScene(g, registry, box.node.id).graph;
  }
  return { g, fire: fire.node.id, ball: ball.node.id, box: box.node.id };
}
const thingWires = (g: ReturnType<typeof createGraph>, fire: string) => g.edges.filter((e) => e.to.node === fire && e.to.port === 'things');

describe('Things in the fire setup', () => {
  it('lists the objects of the fire\'s scene (not the fire itself), none ticked', () => {
    const { g, fire, ball, box } = level();
    expect(fireSceneOf(g, fire)).not.toBeNull();
    expect(fireThingRows(g, registry, fire)).toEqual([{ id: ball, state: 'no' }, { id: box, state: 'no' }]);
  });

  it('a fire that is not in a scene has no rows', () => {
    const { g, fire } = level(false);
    expect(fireSceneOf(g, fire)).toBeNull();
    expect(fireThingRows(g, registry, fire)).toEqual([]);
  });

  it('ticking wires the 3D Model into things; unticking removes the wire; ticking twice makes one wire', () => {
    const { g, fire, ball, box } = level();
    const on = setFireThing(g, registry, fire, ball, true);
    expect(thingWires(on, fire).map((e) => `${e.from.node}.${e.from.port}`)).toEqual([`${ball}.model`]);
    expect(fireThingRows(on, registry, fire).map((r) => r.state)).toEqual(['yes', 'no']);
    expect(thingWires(setFireThing(on, registry, fire, ball, true), fire)).toHaveLength(1);
    const both = setFireThing(on, registry, fire, box, true);
    expect(thingWires(both, fire)).toHaveLength(2);
    const off = setFireThing(both, registry, fire, ball, false);
    expect(thingWires(off, fire).map((e) => e.from.node)).toEqual([box]);
    expect(thingWires(setFireThing(off, registry, fire, box, false), fire)).toHaveLength(0);
  });

  it('a gas is never listed as a thing', () => {
    const { g, fire } = level();
    const second = addNode(g, registry, 'smoke-fire-3d', { x: 300, y: 0 });
    const withSecond = putInScene(second.graph, registry, second.node.id).graph;
    expect(fireThingRows(withSecond, registry, fire).some((r) => r.id === second.node.id)).toBe(false);
  });

  it('an Explosion 3D has the same list, and an object it blows away can also be in its way (no loop)', () => {
    let { g, ball } = level();
    const boom = addNode(g, registry, 'explosion-3d', { x: 300, y: 0 });
    g = putInScene(boom.graph, registry, boom.node.id).graph;
    g = putInScene(g, registry, ball).graph;
    expect(fireThingRows(g, registry, boom.node.id).map((r) => r.id)).toContain(ball);
    g = setBlastObject(g, registry, boom.node.id, ball, true);
    g = setFireThing(g, registry, boom.node.id, ball, true);
    expect(thingWires(g, boom.node.id)).toHaveLength(1);
    expect(illegalCycleNodes(g, registry).size).toBe(0);
  });
});
